import { readFileSync } from "node:fs";
import { join } from "node:path";

type SampleTransaction = Record<string, unknown> & { _id: string; amount: number; chargeSnapshot: Record<string, unknown> };

const SAMPLE = readFileSync(
  join(__dirname, "../../docs/integration/samples/transactions-test-contact.sample.json"),
  "utf8"
);

/** Details that GoHighLevel sends along and that we must never keep. No test may find one anywhere. */
export const PRIVATE_DETAILS = ["payer-only@example.com", "203.0.113.77", "4242-card", "secret_of_the_charge"];
const [email, ipAddress, card, clientSecret] = PRIVATE_DETAILS;

/** The sampled payments, newest first: $902 paid, $932 paid, $700 paid and $700 failed, all in test mode. */
export const sampleTransactions = (): SampleTransaction[] =>
  (JSON.parse(SAMPLE) as { data: SampleTransaction[] }).data.map((transaction) => ({
    ...transaction,
    contactEmail: email,
    ipAddress,
    chargeSnapshot: {
      ...transaction.chargeSnapshot,
      client_secret: clientSecret,
      charges: { data: [{ payment_method_details: { card: { last4: card } }, billing_details: { email } }] }
    }
  }));

/** The $902 payment, with changes. Stripe's own figure follows the amount. */
export const payment = (changes: Record<string, unknown> = {}): SampleTransaction => {
  const [first] = sampleTransactions();
  if (!first) throw new Error("The payment sample is empty");
  const changed = { ...first, ...changes };
  return {
    ...changed,
    chargeSnapshot: { ...first.chargeSnapshot, amount_received: Math.round(changed.amount * 100) }
  };
};
