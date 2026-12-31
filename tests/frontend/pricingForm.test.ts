import { describe, expect, it } from "vitest";
import {
  countChanges,
  createPricingFormSchema,
  describeHousehold,
  formatDollars,
  parseDollars,
  readExampleRules,
  toFormValues
} from "../../frontend/src/lib/pricingForm";

const pricing = {
  seasonYear: 2027,
  firstMemberCents: 61_200,
  additionalMemberCents: 3_050,
  maxAdults: 2,
  maxChildren: 6,
  childMaxAge: 20,
  membershipTypes: [
    { name: "New member, trial year", bondCents: 10_000, trial: true },
    { name: "Bond paid in full", bondCents: 0, trial: false }
  ],
  ownerNowCents: 10_000,
  adultAsChildFeeCents: 5_000,
  babysitterPriceCents: 124_000,
  babysitterLimit: 1,
  guestPassAdultCents: 0,
  guestPassChildCents: 500
};

describe("prices typed in dollars", () => {
  it.each([
    ["250", 25_000],
    ["$250", 25_000],
    [" $1,240.50 ", 124_050],
    ["19.99", 1_999],
    ["12.5", 1_250],
    ["0", 0]
  ])("reads %j as %i cents", (text, cents) => {
    expect(parseDollars(text)).toBe(cents);
  });

  it.each(["", "$", "-5", "1.234", "12,40", "1e3", "free", "2 50"])("does not guess at %j", (text) => {
    expect(parseDollars(text)).toBeNull();
  });

  it("shows cents only when there are some", () => {
    expect([25_000, 124_050, 0].map(formatDollars)).toEqual(["$250", "$1,240.50", "$0"]);
  });
});

describe("the pricing form", () => {
  it("sends back exactly what was loaded", () => {
    expect(createPricingFormSchema(2026).parse(toFormValues(pricing))).toEqual(pricing);
  });

  it("starts blank for a club with no pricing, and every blank field needs an answer", () => {
    const blank = toFormValues(null);
    const { membershipTypes, ...texts } = blank;
    expect(new Set(Object.values(texts))).toEqual(new Set([""]));
    expect(membershipTypes).toEqual([{ name: "", bondCents: "", trial: false }]);
    // Twelve fields, then the name and the bond amount of the first membership type.
    expect(createPricingFormSchema(2026).safeParse(blank).error?.issues).toHaveLength(14);
  });

  it.each([
    ["seasonYear", "2025", "Enter a year from 2026 to 2028."],
    ["seasonYear", "2029", "Enter a year from 2026 to 2028."],
    ["firstMemberCents", "10000.01", "Enter a price from $0 to $10,000, like $250 or $12.50."],
    ["childMaxAge", "26", "Enter a whole number from 0 to 25."],
    ["maxAdults", "0", "Enter a whole number from 1 to 6."],
    ["maxChildren", "13", "Enter a whole number from 0 to 12."],
    ["babysitterLimit", "1.5", "Enter a whole number from 0 to 5."]
  ])("explains how to fix %s = %s", (field, text, message) => {
    const result = createPricingFormSchema(2026).safeParse({ ...toFormValues(pricing), [field]: text });
    expect(result.error?.issues).toEqual([expect.objectContaining({ path: [field], message })]);
  });

  it("counts changed fields, and does not count the same price typed another way", () => {
    const saved = toFormValues(pricing);
    expect(countChanges({ ...saved, firstMemberCents: "612.00", childMaxAge: " 20 " }, saved)).toBe(0);
    expect(countChanges({ ...saved, firstMemberCents: "620", childMaxAge: "" }, saved)).toBe(2);
  });
});

describe("membership types in the form", () => {
  const saved = toFormValues(pricing);
  const [trial, paid] = saved.membershipTypes;
  const issues = (membershipTypes: object[]) =>
    createPricingFormSchema(2026).safeParse({ ...saved, membershipTypes }).error?.issues;

  it("starts with a row to fill in when the saved list is empty, without counting it as a change", () => {
    const unfinished = toFormValues({ ...pricing, membershipTypes: [] });
    expect(unfinished.membershipTypes).toEqual([{ name: "", bondCents: "", trial: false }]);
    expect(countChanges(unfinished, unfinished)).toBe(0);
  });

  it("points at the row that needs fixing", () => {
    expect(issues([trial, { ...paid, name: "  " }])).toEqual([
      expect.objectContaining({ path: ["membershipTypes", 1, "name"], message: "Enter a name of 1 to 80 characters." })
    ]);
    expect(issues([trial, { ...paid, bondCents: "free" }])).toEqual([
      expect.objectContaining({ path: ["membershipTypes", 1, "bondCents"] })
    ]);
    expect(issues([trial, { ...paid, name: " new MEMBER,  trial year" }])).toEqual([
      expect.objectContaining({
        path: ["membershipTypes", 1, "name"],
        message: "Another type has this name. Enter a different one."
      })
    ]);
  });

  it("needs 1 to 8 types", () => {
    const types = (count: number) => Array.from({ length: count }, (_, index) => ({ ...paid, name: `Type ${index}` }));
    expect(issues([])).toHaveLength(1);
    expect(issues(types(8))).toBeUndefined();
    expect(issues(types(9))).toHaveLength(1);
  });

  it.each([
    ["the same bond typed another way", [{ ...trial, bondCents: "100.00" }, paid], 0],
    ["a row edited in two places", [{ ...trial, name: "Trial", bondCents: "90" }, paid], 1],
    ["the first row removed", [paid], 1],
    ["a row added", [trial, paid, { ...paid, name: "Year 2" }], 1],
    ["the rows in another order", [paid, trial], 1]
  ])("counts %s correctly", (_case, membershipTypes, count) => {
    expect(countChanges({ ...saved, membershipTypes }, saved)).toBe(count);
  });
});

describe("the worked example", () => {
  it("waits for the fields it needs, and ignores the ones it does not", () => {
    const typed = toFormValues(pricing);
    expect(readExampleRules({ ...typed, seasonYear: "", guestPassAdultCents: "" })).toMatchObject({
      firstMemberCents: 61_200
    });
    expect(readExampleRules({ ...typed, additionalMemberCents: "" })).toBeNull();
  });

  it("leaves out a membership type that is still being typed, and waits when none is ready", () => {
    const typed = toFormValues(pricing);
    const blank = { name: "", bondCents: "", trial: false };
    expect(readExampleRules({ ...typed, membershipTypes: [...typed.membershipTypes, blank] })?.membershipTypes).toEqual(
      pricing.membershipTypes
    );
    expect(readExampleRules({ ...typed, membershipTypes: [blank] })).toBeNull();
  });

  it.each([
    [2, 2, 0, "2 adults and 2 children"],
    [1, 1, 1, "1 adult, 1 child and 1 babysitter"],
    [2, 0, 0, "2 adults"]
  ])("describes %i adults, %i children and %i babysitters", (adults, children, babysitters, text) => {
    expect(describeHousehold(adults, children, babysitters)).toBe(text);
  });
});
