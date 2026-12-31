import type { RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { sendAdminInvite } from "../lib/adminInvite";
import { describeGhlToken, GHL_PROVIDER, ghlTokenSelect } from "../lib/ghlToken";
import { prisma } from "../lib/prisma";
import { createUnusablePinHash } from "../lib/staffPins";
import { REGISTRATION_ENDPOINT } from "../lib/webhookEventLog";
import { createWebhookSecret, hashWebhookSecret } from "../lib/webhookSecret";
import { HttpError } from "../middleware/errorHandler";
import type { StaffResponse } from "../middleware/jwtAuth";
import { removeClubAdmin } from "../services/clubAdminRemoval";
import { processRegistrationEvent } from "../services/registrationIntake";

const RESEND_ACTION = "club.admin_invite_resend";
const RESEND_FAILED_ACTION = "club.admin_invite_resend_failed";
const MAX_RESENDS_PER_WINDOW = 3;
const RESEND_WINDOW_MS = 60 * 60 * 1000;
const REGISTRATION_EVENTS_SHOWN = 20;

export const nameSchema = (label: string) =>
  z
    .string()
    .trim()
    .min(2, `${label} must be at least 2 characters`)
    .max(100, `${label} must be at most 100 characters`)
    .regex(/^\P{Cc}*$/u, `${label} must be a single line of text`);

export const inviteAdminSchema = z.object({
  adminName: nameSchema("Admin name"),
  adminEmail: z.string().trim().toLowerCase().email("Enter a valid admin email address")
});

const ghlLocationIdSchema = z.string().trim().min(1, "GHL location ID cannot be blank");

export const createClubSchema = inviteAdminSchema.extend({
  name: nameSchema("Club name"),
  slug: z
    .string()
    .min(3, "Slug must be at least 3 characters")
    .max(50, "Slug must be at most 50 characters")
    .regex(/^[a-z0-9-]+$/, "Slug can only use lowercase letters, digits and hyphens"),
  ghlLocationId: ghlLocationIdSchema.optional(),
  maxCapacity: z
    .number()
    .int("Capacity must be a whole number")
    .min(1, "Capacity must be at least 1")
    .max(5000, "Capacity must be at most 5000")
    .optional()
});

const updateClubSchema = z.object({ ghlLocationId: ghlLocationIdSchema.nullable() });

const clubParamsSchema = z.object({ id: z.string().min(1) });
const clubAdminParamsSchema = clubParamsSchema.extend({ staffId: z.string().min(1) });

const removeAdminSchema = z.object({ removeLastAdmin: z.boolean().default(false) }).default({});

const clubEventParamsSchema = clubParamsSchema.extend({ eventId: z.string().min(1) });

const registrationEventSelect = {
  id: true,
  receivedAt: true,
  status: true,
  errorMessage: true
} satisfies Prisma.WebhookEventSelect;

const adminSelect = { id: true, name: true, email: true } satisfies Prisma.StaffSelect;

const toConflictError = (error: unknown): unknown => {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
    return error;
  }

  const target = String(error.meta?.target ?? "");
  if (target.includes("slug")) {
    return new HttpError(409, "CLUB_SLUG_TAKEN", "Another club already uses this slug. Choose a different one.");
  }
  if (target.includes("ghl")) {
    return new HttpError(
      409,
      "GHL_LOCATION_TAKEN",
      "Another club already uses this GHL location ID. Check the ID and try again."
    );
  }
  if (target.includes("email")) {
    return new HttpError(
      409,
      "STAFF_EMAIL_TAKEN",
      "A staff member already uses this email address. Use a different one."
    );
  }
  return error;
};

const createClubAdmin = (
  tx: Prisma.TransactionClient,
  input: { clubId: string; name: string; email: string; passwordHash: string }
) =>
  tx.staff.create({
    data: { ...input, role: "ADMIN", isPlatformAdmin: false },
    select: adminSelect
  });

const getInviterName = async (tx: Prisma.TransactionClient, id: string): Promise<string> =>
  (await tx.staff.findUniqueOrThrow({ where: { id }, select: { name: true } })).name;

/** Every route under /clubs/:id answers 404 for an unknown club and for the Venderly team's own. */
export const requireCustomerClub: RequestHandler = async (req, _res, next) => {
  try {
    const { id } = clubParamsSchema.parse(req.params);
    const club = await prisma.club.findUnique({ where: { id }, select: { isInternal: true } });
    if (!club || club.isInternal) throw new HttpError(404, "CLUB_NOT_FOUND", "Club was not found");
  } catch (error) {
    next(error);
    return;
  }

  next();
};

export const listClubs: RequestHandler = async (_req, res, next) => {
  try {
    const demoProspects = await prisma.prospect.findMany({
      where: { clubId: { not: null } },
      select: { clubId: true }
    });
    const demoClubIds = demoProspects.flatMap(({ clubId }) => (clubId ? [clubId] : []));
    const clubs = await prisma.club.findMany({
      where: { id: { notIn: demoClubIds }, isInternal: false },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        slug: true,
        ghlLocationId: true,
        webhookSecretSetAt: true,
        isActive: true,
        createdAt: true,
        integrations: { where: { provider: GHL_PROVIDER }, select: ghlTokenSelect },
        _count: { select: { staff: true, memberships: true } }
      }
    });

    res.json({
      status: "ok",
      data: {
        clubs: clubs.map(({ _count, integrations, ...club }) => ({
          ...club,
          ghlToken: describeGhlToken(integrations[0]),
          staffCount: _count.staff,
          membershipCount: _count.memberships
        }))
      }
    });
  } catch (error) {
    next(error);
  }
};

export const listClubAdmins: RequestHandler = async (req, res, next) => {
  try {
    const { id } = clubParamsSchema.parse(req.params);
    const club = await prisma.club.findUnique({
      where: { id },
      select: {
        staff: {
          where: { role: "ADMIN" },
          orderBy: { createdAt: "asc" },
          select: { ...adminSelect, isActive: true, createdAt: true }
        }
      }
    });
    if (!club) throw new HttpError(404, "CLUB_NOT_FOUND", "Club was not found");

    res.json({ status: "ok", data: { admins: club.staff } });
  } catch (error) {
    next(error);
  }
};

export const createClub: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const input = createClubSchema.parse(req.body);
    const passwordHash = await createUnusablePinHash();

    const { club, admin, inviterName } = await prisma.$transaction(async (tx) => {
      const club = await tx.club.create({
        data: {
          name: input.name,
          slug: input.slug,
          ghlLocationId: input.ghlLocationId,
          maxCapacity: input.maxCapacity
        },
        select: {
          id: true,
          name: true,
          slug: true,
          ghlLocationId: true,
          maxCapacity: true,
          isActive: true,
          createdAt: true
        }
      });
      const admin = await createClubAdmin(tx, {
        clubId: club.id,
        name: input.adminName,
        email: input.adminEmail,
        passwordHash
      });
      await tx.platformAuditLog.create({
        data: {
          actorStaffId,
          action: "club.create",
          targetType: "club",
          targetId: club.id,
          metadata: { slug: club.slug, adminEmail: admin.email }
        }
      });
      return { club, admin, inviterName: await getInviterName(tx, actorStaffId) };
    });

    const inviteSent = await sendAdminInvite({
      staffId: admin.id,
      adminName: admin.name,
      adminEmail: admin.email,
      clubName: club.name,
      inviterName
    });

    res.status(201).json({ status: "ok", data: { club, admin, inviteSent } });
  } catch (error) {
    next(toConflictError(error));
  }
};

/** Sets, changes or clears the GoHighLevel location a club's webhooks are matched by. */
export const updateClub: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { id: clubId } = clubParamsSchema.parse(req.params);
    const { ghlLocationId } = updateClubSchema.parse(req.body);

    const club = await prisma.$transaction(async (tx) => {
      // One change at a time, so the audit row always names the ID that was really replaced.
      await tx.$queryRaw`SELECT id FROM clubs WHERE id = ${clubId} FOR UPDATE`;
      const before = await tx.club.findUnique({ where: { id: clubId }, select: { slug: true, ghlLocationId: true } });
      if (!before) throw new HttpError(404, "CLUB_NOT_FOUND", "Club was not found");

      const club = await tx.club.update({
        where: { id: clubId },
        data: { ghlLocationId },
        select: { id: true, ghlLocationId: true }
      });
      await tx.platformAuditLog.create({
        data: {
          actorStaffId,
          action: "club.ghl_location.set",
          targetType: "club",
          targetId: clubId,
          metadata: { slug: before.slug, before: before.ghlLocationId, after: ghlLocationId }
        }
      });
      return club;
    });

    res.json({ status: "ok", data: { club } });
  } catch (error) {
    next(toConflictError(error));
  }
};

export const inviteClubAdmin: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { id: clubId } = clubParamsSchema.parse(req.params);
    const input = inviteAdminSchema.parse(req.body);
    const passwordHash = await createUnusablePinHash();

    const { club, admin, inviterName } = await prisma.$transaction(async (tx) => {
      const club = await tx.club.findUnique({ where: { id: clubId }, select: { name: true, slug: true } });
      if (!club) throw new HttpError(404, "CLUB_NOT_FOUND", "Club was not found");

      const admin = await createClubAdmin(tx, {
        clubId,
        name: input.adminName,
        email: input.adminEmail,
        passwordHash
      });
      await tx.platformAuditLog.create({
        data: {
          actorStaffId,
          action: "club.admin_invite",
          targetType: "club",
          targetId: clubId,
          metadata: { slug: club.slug, adminEmail: admin.email }
        }
      });
      return { club, admin, inviterName: await getInviterName(tx, actorStaffId) };
    });

    const inviteSent = await sendAdminInvite({
      staffId: admin.id,
      adminName: admin.name,
      adminEmail: admin.email,
      clubName: club.name,
      inviterName
    });

    res.status(201).json({ status: "ok", data: { admin, inviteSent } });
  } catch (error) {
    next(toConflictError(error));
  }
};

export const resendAdminInvite: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { id: clubId, staffId } = clubAdminParamsSchema.parse(req.params);

    const { club, inviterName, auditLogId, ...admin } = await prisma.$transaction(async (tx) => {
      // Lock the row so simultaneous requests cannot all pass the count below.
      await tx.$queryRaw`SELECT id FROM staff WHERE id = ${staffId} FOR UPDATE`;
      const admin = await tx.staff.findFirst({
        where: { id: staffId, clubId, role: "ADMIN", isActive: true },
        select: { ...adminSelect, club: { select: { name: true, slug: true } } }
      });
      if (!admin) throw new HttpError(404, "ADMIN_NOT_FOUND", "Active club admin was not found");

      const recentResends = await tx.platformAuditLog.count({
        where: {
          action: RESEND_ACTION,
          targetType: "staff",
          targetId: staffId,
          createdAt: { gt: new Date(Date.now() - RESEND_WINDOW_MS) }
        }
      });
      if (recentResends >= MAX_RESENDS_PER_WINDOW) {
        throw new HttpError(
          429,
          "TOO_MANY_INVITES",
          "This invite was already resent 3 times in the last hour. Please try again later."
        );
      }

      const auditLog = await tx.platformAuditLog.create({
        data: {
          actorStaffId,
          action: RESEND_ACTION,
          targetType: "staff",
          targetId: staffId,
          metadata: { slug: admin.club.slug, adminEmail: admin.email }
        },
        select: { id: true }
      });
      return { ...admin, auditLogId: auditLog.id, inviterName: await getInviterName(tx, actorStaffId) };
    });

    const inviteSent = await sendAdminInvite({
      staffId: admin.id,
      adminName: admin.name,
      adminEmail: admin.email,
      clubName: club.name,
      inviterName
    });

    // The row was saved first to hold a place in the limit. Under this name it no longer counts.
    if (!inviteSent) {
      await prisma.platformAuditLog.update({ where: { id: auditLogId }, data: { action: RESEND_FAILED_ACTION } });
    }

    res.json({ status: "ok", data: { admin, inviteSent } });
  } catch (error) {
    next(error);
  }
};

/** Removes a club admin. The answer says whether the account was deleted, which frees its email, or switched off. */
export const removeAdmin: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { id: clubId, staffId } = clubAdminParamsSchema.parse(req.params);
    const { removeLastAdmin } = removeAdminSchema.parse(req.body);
    const outcome = await removeClubAdmin({ actorStaffId, clubId, staffId, mayRemoveLastAdmin: removeLastAdmin });
    res.json({ status: "ok", data: { outcome } });
  } catch (error) {
    next(error);
  }
};

/** Makes a new webhook secret for the club. This answer is the only place the secret ever appears. */
export const setWebhookSecret: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { id: clubId } = clubParamsSchema.parse(req.params);
    const secret = createWebhookSecret();
    const webhookSecretSetAt = new Date();

    await prisma.$transaction(async (tx) => {
      const club = await tx.club.findUnique({ where: { id: clubId }, select: { slug: true, webhookSecretSetAt: true } });
      if (!club) throw new HttpError(404, "CLUB_NOT_FOUND", "Club was not found");

      await tx.club.update({
        where: { id: clubId },
        data: { webhookSecretHash: hashWebhookSecret(secret), webhookSecretSetAt }
      });
      await tx.platformAuditLog.create({
        data: {
          actorStaffId,
          action: "club.webhook_secret.set",
          targetType: "club",
          targetId: clubId,
          metadata: { slug: club.slug, replacedEarlierSecret: club.webhookSecretSetAt !== null }
        }
      });
    });

    res.set("Cache-Control", "no-store");
    res.status(201).json({ status: "ok", data: { secret, webhookSecretSetAt } });
  } catch (error) {
    next(error);
  }
};

/** The newest registrations a club was sent. Payloads hold personal details, so the list leaves them out. */
export const listRegistrationEvents: RequestHandler = async (req, res, next) => {
  try {
    const { id: clubId } = clubParamsSchema.parse(req.params);
    const events = await prisma.webhookEvent.findMany({
      where: { clubId, endpoint: REGISTRATION_ENDPOINT },
      orderBy: { receivedAt: "desc" },
      take: REGISTRATION_EVENTS_SHOWN,
      select: registrationEventSelect
    });

    res.json({ status: "ok", data: { events } });
  } catch (error) {
    next(error);
  }
};

/** One registration with everything the family sent. Every look is recorded. */
export const getRegistrationEvent: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { id: clubId, eventId } = clubEventParamsSchema.parse(req.params);

    // Together, so the details are never sent without a record of who saw them.
    const event = await prisma.$transaction(async (tx) => {
      const event = await tx.webhookEvent.findFirst({
        where: { id: eventId, clubId, endpoint: REGISTRATION_ENDPOINT },
        select: { ...registrationEventSelect, rawPayload: true }
      });
      if (!event) throw new HttpError(404, "REGISTRATION_EVENT_NOT_FOUND", "Registration event was not found");

      await tx.platformAuditLog.create({
        data: {
          actorStaffId,
          action: "club.registration_event.viewed",
          targetType: "club",
          targetId: clubId,
          metadata: { eventId }
        }
      });
      return event;
    });

    res.set("Cache-Control", "no-store");
    res.json({ status: "ok", data: { event } });
  } catch (error) {
    next(error);
  }
};

/** Runs intake again for a registration that is waiting or failed. */
export const processRegistrationEventAgain: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { id: clubId, eventId } = clubEventParamsSchema.parse(req.params);
    const where = { id: eventId, clubId, endpoint: REGISTRATION_ENDPOINT };

    const before = await prisma.webhookEvent.findFirst({ where, select: { status: true } });
    if (!before) throw new HttpError(404, "REGISTRATION_EVENT_NOT_FOUND", "Registration event was not found");
    if (before.status === "PROCESSED") {
      throw new HttpError(409, "REGISTRATION_ALREADY_PROCESSED", "This registration was already processed");
    }

    const audit = { actorStaffId, targetType: "club", targetId: clubId };
    // Saved first, so a household is never created without a record of who asked for it.
    await prisma.platformAuditLog.create({
      data: { ...audit, action: "club.registration_event.process_started", metadata: { eventId } }
    });
    await processRegistrationEvent(eventId);

    const event = await prisma.webhookEvent.findFirst({ where, select: registrationEventSelect });
    // A second row, because audit rows are never changed. A cleanup can delete the event meanwhile.
    await prisma.platformAuditLog.create({
      data: {
        ...audit,
        action: "club.registration_event.processed",
        metadata: { eventId, outcome: event?.status ?? "EVENT_DELETED", reason: event?.errorMessage ?? null }
      }
    });
    if (!event) throw new HttpError(404, "REGISTRATION_EVENT_NOT_FOUND", "Registration event was not found");

    res.json({ status: "ok", data: { event } });
  } catch (error) {
    next(error);
  }
};
