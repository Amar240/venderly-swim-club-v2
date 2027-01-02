import { type ConfirmationOutcome, confirmPaymentInBackground } from "./paymentConfirmation";

/** When to look again for a new household's payment, counted from when the household was saved. */
export const LOOK_AGAIN_AFTER_MS = [15_000, 45_000, 90_000, 3 * 60_000, 5 * 60_000];

/** Nothing was settled, so a later look can still find the payment. */
const UNSETTLED: ConfirmationOutcome[] = ["not_found", "not_connected", "ghl_unauthorized", "ghl_unavailable"];

/**
 * Looks for a new household's payment at once, and then a few more times, because GoHighLevel often
 * needs a moment to finish recording it. Stops once the payment is confirmed or needs a review.
 * A restart drops the looks that are left. The timed job finds those households. Never throws.
 */
export const lookForPaymentInBackground = async (membershipId: string): Promise<void> => {
  const savedAt = Date.now();

  const look = async ([next, ...later]: number[]): Promise<void> => {
    const outcome = await confirmPaymentInBackground(membershipId);
    if (outcome && !UNSETTLED.includes(outcome)) return;
    if (next === undefined) return;
    // Set only now, so that a slow look and the one after it never overlap.
    const timer = setTimeout(() => void look(later), Math.max(0, savedAt + next - Date.now()));
    timer.unref(); // A waiting look must not keep a server that is stopping alive.
  };

  await look(LOOK_AGAIN_AFTER_MS);
};
