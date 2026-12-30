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
  adultPriceCents: 25_000,
  childPriceCents: 15_050,
  childMaxAge: 20,
  maxMembers: 8,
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
    expect(new Set(Object.values(blank))).toEqual(new Set([""]));
    expect(createPricingFormSchema(2026).safeParse(blank).error?.issues).toHaveLength(9);
  });

  it.each([
    ["seasonYear", "2025", "Enter a year from 2026 to 2028."],
    ["seasonYear", "2029", "Enter a year from 2026 to 2028."],
    ["adultPriceCents", "10000.01", "Enter a price from $0 to $10,000, like $250 or $12.50."],
    ["childMaxAge", "26", "Enter a whole number from 0 to 25."],
    ["maxMembers", "0", "Enter a whole number from 1 to 20."],
    ["babysitterLimit", "1.5", "Enter a whole number from 0 to 5."]
  ])("explains how to fix %s = %s", (field, text, message) => {
    const result = createPricingFormSchema(2026).safeParse({ ...toFormValues(pricing), [field]: text });
    expect(result.error?.issues).toEqual([expect.objectContaining({ path: [field], message })]);
  });

  it("counts changed fields, and does not count the same price typed another way", () => {
    const saved = toFormValues(pricing);
    expect(countChanges({ ...saved, adultPriceCents: "250.00", childMaxAge: " 20 " }, saved)).toBe(0);
    expect(countChanges({ ...saved, adultPriceCents: "260", childMaxAge: "" }, saved)).toBe(2);
  });
});

describe("the worked example", () => {
  it("waits for the fields it needs, and ignores the ones it does not", () => {
    const typed = toFormValues(pricing);
    expect(readExampleRules({ ...typed, seasonYear: "", guestPassAdultCents: "" })).toMatchObject({ childMaxAge: 20 });
    expect(readExampleRules({ ...typed, childPriceCents: "" })).toBeNull();
  });

  it.each([
    [2, 2, 0, "2 adults and 2 children"],
    [1, 1, 1, "1 adult, 1 child and 1 babysitter pass"],
    [2, 0, 0, "2 adults"]
  ])("describes %i adults, %i children and %i babysitters", (adults, children, babysitters, text) => {
    expect(describeHousehold(adults, children, babysitters)).toBe(text);
  });
});
