import type { RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { withMembershipTypes } from "../lib/clubSettings";
import { getAcceptablePayment, needsPaymentHelp, readPaymentState } from "../lib/paymentReview";
import { isPricingComplete } from "../lib/pricing";
import { prisma } from "../lib/prisma";
import { HttpError } from "../middleware/errorHandler";
import type { StaffResponse } from "../middleware/jwtAuth";
import {
  confirmPayment,
  lockMembership,
  paymentAlreadyUsed,
  paymentNotAcceptable,
  recheckObservedPayment,
  recordPayment
} from "../services/paymentConfirmation";
import { sendWelcomeEmailInBackground } from "../services/memberEmails";

const NEEDS_REVIEW = "needs_review";
const NOTE_MESSAGE = "Write a note of 1 to 500 characters that says how you settled this.";

const paramsSchema = z.object({ membershipId: z.string().min(1) });
const settleSchema = z.object(
  {
    note: z
      .string({ required_error: NOTE_MESSAGE, invalid_type_error: NOTE_MESSAGE })
      .trim()
      .min(1, NOTE_MESSAGE)
      .max(500, NOTE_MESSAGE),
    acceptPayment: z.boolean().default(false)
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
        const payment = readPaymentState(paymentData);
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
          dueCents: payment.dueCents,
          paidCents: payment.observedPayment?.amountCents ?? null,
          canAcceptPayment: getAcceptablePayment(payment) !== null,
          needsPaymentHelp: needsPaymentHelp(payment),
          submittedAt: submittedAt?.toISOString() ?? null
        };
      })
    });
  } catch (error) {
    next(error);
  }
};

const membershipNotFound = () => new HttpError(404, "MEMBERSHIP_NOT_FOUND", "Membership was not found");

const requireNeedsReview = ({ paymentStatus }: { paymentStatus: string }): void => {
  if (paymentStatus !== NEEDS_REVIEW) {
    throw new HttpError(409, "REGISTRATION_ALREADY_SETTLED", "This registration does not need a review");
  }
};

/** Asks GoHighLevel, so it runs before the transaction that settles. */
const readPaymentToAccept = async (key: { id: string; clubId: string }) => {
  const membership = await prisma.membership.findFirst({
    where: key,
    select: { clubId: true, ghlContactId: true, paymentStatus: true, paymentData: true }
  });
  if (!membership) throw membershipNotFound();
  requireNeedsReview(membership);
  return recheckObservedPayment(membership);
};

export const settleRegistration: RequestHandler = async (req, res, next) => {
  try {
    const { clubId, id: staffId } = (res as StaffResponse).locals.staff;
    const { membershipId } = paramsSchema.parse(req.params);
    const { note, acceptPayment } = settleSchema.parse(req.body);
    const key = { id: membershipId, clubId };
    const accepted = acceptPayment ? await readPaymentToAccept(key) : null;

    const { paymentStatus, becameActive } = await prisma.$transaction(async (tx) => {
      // Locked, so two admins, or an admin and a new delivery, take turns.
      await lockMembership(tx, key);
      const membership = await tx.membership.findFirst({
        where: key,
        select: {
          status: true,
          paymentStatus: true,
          paymentData: true,
          persons: { orderBy: payerFirst, take: 1, select: { firstName: true, lastName: true } }
        }
      });
      if (!membership) throw membershipNotFound();
      requireNeedsReview(membership);

      const payment = readPaymentState(membership.paymentData);
      if (accepted) {
        // The timed job can have found a second payment while GoHighLevel answered.
        if (getAcceptablePayment(payment)?.transactionId !== accepted.id) throw paymentNotAcceptable();
        await recordPayment(tx, key, membership.paymentData, accepted, { staffId });
      }
      const isPaid = accepted !== null || payment.hasConfirmedPayment;
      const settledStatus = isPaid ? "paid" : "awaiting_payment";
      await tx.membership.update({
        where: { id: membershipId },
        data: { paymentStatus: settledStatus, ...(isPaid ? { status: "ACTIVE" } : {}) }
      });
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
            ...(isPaid ? { status: { from: membership.status, to: "ACTIVE" } } : {}),
            ...(accepted ? { acceptedPayment: { from: null, to: `$${(accepted.amountCents / 100).toFixed(2)}` } } : {}),
            note: { from: null, to: note }
          }
        }
      });
      return { paymentStatus: settledStatus, becameActive: isPaid && membership.status !== "ACTIVE" };
    });
    if (becameActive) void sendWelcomeEmailInBackground(membershipId);

    res.json({ status: "ok", data: { membershipId, paymentStatus } });
  } catch (error) {
    const isUsedPayment = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
    next(isUsedPayment ? paymentAlreadyUsed() : error);
  }
};

/** Looks for the household's payment now, instead of at the next timed run. */
export const checkRegistrationPayment: RequestHandler = async (req, res, next) => {
  try {
    const { clubId, id: staffId } = (res as StaffResponse).locals.staff;
    const { membershipId } = paramsSchema.parse(req.params);
    const key = { id: membershipId, clubId };
    if (!(await prisma.membership.findFirst({ where: key, select: { id: true } }))) throw membershipNotFound();

    const outcome = await confirmPayment(membershipId, { staffId });
    const membership = await prisma.membership.findFirst({ where: key, select: { paymentStatus: true } });
    if (!membership) throw membershipNotFound();

    res.json({ status: "ok", data: { outcome, paymentStatus: membership.paymentStatus } });
  } catch (error) {
    next(error);
  }
};
