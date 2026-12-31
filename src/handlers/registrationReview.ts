import type { RequestHandler } from "express";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { withMembershipTypes } from "../lib/clubSettings";
import { isPricingComplete } from "../lib/pricing";
import { prisma } from "../lib/prisma";
import { HttpError } from "../middleware/errorHandler";
import type { StaffResponse } from "../middleware/jwtAuth";

const NEEDS_REVIEW = "needs_review";
const NOTE_MESSAGE = "Write a note of 1 to 500 characters that says how you settled this.";

const paramsSchema = z.object({ membershipId: z.string().min(1) });
const settleSchema = z.object(
  {
    note: z
      .string({ required_error: NOTE_MESSAGE, invalid_type_error: NOTE_MESSAGE })
      .trim()
      .min(1, NOTE_MESSAGE)
      .max(500, NOTE_MESSAGE)
  },
  { required_error: NOTE_MESSAGE, invalid_type_error: NOTE_MESSAGE }
);

const savedNumber = z.number().nullable().catch(null);
/** What intake saved. A field that is missing or odd is shown as unknown, so one row cannot break the list. */
const paymentDataSchema = z
  .object({
    formAdultCount: savedNumber,
    formChildCount: savedNumber,
    expectedCents: savedNumber,
    formTotalCents: savedNumber,
    reviewReasons: z.array(z.string()).catch([])
  })
  .catch({ formAdultCount: null, formChildCount: null, expectedCents: null, formTotalCents: null, reviewReasons: [] });

/** Nothing writes `confirmedPayment` yet. Confirming payments (piece 4.5) must save it under this name. */
const confirmedPaymentSchema = z.object({ confirmedPayment: z.object({ transactionId: z.string().min(1) }) });

/** The form's own total is not proof: it says what a family owes, not what was paid. */
export const hasConfirmedPayment = (paymentData: Prisma.JsonValue): boolean =>
  confirmedPaymentSchema.safeParse(paymentData).success;

const fullName = ({ firstName, lastName }: { firstName: string; lastName: string }): string =>
  `${firstName} ${lastName}`.trim();

const payerFirst = [{ isPrimary: "desc" }, { createdAt: "asc" }] satisfies Prisma.PersonOrderByWithRelationInput[];

export const listRegistrationsToReview: RequestHandler = async (_req, res, next) => {
  try {
    const { clubId } = (res as StaffResponse).locals.staff;
    const [saved, memberships] = await Promise.all([
      prisma.clubSettings.findUnique({ where: { clubId }, select: { childMaxAge: true, membershipTypes: true } }),
      prisma.membership.findMany({
        where: { clubId, paymentStatus: NEEDS_REVIEW },
        orderBy: [{ submittedAt: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          tier: true,
          submittedAt: true,
          paymentData: true,
          persons: { orderBy: payerFirst, select: { id: true, firstName: true, lastName: true, age: true, relationship: true } }
        }
      })
    ]);
    const settings = saved && withMembershipTypes(saved);
    const childMaxAge = settings && isPricingComplete(settings) ? settings.childMaxAge : null;

    res.json({
      status: "ok",
      data: memberships.map(({ id, tier, submittedAt, paymentData, persons }) => {
        const form = paymentDataSchema.parse(paymentData);
        const [payer] = persons;
        const oldestAge = Math.max(
          0,
          ...persons.map(({ age, relationship }) => (relationship === "family_member" ? (age ?? 0) : 0))
        );
        return {
          membershipId: id,
          payerPersonId: payer?.id ?? null,
          payerName: payer ? fullName(payer) : "Unknown",
          membershipType: tier,
          adults: form.formAdultCount,
          children: form.formChildCount,
          expectedCents: form.expectedCents,
          formTotalCents: form.formTotalCents,
          // Null when nobody is over the limit any more, such as after the age was corrected.
          overAgeChildAge: childMaxAge !== null && oldestAge > childMaxAge ? oldestAge : null,
          reasons: form.reviewReasons,
          submittedAt: submittedAt?.toISOString() ?? null
        };
      })
    });
  } catch (error) {
    next(error);
  }
};

export const settleRegistration: RequestHandler = async (req, res, next) => {
  try {
    const { clubId, id: staffId } = (res as StaffResponse).locals.staff;
    const { membershipId } = paramsSchema.parse(req.params);
    const { note } = settleSchema.parse(req.body);

    const paymentStatus = await prisma.$transaction(async (tx) => {
      // Locked, so two admins, or an admin and a new delivery, take turns.
      await tx.$queryRaw`SELECT id FROM memberships WHERE id = ${membershipId} AND club_id = ${clubId} FOR UPDATE`;
      const membership = await tx.membership.findFirst({
        where: { id: membershipId, clubId },
        select: {
          paymentStatus: true,
          paymentData: true,
          persons: { orderBy: payerFirst, take: 1, select: { firstName: true, lastName: true } }
        }
      });
      if (!membership) throw new HttpError(404, "MEMBERSHIP_NOT_FOUND", "Membership was not found");
      if (membership.paymentStatus !== NEEDS_REVIEW) {
        throw new HttpError(409, "REGISTRATION_ALREADY_SETTLED", "This registration does not need a review");
      }

      const settledStatus = hasConfirmedPayment(membership.paymentData) ? "paid" : "awaiting_payment";
      await tx.membership.update({ where: { id: membershipId }, data: { paymentStatus: settledStatus } });
      const [payer] = membership.persons;
      await tx.memberEditLog.create({
        data: {
          clubId,
          staffId,
          targetType: "registration_review",
          membershipId,
          targetLabel: payer ? fullName(payer) : "Membership",
          // The note is a from/to pair like the other changes, because the Activity page shows only those.
          changes: {
            paymentStatus: { from: NEEDS_REVIEW, to: settledStatus },
            note: { from: null, to: note }
          }
        }
      });
      return settledStatus;
    });

    res.json({ status: "ok", data: { membershipId, paymentStatus } });
  } catch (error) {
    next(error);
  }
};
