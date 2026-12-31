import { describe, expect, it } from "vitest";
import { getAcceptablePayment, needsPaymentHelp, readPaymentState } from "../../src/lib/paymentReview";

const observedPayment = { transactionId: "txn-1", amountCents: 70_000, paidAt: "2026-12-31T03:40:06.212Z" };
const state = (reviewReasons: string[], more: object = {}) => readPaymentState({ reviewReasons, observedPayment, ...more });

describe("payment state", () => {
  it("is due today's amount, or the form's total without one", () => {
    expect(readPaymentState({ dueTodayCents: 45_100, formTotalCents: 90_200 }).dueCents).toBe(45_100);
    expect(readPaymentState({ dueTodayCents: null, formTotalCents: 90_200 }).dueCents).toBe(90_200);
  });

  it.each([[null], ["text"], [[]], [{ reviewReasons: 5, observedPayment: { amountCents: "700" }, dueTodayCents: "902" }]])(
    "reads %j as unknown",
    (paymentData) => {
      expect(readPaymentState(paymentData)).toEqual({
        dueCents: null,
        reviewReasons: [],
        observedPayment: null,
        hasConfirmedPayment: false
      });
    }
  );

  it("lets an admin accept only a payment whose amount differs", () => {
    expect(getAcceptablePayment(state(["price_mismatch", "payment_amount_differs"]))).toEqual(observedPayment);
    expect(getAcceptablePayment(state(["price_mismatch"]))).toBeNull();
    expect(getAcceptablePayment(state(["payment_amount_differs", "several_payments"]))).toBeNull();
    expect(getAcceptablePayment(state(["payment_amount_differs"], { observedPayment: undefined }))).toBeNull();
    expect(getAcceptablePayment(state(["payment_amount_differs"], { confirmedPayment: { transactionId: "txn-2" } }))).toBeNull();
  });

  it("needs Venderly for several payments and refunds", () => {
    expect(needsPaymentHelp(state(["several_payments"]))).toBe(true);
    expect(needsPaymentHelp(state(["payment_refunded"]))).toBe(true);
    expect(needsPaymentHelp(state(["payment_amount_differs"]))).toBe(false);
    expect(needsPaymentHelp(state(["several_payments"], { confirmedPayment: { transactionId: "txn-2" } }))).toBe(false);
  });
});
