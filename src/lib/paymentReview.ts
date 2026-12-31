import type { Prisma } from "@prisma/client";
import { z } from "zod";

/** Why the payment itself needs a person to look at it. */
export type PaymentReviewReason = "payment_amount_differs" | "several_payments" | "payment_refunded";

export const PAYMENT_REVIEW_REASONS: PaymentReviewReason[] = [
  "payment_amount_differs",
  "several_payments",
  "payment_refunded"
];

/** Nobody at the club can settle these by accepting a payment. */
const NEEDS_VENDERLY: PaymentReviewReason[] = ["several_payments", "payment_refunded"];

const savedCents = z.number().int().nullable().catch(null);
const savedPaymentSchema = z.object({ transactionId: z.string().min(1), amountCents: z.number().int(), paidAt: z.string() });

/** Anything missing or odd is read as unknown, so one row cannot break a list. */
const paymentStateSchema = z.object({
  dueTodayCents: savedCents,
  formTotalCents: savedCents,
  reviewReasons: z.array(z.string()).catch([]),
  observedPayment: savedPaymentSchema.nullable().catch(null),
  confirmedPayment: z.object({ transactionId: z.string().min(1) }).nullable().catch(null)
});

export type PaymentState = {
  /** What the family had to pay when they signed up. */
  dueCents: number | null;
  reviewReasons: string[];
  /** A payment that was found, but not for the amount that was due. */
  observedPayment: z.infer<typeof savedPaymentSchema> | null;
  /** The form's own total is not proof: it says what a family owes, not what was paid. */
  hasConfirmedPayment: boolean;
};

export const readPaymentState = (paymentData: Prisma.JsonValue): PaymentState => {
  const isObject = typeof paymentData === "object" && paymentData !== null && !Array.isArray(paymentData);
  const state = paymentStateSchema.parse(isObject ? paymentData : {});
  return {
    dueCents: state.dueTodayCents ?? state.formTotalCents,
    reviewReasons: state.reviewReasons,
    observedPayment: state.observedPayment,
    hasConfirmedPayment: state.confirmedPayment !== null
  };
};

export const needsPaymentHelp = ({ reviewReasons, hasConfirmedPayment }: PaymentState): boolean =>
  !hasConfirmedPayment && NEEDS_VENDERLY.some((reason) => reviewReasons.includes(reason));

/** The payment a club admin may accept although the amount differs, or null. */
export const getAcceptablePayment = (state: PaymentState): PaymentState["observedPayment"] =>
  state.reviewReasons.includes("payment_amount_differs") && !state.hasConfirmedPayment && !needsPaymentHelp(state)
    ? state.observedPayment
    : null;
