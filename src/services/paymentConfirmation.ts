import { Prisma } from "@prisma/client";
import { GhlError } from "../lib/ghlClient";
import { GHL_PROVIDER } from "../lib/ghlToken";
import { findTransactions, type GhlTransaction, readTransactions } from "../lib/ghlTransactions";
import { logger } from "../lib/logger";
import { getAcceptablePayment, type PaymentReviewReason, readPaymentState } from "../lib/paymentReview";
import { prisma } from "../lib/prisma";
import { HttpError } from "../middleware/errorHandler";
import { connectClub } from "./ghlConnection";
import { sendWelcomeEmailInBackground } from "./memberEmails";

export type ConfirmationOutcome =
  | "confirmed"
  | "already_confirmed"
  | "not_connected"
  | "not_found"
  | "amount_differs"
  | "several_payments"
  | "refunded"
  | "ghl_unauthorized"
  | "ghl_unavailable";

/** Who asked: the app itself, or a person at the club. */
export type RequestedBy = "auto" | { staffId: string };

type Transaction = Prisma.TransactionClient;
type MembershipKey = { id: string; clubId: string };
type ReviewDecision =
  | { outcome: "amount_differs"; payment: GhlTransaction }
  | { outcome: "several_payments" | "refunded" };
type Decision = ReviewDecision | { outcome: "confirmed"; payment: GhlTransaction } | { outcome: "not_found" };
type Counts = { transactions: number; notReady: number; unreadable: number; candidates: number; statuses: string };

const MINUTE_MS = 60_000;
// The form takes the payment first, and GoHighLevel's webhook follows within about a minute.
const WINDOW_BEFORE_MS = 15 * MINUTE_MS;
const WINDOW_AFTER_MS = 10 * MINUTE_MS;

const REVIEW_REASONS: Record<ReviewDecision["outcome"], PaymentReviewReason> = {
  amount_differs: "payment_amount_differs",
  several_payments: "several_payments",
  refunded: "payment_refunded"
};

/** Anything but exactly "test" means live, so a missing setting can never let a test payment count. */
const isInCountingMode = ({ liveMode }: GhlTransaction): boolean => liveMode === (process.env.GHL_PAYMENT_MODE !== "test");

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

const describePayment = ({ id, amountCents, createdAt }: GhlTransaction) => ({
  transactionId: id,
  amountCents,
  paidAt: createdAt.toISOString()
});

const listPayments = async (clubId: string, contactId: string) => {
  const { client, locationId } = await connectClub(clubId);
  const items = findTransactions(await client.listTransactionsForContact(locationId, contactId));
  if (!items) throw new GhlError("bad_response");
  const { transactions, notReady, ...seen } = readTransactions(items);
  const isContacts = (transaction: GhlTransaction): boolean => transaction.contactId === contactId;
  return { transactions: transactions.filter(isContacts), notReady: notReady.filter(isContacts), ...seen };
};

const findCandidates = async (clubId: string, submittedAt: Date, transactions: GhlTransaction[]) => {
  const from = submittedAt.getTime() - WINDOW_BEFORE_MS;
  const to = submittedAt.getTime() + WINDOW_AFTER_MS;
  const fitting = transactions.filter(
    (transaction) =>
      isInCountingMode(transaction) &&
      transaction.sourceType === "form" &&
      transaction.currency.toLowerCase() === "usd" &&
      transaction.createdAt.getTime() >= from &&
      transaction.createdAt.getTime() <= to
  );
  const used = await prisma.membershipPayment.findMany({
    where: { clubId, provider: GHL_PROVIDER, transactionId: { in: fitting.map(({ id }) => id) } },
    select: { transactionId: true }
  });
  const usedIds = new Set(used.map(({ transactionId }) => transactionId));
  return fitting.filter(({ id }) => !usedIds.has(id));
};

const decide = (candidates: GhlTransaction[], dueCents: number | null): Decision => {
  // Money that was given back was paid first, whatever the status says by then.
  const paid = candidates.filter(({ status, refundedCents }) => status === "succeeded" || refundedCents > 0);
  const [payment] = paid;
  if (!payment) return { outcome: "not_found" };
  if (paid.length > 1) return { outcome: "several_payments" };
  if (payment.amountCents !== dueCents) return { outcome: "amount_differs", payment };
  if (payment.refundedCents > 0) return { outcome: "refunded" };
  return { outcome: "confirmed", payment };
};

export const lockMembership = (tx: Transaction, { id, clubId }: MembershipKey) =>
  tx.$queryRaw`SELECT id FROM memberships WHERE id = ${id} AND club_id = ${clubId} FOR UPDATE`;

/** Needs the membership row locked. Fails with a unique violation when the payment already belongs to a household. */
export const recordPayment = async (
  tx: Transaction,
  { id, clubId }: MembershipKey,
  paymentData: Prisma.JsonValue,
  payment: GhlTransaction,
  by: RequestedBy
): Promise<void> => {
  await tx.membershipPayment.create({
    data: {
      clubId,
      membershipId: id,
      provider: GHL_PROVIDER,
      transactionId: payment.id,
      amountCents: payment.amountCents,
      currency: payment.currency,
      refundedCents: payment.refundedCents,
      liveMode: payment.liveMode,
      paidAt: payment.createdAt,
      chargeId: payment.chargeId,
      submissionId: payment.submissionId,
      source: by === "auto" ? "auto" : "manual",
      confirmedByStaffId: by === "auto" ? null : by.staffId
    }
  });
  await tx.membership.update({
    where: { id },
    data: {
      paymentAmountCents: payment.amountCents,
      externalOrderId: payment.id,
      ...(payment.chargeId?.startsWith("pi_") ? { stripePaymentIntentId: payment.chargeId } : {}),
      paymentData: { ...(paymentData as Prisma.JsonObject | null), confirmedPayment: describePayment(payment) }
    }
  });
};

/** Runs `change` with the membership locked, unless its payment was confirmed meanwhile. */
const changeUnpaid = async (
  key: MembershipKey,
  outcome: ConfirmationOutcome,
  change: (tx: Transaction, saved: { paymentStatus: string; paymentData: Prisma.JsonValue }) => Promise<void>
): Promise<ConfirmationOutcome> => {
  try {
    return await prisma.$transaction(async (tx) => {
      await lockMembership(tx, key);
      const saved = await tx.membership.findFirst({
        where: { ...key, payments: { none: {} } },
        select: { paymentStatus: true, paymentData: true }
      });
      if (!saved) return "already_confirmed";
      await change(tx, saved);
      return outcome;
    });
  } catch (error) {
    if (isUniqueViolation(error)) return "already_confirmed";
    throw error;
  }
};

const confirm = (key: MembershipKey, payment: GhlTransaction, by: RequestedBy) =>
  changeUnpaid(key, "confirmed", async (tx, { paymentStatus, paymentData }) => {
    await recordPayment(tx, key, paymentData, payment, by);
    // A household that needs a review becomes active when someone settles it.
    if (paymentStatus === "awaiting_payment") {
      await tx.membership.update({ where: { id: key.id }, data: { paymentStatus: "paid", status: "ACTIVE" } });
    }
  });

const askForReview = (key: MembershipKey, decision: ReviewDecision) =>
  changeUnpaid(key, decision.outcome, async (tx, { paymentData }) => {
    const reason = REVIEW_REASONS[decision.outcome];
    const { reviewReasons } = readPaymentState(paymentData);
    // Asked before. If it is no longer on the list, a person settled it, and that stands.
    if (reviewReasons.includes(reason)) return;
    await tx.membership.update({
      where: { id: key.id },
      data: {
        paymentStatus: "needs_review",
        paymentData: {
          ...(paymentData as Prisma.JsonObject | null),
          reviewReasons: [...reviewReasons, reason],
          ...("payment" in decision ? { observedPayment: describePayment(decision.payment) } : {})
        }
      }
    });
  });

const runConfirmation = async (
  membershipId: string,
  by: RequestedBy
): Promise<{ outcome: ConfirmationOutcome; counts?: Counts }> => {
  const membership = await prisma.membership.findUnique({
    where: { id: membershipId },
    select: {
      id: true,
      clubId: true,
      source: true,
      ghlContactId: true,
      submittedAt: true,
      paymentData: true,
      _count: { select: { payments: true } }
    }
  });
  if (!membership) return { outcome: "not_found" };
  const { id, clubId, ghlContactId, submittedAt } = membership;
  if (membership.source !== "ghl_registration" || membership._count.payments > 0) return { outcome: "already_confirmed" };
  if (!ghlContactId || !submittedAt) return { outcome: "not_found" };

  let payments: Awaited<ReturnType<typeof listPayments>>;
  try {
    payments = await listPayments(clubId, ghlContactId);
  } catch (error) {
    if (error instanceof HttpError) return { outcome: "not_connected" };
    if (!(error instanceof GhlError)) throw error;
    const isRefused = error.name === "unauthorized" || error.name === "missing_scope";
    return { outcome: isRefused ? "ghl_unauthorized" : "ghl_unavailable" };
  }

  const candidates = await findCandidates(clubId, submittedAt, payments.transactions);
  const counts = {
    transactions: payments.transactions.length,
    notReady: payments.notReady.length,
    unreadable: payments.unreadableCount,
    candidates: candidates.length,
    statuses: payments.statuses.join(",")
  };
  const decision = decide(candidates, readPaymentState(membership.paymentData).dueCents);
  if (decision.outcome === "not_found") return { outcome: "not_found", counts };
  const key = { id, clubId };
  const outcome =
    decision.outcome === "confirmed" ? await confirm(key, decision.payment, by) : await askForReview(key, decision);
  return { outcome, counts };
};

/**
 * Looks for a household's payment in GoHighLevel, and makes the household active when exactly the
 * amount that was due was paid. The caller checks that whoever asked may see this membership.
 */
export const confirmPayment = async (membershipId: string, by: RequestedBy): Promise<ConfirmationOutcome> => {
  const { outcome, counts } = await runConfirmation(membershipId, by);
  logger.info("Payment checked", { membershipId, outcome, ...counts });
  // Not awaited, so the email cannot hold up or undo the confirmation. Nothing is sent while a review is open.
  if (outcome === "confirmed") void sendWelcomeEmailInBackground(membershipId);
  return outcome;
};

/** For callers that go on whatever happens. Never throws: null means that the check itself failed. */
export const confirmPaymentInBackground = async (membershipId: string): Promise<ConfirmationOutcome | null> => {
  try {
    return await confirmPayment(membershipId, "auto");
  } catch (error) {
    // Only the kind of error: a database message can repeat the family's details.
    logger.error("Payment check failed", { membershipId, cause: error instanceof Error ? error.name : "Unknown" });
    return null;
  }
};

const refuse = (code: string, message: string) => new HttpError(409, code, message);
export const paymentAlreadyUsed = () =>
  refuse("PAYMENT_ALREADY_USED", "This payment already belongs to another household. Nothing was changed.");
export const paymentNotAcceptable = () =>
  refuse("PAYMENT_NOT_ACCEPTABLE", "There is no payment to accept for this registration.");

/** Reads the payment again before a person accepts it, and throws an HttpError that says why it no longer counts. */
export const recheckObservedPayment = async (membership: {
  clubId: string;
  ghlContactId: string | null;
  paymentData: Prisma.JsonValue;
}): Promise<GhlTransaction> => {
  const observed = getAcceptablePayment(readPaymentState(membership.paymentData));
  if (!observed || !membership.ghlContactId) throw paymentNotAcceptable();

  let transactions: GhlTransaction[];
  try {
    const payments = await listPayments(membership.clubId, membership.ghlContactId);
    // With those that are not ready, so the person hears that it did not go through, not that it is gone.
    transactions = [...payments.transactions, ...payments.notReady];
  } catch (error) {
    if (error instanceof HttpError) {
      throw refuse("GHL_NOT_CONNECTED", "GoHighLevel is not connected for this club. Ask Venderly.");
    }
    if (!(error instanceof GhlError)) throw error;
    // Never GoHighLevel's own 401 or 403, which would tell our app that the admin's sign-in had ended.
    throw error.name === "unauthorized" || error.name === "missing_scope"
      ? new HttpError(502, "GHL_TOKEN_REFUSED", "GoHighLevel refused the connection. Ask Venderly.")
      : new HttpError(502, "GHL_UNAVAILABLE", "GoHighLevel could not be reached. Try again.");
  }

  const payment = transactions.find(({ id }) => id === observed.transactionId);
  if (!payment) throw refuse("PAYMENT_NOT_FOUND", "GoHighLevel no longer shows this payment. Nothing was changed.");
  if (payment.refundedCents > 0) throw refuse("PAYMENT_REFUNDED", "This payment was refunded. Nothing was changed.");
  if (payment.status !== "succeeded") {
    throw refuse("PAYMENT_NOT_SUCCEEDED", "This payment did not go through. Nothing was changed.");
  }
  if (!isInCountingMode(payment)) {
    throw refuse("PAYMENT_WRONG_MODE", "This is not the kind of payment that counts here. Nothing was changed.");
  }
  // The person agreed to the amount on their screen, not to another one.
  if (payment.amountCents !== observed.amountCents) {
    throw refuse("PAYMENT_CHANGED", "The amount of this payment has changed. Nothing was changed.");
  }
  return payment;
};
