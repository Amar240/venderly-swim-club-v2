import { describe, expect, it } from "vitest";
import { describeSettleError } from "../../frontend/src/lib/apiErrors";
import {
  describeConfirmedPayment,
  describePaymentCheck,
  describePeople,
  describeReviewReason,
  getRegistrationStatus
} from "../../frontend/src/lib/registrationReview";

const details = {
  membershipType: "Lifetime",
  adults: 2,
  children: 3,
  expectedCents: 93_200,
  formTotalCents: 90_200,
  overAgeChildAge: 21,
  dueCents: 90_200,
  paidCents: 70_000
};

describe("describeReviewReason", () => {
  it.each([
    ["price_mismatch", "The form charged $902, but your prices come to $932."],
    ["submitted_again", "This family signed up a second time with different details."],
    ["child_over_age", "A child is listed as 21."],
    ["count_mismatch", "The form says 2 adults and 3 children, but the list of names does not match."],
    ["payment_amount_differs", "Paid $700.00, but $902.00 was due."],
    ["several_payments", "More than one payment was found for this sign-up."],
    ["payment_refunded", "This payment was refunded."],
    ["unknown_membership_type", '"Lifetime" is not one of your membership types.']
  ])("explains %s with the family's own details", (reason, sentence) => {
    expect(describeReviewReason(reason, details)).toBe(sentence);
  });

  it.each([
    "unreadable_members",
    "payer_mismatch",
    "plan_mismatch",
    "too_many_adults",
    "too_many_children",
    "too_many_babysitters",
    "owner_now_not_allowed"
  ])("puts %s in plain words", (reason) => {
    expect(describeReviewReason(reason, details)).toMatch(/^[A-Z][^_]+\.$/);
  });

  it("never compares prices when none was expected", () => {
    expect(describeReviewReason("price_mismatch", { ...details, expectedCents: null })).toBe("The form charged $902.");
  });

  it("does without details that were not saved", () => {
    const unknown = { ...details, adults: null, children: null, formTotalCents: null, overAgeChildAge: null, paidCents: null };
    for (const reason of ["price_mismatch", "child_over_age", "count_mismatch", "payment_amount_differs"]) {
      expect(describeReviewReason(reason, unknown)).not.toMatch(/null|\$/);
    }
    expect(describePeople(unknown)).toBeNull();
  });
});

describe("getRegistrationStatus", () => {
  it("says what a registration waits for", () => {
    const source = "ghl_registration";
    expect(getRegistrationStatus({ source, paymentStatus: "needs_review" })).toBe("Needs review");
    expect(getRegistrationStatus({ source, paymentStatus: "awaiting_payment" })).toBe("Awaiting payment");
    expect(getRegistrationStatus({ source, paymentStatus: "paid" })).toBeUndefined();
  });

  it("leaves other memberships alone", () => {
    expect(getRegistrationStatus({ source: "ghl_signup", paymentStatus: "needs_review" })).toBeUndefined();
  });
});

describe("describePaymentCheck", () => {
  it.each([
    ["confirmed", "paid", "Payment found. This household is now active."],
    ["confirmed", "needs_review", "Payment found. Settle this registration under Needs review to make the household active."],
    ["already_confirmed", "paid", "This payment was already confirmed."],
    ["not_found", "awaiting_payment", "No payment found yet."],
    ["not_connected", "awaiting_payment", "GoHighLevel is not connected for this club. Ask Venderly."],
    ["ghl_unavailable", "awaiting_payment", "GoHighLevel could not be reached. Try again."],
    ["amount_differs", "needs_review", "This payment needs a check. Look under Needs review on the Members page."],
    ["refunded", "awaiting_payment", "Ask Venderly to help with this payment."]
  ])("explains %s while %s", (outcome, paymentStatus, sentence) => {
    expect(describePaymentCheck({ outcome, paymentStatus })).toBe(sentence);
  });
});

describe("describeConfirmedPayment", () => {
  it("gives the amount with cents and the day in New York", () => {
    expect(describeConfirmedPayment({ amountCents: 90_200, paidAt: "2026-12-31T03:40:06.212Z" })).toBe("Paid $902.00 on Dec 30");
  });
});

describe("describeSettleError", () => {
  const failure = (status: number, code: string) => ({ isAxiosError: true, response: { status, data: { error: { code } } } });

  it.each([
    [failure(409, "REGISTRATION_ALREADY_SETTLED"), /already settled/],
    [failure(404, "MEMBERSHIP_NOT_FOUND"), /find that registration/],
    [failure(400, "VALIDATION_ERROR"), /Write a note/],
    [failure(409, "PAYMENT_REFUNDED"), /was refunded, so nothing was changed/],
    [failure(502, "GHL_UNAVAILABLE"), /could not be reached.*try again/],
    [failure(403, "ADMIN_REQUIRED"), /Only a club admin/]
  ])("explains %o", (error, sentence) => {
    expect(describeSettleError(error)).toMatch(sentence);
  });
});
