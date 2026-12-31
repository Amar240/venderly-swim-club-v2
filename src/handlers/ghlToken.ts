import type { RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { createGhlClient, GhlError, type GhlErrorName } from "../lib/ghlClient";
import { describeGhlToken, GHL_PROVIDER, ghlTokenSelect } from "../lib/ghlToken";
import { findTransactions, isTestModeTransaction } from "../lib/ghlTransactions";
import { prisma } from "../lib/prisma";
import { isIntegrationKeyUsable, openSecret, type SealedSecret, sealSecret } from "../lib/secretBox";
import { HttpError } from "../middleware/errorHandler";
import type { StaffResponse } from "../middleware/jwtAuth";

type CheckResult = "ok" | "missing_scope" | "unauthorized" | "unavailable";

const clubParamsSchema = z.object({ id: z.string().min(1) });

const setTokenSchema = z.object({
  token: z
    .string({ required_error: "Enter the token", invalid_type_error: "Enter the token" })
    .min(20, "The token must be at least 20 characters")
    .max(300, "The token must be at most 300 characters")
    // Visible ASCII only, because the token is sent in a request header.
    .regex(/^[\x21-\x7e]*$/, "The token cannot contain spaces or special characters")
});

const sampleSchema = z.object({
  contactId: z
    .string({ required_error: "Enter the contact ID", invalid_type_error: "Enter the contact ID" })
    .regex(/^[A-Za-z0-9]{10,40}$/, "The contact ID must be 10 to 40 letters and digits")
});

const integrationKey = (clubId: string) => ({ clubId_provider: { clubId, provider: GHL_PROVIDER } });

const tokenNotSet = () => new HttpError(409, "GHL_TOKEN_NOT_SET", "This club has no GoHighLevel token. Set one first.");

const lockClub = (tx: Prisma.TransactionClient, clubId: string) =>
  tx.$queryRaw`SELECT id FROM clubs WHERE id = ${clubId} FOR UPDATE`;

export const requireIntegrationKey: RequestHandler = (_req, _res, next) => {
  next(
    isIntegrationKeyUsable()
      ? undefined
      : new HttpError(
          503,
          "INTEGRATIONS_NOT_CONFIGURED",
          "This server is not set up to store GoHighLevel tokens yet. Ask a developer to set the encryption key."
        )
  );
};

/** Saves the club's GoHighLevel token encrypted, in place of any earlier one. It is never sent back. */
export const setGhlToken: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { id: clubId } = clubParamsSchema.parse(req.params);
    const { token } = setTokenSchema.parse(req.body);
    const tokenLast4 = token.slice(-4);
    const saved = {
      ...sealSecret(token, { clubId, provider: GHL_PROVIDER }),
      tokenLast4,
      setByStaffId: actorStaffId,
      setAt: new Date(),
      // The last test was of the earlier token.
      lastCheckedAt: null,
      lastCheckResult: Prisma.DbNull
    };

    const integration = await prisma.$transaction(async (tx) => {
      await lockClub(tx, clubId);
      const integration = await tx.clubIntegration.upsert({
        where: integrationKey(clubId),
        create: { ...saved, clubId, provider: GHL_PROVIDER },
        update: saved,
        select: ghlTokenSelect
      });
      await tx.platformAuditLog.create({
        data: {
          actorStaffId,
          action: "club.ghl_token.set",
          targetType: "club",
          targetId: clubId,
          metadata: { tokenLast4 }
        }
      });
      return integration;
    });

    res.json({ status: "ok", data: { ghlToken: describeGhlToken(integration) } });
  } catch (error) {
    next(error);
  }
};

export const removeGhlToken: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { id: clubId } = clubParamsSchema.parse(req.params);

    await prisma.$transaction(async (tx) => {
      await lockClub(tx, clubId);
      const { count } = await tx.clubIntegration.deleteMany({ where: { clubId, provider: GHL_PROVIDER } });
      if (count === 0) throw tokenNotSet();
      await tx.platformAuditLog.create({
        data: { actorStaffId, action: "club.ghl_token.removed", targetType: "club", targetId: clubId }
      });
    });

    res.json({ status: "ok", data: { ghlToken: describeGhlToken(undefined) } });
  } catch (error) {
    next(error);
  }
};

const openToken = (sealed: SealedSecret, clubId: string): string => {
  try {
    return openSecret(sealed, { clubId, provider: GHL_PROVIDER });
  } catch {
    throw new HttpError(409, "GHL_TOKEN_UNREADABLE", "The saved token can no longer be read. Replace the token.");
  }
};

/** What it takes to call GoHighLevel for a club, or the reason that it is not possible yet. */
const connectClub = async (clubId: string) => {
  const integration = await prisma.clubIntegration.findUnique({
    where: integrationKey(clubId),
    select: {
      ciphertext: true,
      iv: true,
      authTag: true,
      keyVersion: true,
      club: { select: { ghlLocationId: true } }
    }
  });
  if (!integration) throw tokenNotSet();
  const { club, ...sealed } = integration;
  if (!club.ghlLocationId) {
    throw new HttpError(409, "GHL_LOCATION_NOT_SET", "This club has no GoHighLevel location ID. Set it first.");
  }

  const client = createGhlClient({ token: openToken(sealed, clubId), fetch: globalThis.fetch });
  return { client, locationId: club.ghlLocationId, ciphertext: sealed.ciphertext };
};

const readCheckResult = async (check: Promise<void>): Promise<CheckResult> => {
  try {
    await check;
    return "ok";
  } catch (error) {
    if (!(error instanceof GhlError)) throw error;
    return error.name === "unauthorized" || error.name === "missing_scope" ? error.name : "unavailable";
  }
};

/** Tries one small read of payments and one of form submissions, and answers only which of them worked. */
export const testGhlToken: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { id: clubId } = clubParamsSchema.parse(req.params);
    const { client, locationId, ciphertext } = await connectClub(clubId);
    const [payments, forms] = await Promise.all([
      readCheckResult(client.checkTransactions(locationId)),
      readCheckResult(client.checkFormSubmissions(locationId))
    ]);
    const results = { payments, forms };

    const [{ count }] = await prisma.$transaction([
      // Only the token that was tested. Someone can replace or remove it while GoHighLevel answers.
      prisma.clubIntegration.updateMany({
        where: { clubId, provider: GHL_PROVIDER, ciphertext },
        data: { lastCheckedAt: new Date(), lastCheckResult: results }
      }),
      prisma.platformAuditLog.create({
        data: { actorStaffId, action: "club.ghl_token.tested", targetType: "club", targetId: clubId, metadata: results }
      })
    ]);
    if (count === 0) {
      throw new HttpError(409, "GHL_TOKEN_CHANGED", "The token was changed during the test. Test the connection again.");
    }

    res.json({ status: "ok", data: results });
  } catch (error) {
    next(error);
  }
};

// Never GoHighLevel's own 401 or 403, which would tell our app that the admin's sign-in had ended.
const toSampleError = (name: GhlErrorName): HttpError => {
  if (name === "unauthorized") {
    return new HttpError(502, "GHL_TOKEN_REFUSED", "GoHighLevel refused the token. Test the connection to see why.");
  }
  if (name === "missing_scope") {
    return new HttpError(502, "GHL_SCOPE_MISSING", "The token cannot read payments. Add the scope payments/transactions.readonly.");
  }
  return new HttpError(502, "GHL_UNAVAILABLE", "GoHighLevel did not give a usable answer. Wait a moment, then try again.");
};

/** Sends back one contact's payments to design from, but only when every one of them is in test mode. */
export const sampleTransactions: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { id: clubId } = clubParamsSchema.parse(req.params);
    const { contactId } = sampleSchema.parse(req.body);
    const { client, locationId } = await connectClub(clubId);

    const body = await client.listTransactionsForContact(locationId, contactId);
    const transactions = findTransactions(body);
    if (!transactions) throw new GhlError("bad_response");

    // Before anything is sent or refused, because the payments were read either way.
    await prisma.platformAuditLog.create({
      data: {
        actorStaffId,
        action: "club.ghl_token.sampled",
        targetType: "club",
        targetId: clubId,
        metadata: { contactId, transactionCount: transactions.length }
      }
    });
    if (!transactions.every(isTestModeTransaction)) {
      throw new HttpError(
        409,
        "LIVE_PAYMENTS_PRESENT",
        "This contact has live payments. Samples can only be taken from a test contact."
      );
    }

    res.set("Cache-Control", "no-store");
    res.json({ status: "ok", data: body });
  } catch (error) {
    next(error instanceof GhlError ? toSampleError(error.name) : error);
  }
};
