export type PricingRules = {
  adultPriceCents: number;
  childPriceCents: number;
  childMaxAge: number;
  maxMembers: number;
  babysitterPriceCents: number;
  babysitterLimit: number;
};

export type PricingProblem = "too_many_members" | "too_many_babysitters" | "missing_age";
export type MembershipPrice = { adults: number; children: number; babysitters: number; totalCents: number };

/**
 * Works out what a household pays for a season from the ages of its members. Babysitters are extra
 * and do not count towards the member limit.
 *
 * A copy of src/lib/pricing.ts on the server, because the two are built apart. Change both together:
 * tests/lib/pricing.test.ts fails when their answers differ.
 */
export const priceMembership = (
  rules: PricingRules,
  ages: number[],
  babysitters: number
): MembershipPrice | { problem: PricingProblem } => {
  // A negative count would quietly lower the price.
  if (!Number.isInteger(babysitters) || babysitters < 0) {
    throw new RangeError("The number of babysitters must be a whole number, 0 or more");
  }
  if (ages.length > rules.maxMembers) return { problem: "too_many_members" };
  if (babysitters > rules.babysitterLimit) return { problem: "too_many_babysitters" };
  // An empty household has no ages to price, so it must not come out as free.
  if (ages.length === 0 || !ages.every((age) => Number.isInteger(age) && age >= 0)) return { problem: "missing_age" };

  const children = ages.filter((age) => age <= rules.childMaxAge).length;
  const adults = ages.length - children;
  const totalCents =
    adults * rules.adultPriceCents + children * rules.childPriceCents + babysitters * rules.babysitterPriceCents;
  return { adults, children, babysitters, totalCents };
};
