import { readFileSync } from "node:fs";
import { join } from "node:path";

type Delivery = Record<string, unknown> & { "Membership Members": string };

const SAMPLE = readFileSync(join(__dirname, "../fixtures/registration-2027-pay-in-full.sample.json"), "utf8");

/** A fresh copy of the captured delivery, with some of its fields changed. */
export const registrationDelivery = (changes: Record<string, unknown> = {}): Delivery => ({
  ...(JSON.parse(SAMPLE) as Delivery),
  ...changes
});
