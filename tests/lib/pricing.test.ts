import { describe, expect, it } from "vitest";
import { priceMembership as pageRule } from "../../frontend/src/lib/pricing";
import { priceMembership, type PricingRules } from "../../src/lib/pricing";

const rules: PricingRules = {
  adultPriceCents: 25_000,
  childPriceCents: 15_000,
  childMaxAge: 20,
  maxMembers: 4,
  babysitterPriceCents: 10_000,
  babysitterLimit: 1
};

describe("priceMembership", () => {
  it("adds up adults, children and babysitters", () => {
    expect(priceMembership(rules, [41, 39, 12, 8], 1)).toEqual({
      adults: 2,
      children: 2,
      babysitters: 1,
      totalCents: 90_000
    });
  });

  it("prices someone at the age limit as a child, and one year older as an adult", () => {
    expect(priceMembership(rules, [20], 0)).toEqual({ adults: 0, children: 1, babysitters: 0, totalCents: 15_000 });
    expect(priceMembership(rules, [21], 0)).toEqual({ adults: 1, children: 0, babysitters: 0, totalCents: 25_000 });
  });

  it("counts a baby aged 0 as a child, even when only babies are children", () => {
    expect(priceMembership({ ...rules, childMaxAge: 0 }, [0, 1], 0)).toMatchObject({ adults: 1, children: 1 });
  });

  it("allows a household at the member limit and refuses one person more", () => {
    expect(priceMembership(rules, [40, 40, 40, 40], 0)).toMatchObject({ adults: 4 });
    expect(priceMembership(rules, [40, 40, 40, 40, 40], 0)).toEqual({ problem: "too_many_members" });
  });

  it("allows babysitters up to the limit and refuses one more, without counting them as members", () => {
    expect(priceMembership(rules, [40, 40, 40, 40], 1)).toMatchObject({ babysitters: 1 });
    expect(priceMembership(rules, [40], 2)).toEqual({ problem: "too_many_babysitters" });
    expect(priceMembership({ ...rules, babysitterLimit: 0 }, [40], 1)).toEqual({ problem: "too_many_babysitters" });
  });

  it.each([
    ["nobody", []],
    ["an unreadable age", [40, Number.NaN]],
    ["a negative age", [-1]],
    ["part of a year", [20.5]]
  ])("reports a missing age for %s", (_case, ages) => {
    expect(priceMembership(rules, ages, 0)).toEqual({ problem: "missing_age" });
  });

  it.each([-1, 0.5, Number.NaN])("refuses to price %s babysitters", (babysitters) => {
    expect(() => priceMembership(rules, [40], babysitters)).toThrow(RangeError);
  });
});

describe("the copy of the rule used by the Pricing page", () => {
  it("gives the same answer as the server for every mix of ages, limits and babysitters", () => {
    const households = [[], [Number.NaN], [0], [19], [20], [21], [40, 20], [40, 41, 5, 21], [1, 2, 3, 4, 5]];
    for (const childMaxAge of [0, 19, 20, 25]) {
      for (const maxMembers of [1, 4, 5]) {
        for (const babysitterLimit of [0, 1]) {
          const variant = { ...rules, childMaxAge, maxMembers, babysitterLimit };
          for (const ages of households) {
            for (const babysitters of [0, 1, 2]) {
              expect(pageRule(variant, ages, babysitters)).toEqual(priceMembership(variant, ages, babysitters));
            }
          }
        }
      }
    }
  });
});
