import { describe, expect, it } from "vitest";
import * as page from "../../frontend/src/lib/pricing";
import {
  findMembershipType,
  type Household,
  isPricingComplete,
  listPricingProblems,
  normalizeTypeName,
  priceMembership,
  type PricingRules
} from "../../src/lib/pricing";

const TRIAL = "New member, trial year";
const PAID_IN_FULL = "Bond paid in full";

const rules: PricingRules = {
  firstMemberCents: 61_200,
  additionalMemberCents: 3_000,
  maxAdults: 2,
  maxChildren: 6,
  membershipTypes: [
    { name: TRIAL, bondCents: 10_000, trial: true },
    { name: "Bond year 2", bondCents: 10_000, trial: false },
    { name: "Bond year 3", bondCents: 10_000, trial: false },
    { name: PAID_IN_FULL, bondCents: 0, trial: false }
  ],
  ownerNowCents: 10_000,
  babysitterPriceCents: 10_000,
  babysitterLimit: 1
};

const onePerson: Household = { typeName: TRIAL, adults: 1, children: 0, babysitters: 0, ownerNow: false };

describe("priceMembership", () => {
  it("prices the sample registration, with its parts in order", () => {
    expect(priceMembership(rules, { ...onePerson, adults: 2, children: 2, babysitters: 1 })).toEqual({
      totalCents: 90_200,
      lines: [
        { key: "first_member", cents: 61_200 },
        { key: "additional_members", cents: 9_000 },
        { key: "bond", cents: 10_000 },
        { key: "babysitter", cents: 10_000 }
      ]
    });
  });

  it("charges one adult with the bond paid only for the first member", () => {
    expect(priceMembership(rules, { ...onePerson, typeName: PAID_IN_FULL })).toEqual({
      totalCents: 61_200,
      lines: [{ key: "first_member", cents: 61_200 }]
    });
  });

  it("adds part owner now to a trial year, and refuses it on any other type", () => {
    expect(priceMembership(rules, { ...onePerson, ownerNow: true })).toEqual({
      totalCents: 81_200,
      lines: [
        { key: "first_member", cents: 61_200 },
        { key: "bond", cents: 10_000 },
        { key: "owner_now", cents: 10_000 }
      ]
    });
    expect(priceMembership(rules, { ...onePerson, typeName: "Bond year 2", ownerNow: true })).toEqual({
      problem: "owner_now_not_allowed"
    });
  });

  it.each([
    ["unknown_type", { typeName: "Lifetime" }],
    ["no_adult", { adults: 0, children: 2 }],
    ["too_many_adults", { adults: 3 }],
    ["too_many_children", { children: 7 }],
    ["too_many_babysitters", { babysitters: 2 }]
  ])("reports %s", (problem, change) => {
    expect(priceMembership(rules, { ...onePerson, ...change })).toEqual({ problem });
  });

  it("allows a household that is exactly at every limit", () => {
    expect(priceMembership(rules, { ...onePerson, adults: 2, children: 6, babysitters: 1 })).toMatchObject({
      totalCents: 102_200
    });
  });

  it("matches a type name that differs only by case and spaces", () => {
    expect(priceMembership(rules, { ...onePerson, typeName: "  NEW member,   trial\tyear " })).toMatchObject({
      totalCents: 71_200
    });
  });

  it.each(["adults", "children", "babysitters"])("throws for a number of %s that is not a whole number", (field) => {
    for (const count of [-1, 0.5, Number.NaN]) {
      expect(() => priceMembership(rules, { ...onePerson, [field]: count })).toThrow(RangeError);
    }
  });
});

describe("listPricingProblems", () => {
  it("returns every problem in order, and priceMembership returns the first", () => {
    const household = { typeName: "Bond year 2", adults: 3, children: 7, babysitters: 2, ownerNow: true };
    expect(listPricingProblems(rules, household)).toEqual([
      "too_many_adults",
      "too_many_children",
      "too_many_babysitters",
      "owner_now_not_allowed"
    ]);
    expect(priceMembership(rules, household)).toEqual({ problem: "too_many_adults" });
    expect(listPricingProblems(rules, { ...household, typeName: "Lifetime", adults: 0 })).toEqual([
      "unknown_type",
      "no_adult",
      "too_many_children",
      "too_many_babysitters"
    ]);
  });

  it("is empty for a household that can be priced", () => {
    expect(listPricingProblems(rules, onePerson)).toEqual([]);
  });
});

describe("isPricingComplete", () => {
  it("needs saved settings with at least one membership type", () => {
    expect(isPricingComplete(null)).toBe(false);
    expect(isPricingComplete({ membershipTypes: [] })).toBe(false);
    expect(isPricingComplete(rules)).toBe(true);
  });
});

describe("the copy of the rule used by the Pricing page", () => {
  it("gives the same answer as the server for every mix of types, people and limits", () => {
    const variants = [rules, { ...rules, maxAdults: 1, maxChildren: 0, babysitterLimit: 0 }, { ...rules, membershipTypes: [] }];
    for (const variant of variants) {
      for (const typeName of [TRIAL, ` ${TRIAL.toUpperCase()} `, PAID_IN_FULL, "Lifetime"]) {
        for (const adults of [0, 1, 2, 3]) {
          for (const children of [0, 1, 6, 7]) {
            for (const babysitters of [0, 1, 2]) {
              for (const ownerNow of [true, false]) {
                const household = { typeName, adults, children, babysitters, ownerNow };
                expect(page.priceMembership(variant, household)).toEqual(priceMembership(variant, household));
                expect(page.listPricingProblems(variant, household)).toEqual(listPricingProblems(variant, household));
              }
            }
          }
        }
      }
    }
  });

  it("compares names and checks for finished pricing the same way", () => {
    for (const name of ["", " Bond  YEAR 2 ", "bond\nyear 3", "Bondyear 2"]) {
      expect(page.normalizeTypeName(name)).toBe(normalizeTypeName(name));
      expect(page.findMembershipType(rules.membershipTypes, name)).toEqual(findMembershipType(rules.membershipTypes, name));
    }
    for (const settings of [null, { membershipTypes: [] }, rules]) {
      expect(page.isPricingComplete(settings)).toBe(isPricingComplete(settings));
    }
  });
});
