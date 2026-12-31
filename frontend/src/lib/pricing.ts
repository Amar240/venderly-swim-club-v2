export type MembershipType = { name: string; bondCents: number; trial: boolean };

export type PricingRules = {
  firstMemberCents: number;
  additionalMemberCents: number;
  maxAdults: number;
  maxChildren: number;
  membershipTypes: MembershipType[];
  ownerNowCents: number;
  babysitterPriceCents: number;
  babysitterLimit: number;
};

export type Household = {
  typeName: string;
  adults: number;
  children: number;
  babysitters: number;
  ownerNow: boolean;
};

export type PricingProblem =
  | "unknown_type"
  | "no_adult"
  | "too_many_adults"
  | "too_many_children"
  | "too_many_babysitters"
  | "owner_now_not_allowed";

export type PriceLine = {
  key: "first_member" | "additional_members" | "bond" | "babysitter" | "owner_now";
  cents: number;
};
export type MembershipPrice = { totalCents: number; lines: PriceLine[] };

/** Two type names are the same when they differ only by case or by extra spaces. */
export const normalizeTypeName = (name: string): string => name.trim().replace(/\s+/g, " ").toLowerCase();

/** The one way to look up a membership type by name. */
export const findMembershipType = (types: MembershipType[], name: string): MembershipType | undefined =>
  types.find((type) => normalizeTypeName(type.name) === normalizeTypeName(name));

/** Whether a registration can be priced. Settings without a membership type are not finished. */
export const isPricingComplete = (settings: Pick<PricingRules, "membershipTypes"> | null): boolean =>
  settings !== null && settings.membershipTypes.length > 0;

/** Every reason a household cannot be priced, in the order of PricingProblem. Empty when it can. */
export const listPricingProblems = (
  rules: PricingRules,
  { typeName, adults, children, babysitters, ownerNow }: Household
): PricingProblem[] => {
  // A negative count would quietly lower the price.
  if (![adults, children, babysitters].every((count) => Number.isInteger(count) && count >= 0)) {
    throw new RangeError("The numbers of adults, children and babysitters must be whole numbers, 0 or more");
  }
  const type = findMembershipType(rules.membershipTypes, typeName);
  const problems: PricingProblem[] = [];
  if (!type) problems.push("unknown_type");
  if (adults < 1) problems.push("no_adult");
  if (adults > rules.maxAdults) problems.push("too_many_adults");
  if (children > rules.maxChildren) problems.push("too_many_children");
  if (babysitters > rules.babysitterLimit) problems.push("too_many_babysitters");
  // Whether an unknown type allows this cannot be known.
  if (ownerNow && type && !type.trial) problems.push("owner_now_not_allowed");
  return problems;
};

/**
 * Works out what a household pays for a season, the same way the club's sign-up form does. When
 * several problems apply, the first in the order of PricingProblem is returned.
 *
 * A copy of src/lib/pricing.ts on the server, because the two are built apart. Change both together:
 * tests/lib/pricing.test.ts fails when their answers differ.
 */
export const priceMembership = (
  rules: PricingRules,
  household: Household
): MembershipPrice | { problem: PricingProblem } => {
  const [problem] = listPricingProblems(rules, household);
  const type = findMembershipType(rules.membershipTypes, household.typeName);
  if (problem || !type) return { problem: problem ?? "unknown_type" };

  const { adults, children, babysitters, ownerNow } = household;
  const additionalMembers = adults + children - 1;
  const lines: PriceLine[] = [{ key: "first_member", cents: rules.firstMemberCents }];
  if (additionalMembers > 0) {
    lines.push({ key: "additional_members", cents: additionalMembers * rules.additionalMemberCents });
  }
  if (type.bondCents > 0) lines.push({ key: "bond", cents: type.bondCents });
  if (babysitters > 0) lines.push({ key: "babysitter", cents: babysitters * rules.babysitterPriceCents });
  if (ownerNow) lines.push({ key: "owner_now", cents: rules.ownerNowCents });

  return { totalCents: lines.reduce((total, line) => total + line.cents, 0), lines };
};
