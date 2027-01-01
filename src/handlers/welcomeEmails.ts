import type { RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { HttpError } from "../middleware/errorHandler";
import type { StaffResponse } from "../middleware/jwtAuth";
import { readWelcomeProgress, sendWelcomeEmailAgain } from "../services/memberEmails";

const membershipParamsSchema = z.object({ membershipId: z.string().min(1) });
const clubParamsSchema = z.object({ id: z.string().min(1) });
const contactEmailSchema = z.object({
  contactEmail: z.string().trim().toLowerCase().max(254).email("Enter a valid email address.").nullable()
});

/** For club admins. Answers with how it went, also when the email could not be sent. */
export const resendWelcomeEmail: RequestHandler = async (req, res, next) => {
  try {
    const { clubId } = (res as StaffResponse).locals.staff;
    const { membershipId } = membershipParamsSchema.parse(req.params);
    res.json({ status: "ok", data: await sendWelcomeEmailAgain({ clubId, membershipId }) });
  } catch (error) {
    next(error);
  }
};

export const getWelcomeEmails: RequestHandler = async (req, res, next) => {
  try {
    const { id: clubId } = clubParamsSchema.parse(req.params);
    res.json({ status: "ok", data: await readWelcomeProgress(clubId) });
  } catch (error) {
    next(error);
  }
};

/** Lets the timed job email the households that were waiting, and try the ones it had stopped for again. */
export const startWelcomeEmails: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { id: clubId } = clubParamsSchema.parse(req.params);
    const { contactEmail, waiting, stopped } = await readWelcomeProgress(clubId);
    if (!contactEmail) {
      throw new HttpError(409, "CONTACT_EMAIL_NOT_SET", "Set the club's contact email first. The welcome email shows it.");
    }

    await prisma.$transaction([
      prisma.club.update({ where: { id: clubId }, data: { welcomeEmailsStartedAt: new Date() } }),
      prisma.platformAuditLog.create({
        data: {
          actorStaffId,
          action: "club.welcome_emails.started",
          targetType: "club",
          targetId: clubId,
          metadata: { waiting, stopped }
        }
      })
    ]);
    res.json({ status: "ok", data: await readWelcomeProgress(clubId) });
  } catch (error) {
    next(error);
  }
};

export const setContactEmail: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { id: clubId } = clubParamsSchema.parse(req.params);
    const { contactEmail } = contactEmailSchema.parse(req.body);

    await prisma.$transaction([
      prisma.club.update({ where: { id: clubId }, data: { contactEmail } }),
      prisma.platformAuditLog.create({
        data: {
          actorStaffId,
          action: "club.contact_email.set",
          targetType: "club",
          targetId: clubId,
          metadata: { isSet: contactEmail !== null }
        }
      })
    ]);
    res.json({ status: "ok", data: await readWelcomeProgress(clubId) });
  } catch (error) {
    next(error);
  }
};
