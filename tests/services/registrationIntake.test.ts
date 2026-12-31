import { describe, expect, it } from "vitest";
import { readMemberList } from "../../src/lib/registrationMembers";
import { readRegistration } from "../../src/lib/registrationPayload";
import { collectReviewReasons, guessSeasonYear } from "../../src/services/registrationIntake";
import { registrationDelivery } from "../helpers/registrationSample";

const settings = {
  seasonYear: 2027,
  firstMemberCents: 61_200,
  additionalMemberCents: 3_000,
  maxAdults: 2,
  maxChildren: 6,
  childMaxAge: 20,
  membershipTypes: [
    { name: "New member, trial year", bondCents: 10_000, trial: true },
    { name: "Bond paid in full", bondCents: 0, trial: false }
  ],
  ownerNowCents: 10_000,
  babysitterPriceCents: 10_000,
  babysitterLimit: 1
};

const reasonsFor = (
  changes: Record<string, unknown>,
  expectedCents: number | null = 90_200,
  pricing: typeof settings | null = settings
) => {
  const result = readRegistration(registrationDelivery(changes));
  if ("unreadableField" in result) throw new Error(`Could not read ${result.unreadableField}`);
  return collectReviewReasons(result.registration, readMemberList(result.registration.membersText), pricing, expectedCents);
};

const twoPayments = "2026-12-30 = 451.00\n2027-01-30 = 451.00";

describe("collectReviewReasons", () => {
  it("finds nothing wrong with the sample", () => {
    expect(reasonsFor({})).toEqual([]);
  });

  it("collects every reason, not only the first", () => {
    const members = [
      "Adult 1: Pat Sample (paying)",
      "Adult 2: Jo Sample",
      "Adult 3: Lee Sample",
      "Child 1: Ari Sample, age 21",
      "Babysitter: Kim Helper",
      "Babysitter: Lou Helper"
    ].join("\n");

    expect(
      reasonsFor({
        "Membership Members": members,
        "Membership Type": "Bond paid in full + part owner now",
        "Due Today": "100.00"
      })
    ).toEqual([
      "count_mismatch",
      "too_many_adults",
      "too_many_babysitters",
      "owner_now_not_allowed",
      "child_over_age",
      "plan_mismatch"
    ]);
  });

  it("accepts a plan whose payments add up", () => {
    expect(reasonsFor({ "Payment Plan": "2 payments", "Due Today": "451.00", "Payment Schedule": twoPayments })).toEqual([]);
  });

  it.each([
    ["pay in full with less due today", { "Due Today": "451.00", "Payment Schedule": "" }],
    ["payments that do not add up", { "Payment Plan": "2 payments", "Due Today": "451.00", "Payment Schedule": "2026-12-30 = 451.00" }],
    ["a first payment that is not due today", { "Payment Plan": "2 payments", "Due Today": "400.00", "Payment Schedule": twoPayments }],
    ["payment terms it cannot read", { "Payment Schedule": "tomorrow = 902.00" }]
  ])("reports plan_mismatch for %s", (_name, changes) => {
    expect(reasonsFor(changes)).toEqual(["plan_mismatch"]);
  });

  it("compares the price only when there is one to compare", () => {
    expect(reasonsFor({}, 93_200)).toEqual(["price_mismatch"]);
    expect(reasonsFor({}, null)).toEqual([]);
  });

  it("reports a first adult who is not the contact, ignoring case and spaces", () => {
    expect(reasonsFor({ first_name: " PAT ", last_name: "sample" })).toEqual([]);
    expect(reasonsFor({ first_name: "Robin" })).toEqual(["payer_mismatch"]);
  });

  it("skips every pricing check without settings", () => {
    const members = [
      "Adult 1: Pat Sample (paying)",
      "Adult 2: Jo Sample",
      "Adult 3: Lee Sample",
      "Child 1: Ari Sample, age 21",
      "Babysitter: Kim Helper",
      "Babysitter: Lou Helper"
    ].join("\n");
    const changes = {
      "Membership Members": members,
      "Adult Count": "3",
      "Child Count": "1",
      "Membership Type": "Lifetime + part owner now"
    };

    expect(reasonsFor(changes)).not.toEqual([]);
    expect(reasonsFor(changes, null, null)).toEqual([]);
  });

  it("keeps the checks that need no settings", () => {
    const changes = {
      "Membership Members": "Adult 1: Pat Sample (paying)\nChild 1: ?, age 12",
      first_name: "Robin",
      "Due Today": "100.00"
    };
    expect(reasonsFor(changes, null, null)).toEqual([
      "unreadable_members",
      "payer_mismatch",
      "count_mismatch",
      "plan_mismatch"
    ]);
  });
});

describe("guessSeasonYear", () => {
  it.each([
    ["2026-01-15T12:00:00Z", 2026],
    ["2026-08-31T12:00:00Z", 2026],
    ["2026-09-01T12:00:00Z", 2027],
    ["2026-12-31T12:00:00Z", 2027]
  ])("reads %s as season %i", (receivedAt, season) => {
    expect(guessSeasonYear(new Date(receivedAt))).toBe(season);
  });

  it("goes by the date in New York, not in UTC", () => {
    expect(guessSeasonYear(new Date("2026-09-01T02:00:00Z"))).toBe(2026);
    expect(guessSeasonYear(new Date("2027-01-01T02:00:00Z"))).toBe(2027);
  });
});
