import type { RequestHandler } from "express";
import { ZodError } from "zod";
import { prisma } from "../lib/prisma";
import { getClientIp, limitFailures } from "../lib/signInLimits";
import { REGISTRATION_ENDPOINT, toJsonPayload } from "../lib/webhookEventLog";
import { webhookSecretMatches } from "../lib/webhookSecret";
import { HttpError } from "../middleware/errorHandler";
import { getGhlLocationId } from "../services/clubResolver";
import { processRegistrationEvent } from "../services/registrationIntake";

const tooManyFailures = (): HttpError =>
  new HttpError(429, "TOO_MANY_ATTEMPTS", "Too many failed attempts. Please wait 15 minutes and try again.");

/** A location id we cannot read is treated as unknown, so it gets the same answer as a wrong secret. */
const readLocationId = (body: unknown): string | undefined => {
  try {
    return getGhlLocationId(body);
  } catch (error) {
    if (error instanceof ZodError) return undefined;
    throw error;
  }
};

const findClubWithSecret = async (
  ghlLocationId: string | undefined,
  secret: string | undefined
): Promise<{ id: string } | null> => {
  if (!ghlLocationId) return null;

  const club = await prisma.club.findFirst({
    where: { ghlLocationId, isActive: true },
    select: { id: true, webhookSecretHash: true }
  });
  return club && webhookSecretMatches(secret, club.webhookSecretHash) ? { id: club.id } : null;
};

/** Records what GoHighLevel sent, then turns it into a household. The answer never says how that went. */
export const receiveRegistration: RequestHandler = async (req, res, next) => {
  try {
    const ip = getClientIp(req);
    const ghlLocationId = readLocationId(req.body);
    const key = ghlLocationId ? `${ip} ${ghlLocationId}` : ip;
    const club = await limitFailures([{ scope: "webhook.ip_location", key }], tooManyFailures, () =>
      findClubWithSecret(ghlLocationId, req.header("X-Webhook-Secret"))
    );
    if (!club) throw new HttpError(401, "INVALID_WEBHOOK_SECRET", "Invalid webhook secret");

    const rawPayload = toJsonPayload(req.body);
    const { id, receivedAt } = await prisma.webhookEvent.create({
      data: { clubId: club.id, endpoint: REGISTRATION_ENDPOINT, rawPayload, status: "RECEIVED" },
      select: { id: true, receivedAt: true }
    });
    await processRegistrationEvent({ id, clubId: club.id, receivedAt, rawPayload });

    res.status(202).json({ status: "ok", data: { received: true } });
  } catch (error) {
    next(error);
  }
};
