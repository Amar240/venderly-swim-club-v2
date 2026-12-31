import type { PaymentCheck, RegistrationToReview } from "./api";
import { describeHousehold, formatDollars, formatPaidDollars } from "./pricingForm";

export const ASK_VENDERLY_ABOUT_PAYMENT = "Ask Venderly to help with this payment.";

type ReasonDetails = Pick<
  RegistrationToReview,
  "membershipType" | "adults" | "children" | "expectedCents" | "formTotalCents" | "overAgeChildAge" | "dueCents" | "paidCents"
>;

/** "2 adults and 1 child", or null when the form's numbers were not saved. */
export const describePeople = ({ adults, children }: Pick<ReasonDetails, "adults" | "children">): string | null =>
  adults === null || children === null ? null : describeHousehold(adults, children, 0) || "Nobody";

/** Without an expected price there is nothing to compare with, so only the form's total is given. */
const describePrice = ({ expectedCents, formTotalCents }: ReasonDetails): string => {
  if (formTotalCents === null) return "The form's total was not saved.";
  const charged = `The form charged ${formatDollars(formTotalCents)}`;
  return expectedCents === null ? `${charged}.` : `${charged}, but your prices come to ${formatDollars(expectedCents)}.`;
};

/** Says in plain words why a registration needs a person to look at it. */
export const describeReviewReason = (reason: string, details: ReasonDetails): string => {
  switch (reason) {
    case "price_mismatch":
      return describePrice(details);
    case "submitted_again":
      return "This family signed up a second time with different details.";
    case "child_over_age":
      return details.overAgeChildAge === null
        ? "A child was listed as older than you allow for a child."
        : `A child is listed as ${details.overAgeChildAge}.`;
    case "count_mismatch": {
      const people = describePeople(details);
      return people
        ? `The form says ${people}, but the list of names does not match.`
        : "The number of people does not match the list of names.";
    }
    case "unreadable_members":
      return "Some of the listed people could not be read, so only the payer was saved.";
    case "payer_mismatch":
      return "The first adult listed is not the person who filled in the form.";
    case "plan_mismatch":
      return "The payment plan could not be read, or does not add up to the form's total.";
    case "unknown_membership_type":
      return `"${details.membershipType}" is not one of your membership types.`;
    case "too_many_adults":
      return "This family has more adults than you allow.";
    case "too_many_children":
      return "This family has more children than you allow.";
    case "too_many_babysitters":
      return "This family has more babysitters than you allow.";
    case "owner_now_not_allowed":
      return "They chose to become a part owner now, but only trial year members can.";
    case "payment_amount_differs":
      return details.paidCents === null || details.dueCents === null
        ? "The payment that was found is not the amount that was due."
        : `Paid ${formatPaidDollars(details.paidCents)}, but ${formatPaidDollars(details.dueCents)} was due.`;
    case "several_payments":
      return "More than one payment was found for this sign-up.";
    case "payment_refunded":
      return "This payment was refunded.";
    default:
      return reason;
  }
};

/** What a registration is waiting for, or undefined when the membership's own status says enough. */
export const getRegistrationStatus = ({
  source,
  paymentStatus
}: {
  source: string;
  paymentStatus: string;
}): string | undefined => {
  if (source !== "ghl_registration") return undefined;
  if (paymentStatus === "needs_review") return "Needs review";
  if (paymentStatus === "awaiting_payment") return "Awaiting payment";
  return undefined;
};

/** What "Check payment" found, and what to do about it. */
export const describePaymentCheck = ({ outcome, paymentStatus }: PaymentCheck): string => {
  const needsReview = paymentStatus === "needs_review";
  switch (outcome) {
    case "confirmed":
      return needsReview
        ? "Payment found. Settle this registration under Needs review to make the household active."
        : "Payment found. This household is now active.";
    case "already_confirmed":
      return "This payment was already confirmed.";
    case "not_found":
      return "No payment found yet.";
    case "not_connected":
      return "GoHighLevel is not connected for this club. Ask Venderly.";
    case "ghl_unauthorized":
      return "GoHighLevel refused the connection. Ask Venderly.";
    case "ghl_unavailable":
      return "GoHighLevel could not be reached. Try again.";
    case "amount_differs":
    case "several_payments":
    case "refunded":
      // Someone who settled it already is not asked again, so it is not under Needs review then.
      return needsReview ? "This payment needs a check. Look under Needs review on the Members page." : ASK_VENDERLY_ABOUT_PAYMENT;
    default:
      return "The payment could not be checked. Try again.";
  }
};

/** "Paid $902.00 on Dec 30", by the pool's own calendar wherever the reader is. */
export const describeConfirmedPayment = ({ amountCents, paidAt }: { amountCents: number; paidAt: string }): string => {
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
  return `Paid ${formatPaidDollars(amountCents)} on ${day.format(new Date(paidAt))}`;
};
