import { describe, expect, it } from "vitest";
import { buildRegistrationReceipt, buildRegistrationReference } from "../../src/lib/memberReceipt";

describe("buildRegistrationReference", () => {
  it("joins GC, the season's last two digits and 8 characters of the membership id", () => {
    expect(buildRegistrationReference(2027, "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d")).toBe("GC27-1A2B3C4D");
    expect(buildRegistrationReference(2105, "ab-cd-ef-gh-ij")).toBe("GC05-ABCDEFGH");
  });
});

describe("buildRegistrationReceipt", () => {
  const details = {
    clubName: "Graylyn Crest Swim Club",
    seasonYear: 2027,
    membershipType: "New member, trial year",
    adults: 2,
    children: 1,
    babysitters: 0,
    totalCents: 90_200,
    payments: [{ amountCents: 90_200, paidAt: new Date("2026-12-31T03:40:06Z") }]
  };

  it("says what was registered, the total, and what was paid on which day at the club", () => {
    expect(buildRegistrationReceipt(details)).toEqual({
      subject: "2027 Graylyn Crest Swim Club registration",
      body:
        'Your membership for the 2027 season is "New member, trial year". It covers 2 adults and 1 child. ' +
        "The total is $902.00. You paid $902.00 on December 30, 2026."
    });
  });

  it("says so when no payment is confirmed yet", () => {
    expect(buildRegistrationReceipt({ ...details, payments: [] }).body).toMatch(
      /The total is \$902\.00\. We have not confirmed a payment yet\.$/
    );
  });

  it("lists every payment", () => {
    const payments = [
      { amountCents: 100_050, paidAt: new Date("2027-01-02T17:00:00Z") },
      { amountCents: 5_000, paidAt: new Date("2027-02-02T17:00:00Z") }
    ];
    expect(buildRegistrationReceipt({ ...details, payments }).body).toContain(
      "You paid $1,000.50 on January 2, 2027. You paid $50.00 on February 2, 2027."
    );
  });

  it.each([
    [{ children: 3, babysitters: 1 }, "It covers 2 adults, 3 children and 1 babysitter."],
    [{ adults: 1, children: 1, babysitters: 2 }, "It covers 1 adult, 1 child and 2 babysitters."],
    [{ children: 3, babysitters: 0 }, "It covers 2 adults and 3 children."]
  ])("counts babysitters only when there are any: %o", (people, sentence) => {
    expect(buildRegistrationReceipt({ ...details, ...people }).body).toContain(sentence);
  });

  it("leaves the people out when they were not saved", () => {
    expect(buildRegistrationReceipt({ ...details, adults: null }).body).not.toContain("covers");
  });
});
