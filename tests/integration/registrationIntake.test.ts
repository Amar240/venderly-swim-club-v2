import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/lib/prisma";
import { createWebhookSecret, hashWebhookSecret } from "../../src/lib/webhookSecret";
import { guessSeasonYear } from "../../src/services/registrationIntake";
import { registrationDelivery } from "../helpers/registrationSample";
import { resetDb } from "../helpers/reset";
import { seedMembership, seedPricing } from "../helpers/seed";

const LOCATION_ID = "xEQAAncqyDgPvGDBuBWh";
const CONTACT_ID = "SAMPLEcontactId00001";
const SEASON = 2027;
const members = registrationDelivery()["Membership Members"];

describe("Registration intake (integration)", () => {
  const app = createApp("pilot");
  const secret = createWebhookSecret();
  let clubId: string;

  const send = (changes: Record<string, unknown> = {}, webhookSecret = secret) =>
    request(app)
      .post("/webhooks/ghl/registration")
      .set("X-Webhook-Secret", webhookSecret)
      .send(registrationDelivery(changes));

  /** Every accepted delivery gets this one answer, whatever became of it. */
  const deliver = async (changes: Record<string, unknown> = {}) => {
    const response = await send(changes);
    expect({ status: response.status, body: response.body }).toEqual({
      status: 202,
      body: { status: "ok", data: { received: true } }
    });
  };

  const readEvents = () =>
    prisma.webhookEvent.findMany({ orderBy: { receivedAt: "asc" }, select: { id: true, status: true, errorMessage: true } });
  const readMemberships = () =>
    prisma.membership.findMany({ include: { persons: { orderBy: { createdAt: "asc" } } } });
  const readOnlyMembership = async () => {
    const memberships = await readMemberships();
    expect(memberships).toHaveLength(1);
    return memberships[0];
  };
  const expectFailedWithNothingSaved = async (errorMessage: string) => {
    expect(await readEvents()).toEqual([expect.objectContaining({ status: "FAILED", errorMessage })]);
    expect(await prisma.membership.count()).toBe(0);
    expect(await prisma.person.count()).toBe(0);
  };

  beforeEach(async () => {
    await resetDb();
    const club = await prisma.club.create({
      data: { name: "Pool", slug: "pool", ghlLocationId: LOCATION_ID, webhookSecretHash: hashWebhookSecret(secret) }
    });
    clubId = club.id;
    await seedPricing(clubId, SEASON);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("turns the sample into one inactive membership awaiting payment, with five people", async () => {
    await deliver();

    const event = await prisma.webhookEvent.findFirstOrThrow();
    expect(event).toMatchObject({ status: "PROCESSED", errorMessage: null, processedAt: expect.any(Date) });

    const membership = await readOnlyMembership();
    expect(membership).toMatchObject({
      clubId,
      ghlContactId: CONTACT_ID,
      seasonYear: SEASON,
      source: "ghl_registration",
      tier: "New member, trial year",
      maxMembers: 8,
      status: "INACTIVE",
      paymentStatus: "awaiting_payment",
      paymentAmountCents: 0,
      submittedAt: event.receivedAt,
      addressStreet: "100 Example Street",
      addressPostalCode: "19810",
      signupIp: null,
      signupUrl: null
    });
    expect(membership.paymentData).toEqual({
      eventId: event.id,
      registrationHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      expectedCents: 90_200,
      formTotalCents: 90_200,
      dueTodayCents: 90_200,
      plan: "Pay in full",
      schedule: [{ date: "2026-12-30", cents: 90_200 }],
      ownerNow: false,
      formAdultCount: 2,
      formChildCount: 2,
      reviewReasons: []
    });

    const person = { clubId, email: null, phone: null, age: null, ghlContactId: null, isPrimary: false, allergies: null, emergencyContactName: null };
    const family = { ...person, lastName: "Sample", relationship: "family_member" };
    expect(membership.persons).toEqual(
      [
        {
          ...family,
          firstName: "Pat",
          email: "pat.sample@example.com",
          phone: "3025550101",
          ghlContactId: CONTACT_ID,
          isPrimary: true,
          relationship: "self"
        },
        { ...family, firstName: "Jo", phone: "3025550102" },
        { ...family, firstName: "Ari", age: 12 },
        { ...family, firstName: "Bea", age: 11 },
        { ...person, firstName: "Kim", lastName: "Helper", relationship: "babysitter" }
      ].map((expected) => expect.objectContaining(expected))
    );
  });

  it("changes nothing when the same registration arrives again", async () => {
    await deliver();
    const before = await readOnlyMembership();
    await deliver();

    expect(await readOnlyMembership()).toEqual(before);
    expect((await readEvents()).map(({ status }) => status)).toEqual(["PROCESSED", "PROCESSED"]);
  });

  it("asks for a review when the family submits again with another child, and keeps the people", async () => {
    await deliver();
    const before = await readOnlyMembership();
    const change = {
      "Membership Members": `${members}\nChild 3: Cal Sample, age 5`,
      "Child Count": "3",
      "Calculated Total": "932.00"
    };
    await deliver(change);
    await deliver({ ...change, "Child Count": "4" });

    const after = await readOnlyMembership();
    const events = await readEvents();
    expect(after.persons).toEqual(before.persons);
    expect(after).toMatchObject({ paymentStatus: "needs_review", status: "INACTIVE" });
    expect(after.paymentData).toEqual({
      ...(before.paymentData as object),
      reviewReasons: ["submitted_again"],
      submittedAgainEventIds: [events[1].id, events[2].id]
    });
    expect(events.map(({ status }) => status)).toEqual(["PROCESSED", "PROCESSED", "PROCESSED"]);
  });

  it("ends as one membership when the same registration arrives several times at once", async () => {
    await Promise.all(Array.from({ length: 5 }, () => deliver()));

    const membership = await readOnlyMembership();
    expect(membership.persons).toHaveLength(5);
    expect(membership.paymentStatus).toBe("awaiting_payment");
    expect((await readEvents()).every(({ status }) => status === "PROCESSED")).toBe(true);
  });

  it("keeps every event id when changed registrations arrive at once", async () => {
    await deliver();
    await Promise.all(["3", "4", "5"].map((count) => deliver({ "Child Count": count })));

    const { paymentData } = await readOnlyMembership();
    expect((paymentData as { submittedAgainEventIds: string[] }).submittedAgainEventIds).toHaveLength(3);
  });

  it.each([
    ["price_mismatch", { "Calculated Total": "802.00", "Due Today": "802.00", "Payment Schedule": "2026-12-30 = 802.00" }, 90_200],
    ["unknown_membership_type", { "Membership Type": "Lifetime" }, null],
    ["count_mismatch", { "Child Count": "3" }, 90_200],
    ["child_over_age", { "Membership Members": members.replace("age 12", "age 21") }, 90_200]
  ])("saves the household for review: %s", async (reason, changes, expectedCents) => {
    await deliver(changes);

    const membership = await readOnlyMembership();
    expect(membership).toMatchObject({ status: "INACTIVE", paymentStatus: "needs_review" });
    expect(membership.paymentData).toMatchObject({ reviewReasons: [reason], expectedCents });
    expect(membership.persons).toHaveLength(5);
    expect(membership.tier).toBe(reason === "unknown_membership_type" ? "Lifetime" : "New member, trial year");
  });

  it("saves only the payer when the member list cannot be read", async () => {
    await deliver({ "Membership Members": members.replace("Ari Sample", "?") });

    const membership = await readOnlyMembership();
    expect(membership.paymentStatus).toBe("needs_review");
    expect(membership.paymentData).toMatchObject({ reviewReasons: ["unreadable_members"] });
    expect(membership.persons.map(({ firstName }) => firstName)).toEqual(["Pat"]);
  });

  it("uses the type's saved name when the form writes it differently", async () => {
    await deliver({ "Membership Type": "NEW member,  trial year" });
    expect(await readOnlyMembership()).toMatchObject({ tier: "New member, trial year", paymentStatus: "awaiting_payment" });
  });

  describe.each([
    ["never saved pricing", () => prisma.clubSettings.delete({ where: { clubId } })],
    [
      "has not finished its pricing",
      // The saved season differs from any guess, to show it is not used.
      () => prisma.clubSettings.update({ where: { clubId }, data: { membershipTypes: [], seasonYear: 2040 } })
    ]
  ])("for a club that %s", (_name, removePricing) => {
    beforeEach(async () => {
      await removePricing();
    });

    it("creates the household from the delivery, without a price", async () => {
      await deliver({ "Membership Type": "NEW member, trial year + part owner now" });

      const event = await prisma.webhookEvent.findFirstOrThrow();
      expect(event).toMatchObject({ status: "PROCESSED", errorMessage: null });
      const membership = await readOnlyMembership();
      expect(membership).toMatchObject({
        seasonYear: guessSeasonYear(event.receivedAt),
        tier: "NEW member, trial year",
        maxMembers: 4,
        status: "INACTIVE",
        paymentStatus: "awaiting_payment"
      });
      expect(membership.paymentData).toMatchObject({
        expectedCents: null,
        formTotalCents: 90_200,
        ownerNow: true,
        reviewReasons: []
      });
      expect(membership.persons).toHaveLength(5);
    });

    it("still asks for a review when the delivery contradicts itself", async () => {
      await deliver({ "Child Count": "3" });

      const membership = await readOnlyMembership();
      expect(membership).toMatchObject({ maxMembers: 5, paymentStatus: "needs_review" });
      expect(membership.paymentData).toMatchObject({ reviewReasons: ["count_mismatch"], expectedCents: null });
    });

    it("recognises a registration that arrives again", async () => {
      await deliver();
      const before = await readOnlyMembership();
      await deliver();
      expect(await readOnlyMembership()).toEqual(before);

      await deliver({ "Child Count": "3" });
      expect((await readOnlyMembership()).paymentData).toMatchObject({ reviewReasons: ["submitted_again"] });
    });
  });

  it("keeps a delivery it cannot read, naming the field and never its value", async () => {
    await deliver({ "Calculated Total": "1,002.00" });
    await expectFailedWithNothingSaved("unreadable_registration: Calculated Total");
  });

  it("keeps next season's registration as failed, because the contact is already in the club", async () => {
    await deliver();
    const before = await readOnlyMembership();
    await prisma.clubSettings.update({ where: { clubId }, data: { seasonYear: SEASON + 1 } });
    await deliver();

    expect(await readOnlyMembership()).toEqual(before);
    expect((await readEvents())[1]).toMatchObject({ status: "FAILED", errorMessage: "contact_already_in_club" });
  });

  it("allows several memberships without a season for one contact", async () => {
    const seed = () => seedMembership({ clubId, ghlContactId: "older-contact", persons: [] });
    await seed();
    await seed();
    expect(await prisma.membership.count({ where: { ghlContactId: "older-contact", seasonYear: null } })).toBe(2);
  });

  it("refuses another club's secret and stores nothing", async () => {
    const otherSecret = createWebhookSecret();
    await prisma.club.create({
      data: { name: "Other", slug: "other", ghlLocationId: "other", webhookSecretHash: hashWebhookSecret(otherSecret) }
    });

    expect((await send({}, otherSecret)).status).toBe(401);
    expect(await prisma.webhookEvent.count()).toBe(0);
    expect(await prisma.membership.count()).toBe(0);
  });
});
