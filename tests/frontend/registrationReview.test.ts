import { describe, expect, it } from "vitest";
import { describeSettleError } from "../../frontend/src/lib/apiErrors";
import { describePeople, describeReviewReason, getRegistrationStatus } from "../../frontend/src/lib/registrationReview";

const details = {
  membershipType: "Lifetime",
  adults: 2,
  children: 3,
  expectedCents: 93_200,
  formTotalCents: 90_200,
  overAgeChildAge: 21
};

describe("describeReviewReason", () => {
  it.each([
    ["price_mismatch", "The form charged $902, but your prices come to $932."],
    ["submitted_again", "This family signed up a second time with different details."],
    ["child_over_age", "A child is listed as 21."],
    ["count_mismatch", "The form says 2 adults and 3 children, but the list of names does not match."],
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
    const unknown = { ...details, adults: null, children: null, formTotalCents: null, overAgeChildAge: null };
    for (const reason of ["price_mismatch", "child_over_age", "count_mismatch"]) {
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

describe("describeSettleError", () => {
  const failure = (status: number, code: string) => ({ isAxiosError: true, response: { status, data: { error: { code } } } });

  it.each([
    [failure(409, "REGISTRATION_ALREADY_SETTLED"), /already settled/],
    [failure(404, "MEMBERSHIP_NOT_FOUND"), /find that registration/],
    [failure(400, "VALIDATION_ERROR"), /Write a note/],
    [failure(403, "ADMIN_REQUIRED"), /Only a club admin/]
  ])("explains %o", (error, sentence) => {
    expect(describeSettleError(error)).toMatch(sentence);
  });
});
