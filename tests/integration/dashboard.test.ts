import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { prisma } from "../../src/lib/prisma";
import { getTestApp } from "../helpers/app";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedMembership, seedStaff } from "../helpers/seed";

describe("GET /api/v1/dashboard/recent (integration)", () => {
  let clubId: string;
  let staffToken: string;

  beforeEach(async () => {
    // Pin the clock to noon NY so "one hour ago" can never cross midnight.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-12T16:00:00Z"));
    await resetDb();
    const club = await seedClub();
    clubId = club.id;
    const staff = await seedStaff({ clubId, name: "Staff", email: "staff@example.com", role: "STAFF" });
    staffToken = loginToken(staff);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("returns only today's events, each carrying the check-in/sign-out pair", async () => {
    const { membership, persons } = await seedMembership({
      clubId,
      persons: [
        { firstName: "Donna", lastName: "Phillips" },
        { firstName: "Tyler", lastName: "Phillips" }
      ]
    });
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000);

    await prisma.checkinEvent.createMany({
      data: [
        // stale: a completed visit from two days ago must NOT appear
        {
          clubId,
          personId: persons[1]!.id,
          membershipId: membership.id,
          eventType: "check_in",
          isActive: false,
          checkedInAt: twoDaysAgo,
          signedOutAt: twoDaysAgo,
          source: "test_seed"
        },
        // today: one completed visit
        {
          clubId,
          personId: persons[0]!.id,
          membershipId: membership.id,
          eventType: "check_in",
          isActive: false,
          checkedInAt: oneHourAgo,
          signedOutAt: thirtyMinAgo,
          source: "test_seed"
        }
      ]
    });

    const app = await getTestApp();
    const response = await request(app)
      .get("/api/v1/dashboard/recent?limit=10")
      .set("Authorization", `Bearer ${staffToken}`);

    expect(response.status).toBe(200);
    expect(response.body.events).toHaveLength(1);
    expect(response.body.events[0]).toMatchObject({
      personName: "Donna Phillips",
      eventType: "sign_out",
      checkedInAt: oneHourAgo.toISOString(),
      signedOutAt: thirtyMinAgo.toISOString()
    });
  });
});

describe("POST /api/v1/dashboard/checkin/manual (integration)", () => {
  let clubId: string;
  let staffToken: string;

  beforeEach(async () => {
    await resetDb();
    const club = await seedClub();
    clubId = club.id;
    const staff = await seedStaff({ clubId, name: "Staff", email: "staff@example.com", role: "STAFF" });
    staffToken = loginToken(staff);
  });

  it("uses active family size as the capacity floor when maxMembers is stale", async () => {
    const { membership, persons } = await seedMembership({
      clubId,
      maxMembers: 1,
      persons: [
        { firstName: "Kelly", lastName: "Oldis" },
        { firstName: "Tyler", lastName: "Oldis" }
      ]
    });
    await prisma.checkinEvent.create({
      data: {
        clubId,
        personId: persons[0]!.id,
        membershipId: membership.id,
        eventType: "check_in",
        isActive: true,
        checkedInAt: new Date(),
        source: "test_seed"
      }
    });

    const app = await getTestApp();
    const response = await request(app)
      .post("/api/v1/dashboard/checkin/manual")
      .set("Authorization", `Bearer ${staffToken}`)
      .send({ personId: persons[1]!.id, numGuests: 0 });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      personName: "Tyler Oldis",
      currentlyCheckedIn: 2
    });
  });

  const checkIn = async (personId: string, numGuests?: number) =>
    request(await getTestApp())
      .post("/api/v1/dashboard/checkin/manual")
      .set("Authorization", `Bearer ${staffToken}`)
      .send({ personId, numGuests });

  it("counts guests on the check-in and takes them from the household's passes", async () => {
    const { membership, persons } = await seedMembership({
      clubId,
      guestPassesTotal: 5,
      guestPassesUsed: 1,
      persons: [{ firstName: "Kelly", lastName: "Oldis" }]
    });

    const tooMany = await checkIn(persons[0]!.id, 5);
    expect(tooMany.status).toBe(403);
    expect(tooMany.body.error).toEqual({ code: "INSUFFICIENT_GUEST_PASSES", message: "Not enough guest passes available" });

    const response = await checkIn(persons[0]!.id, 3);
    const event = await prisma.checkinEvent.findFirstOrThrow({ where: { personId: persons[0]!.id } });
    expect(event).toMatchObject({ numGuests: 3, source: "staff_manual", isActive: true });
    expect(response.body).toEqual({
      success: true,
      message: "Welcome Kelly!",
      personName: "Kelly Oldis",
      checkinEventId: event.id,
      checkedInAt: event.checkedInAt.toISOString(),
      membershipTier: "Family4",
      maxMembers: 4,
      currentlyCheckedIn: 1,
      guestsCheckedIn: 3,
      guestPassesRemaining: 1
    });
    expect((await prisma.membership.findUniqueOrThrow({ where: { id: membership.id } })).guestPassesUsed).toBe(4);
  });

  it("refuses a second check-in, an inactive membership and an unknown person with the same words as before", async () => {
    const active = await seedMembership({ clubId, persons: [{ firstName: "Kelly", lastName: "Oldis" }] });
    const expired = await seedMembership({ clubId, status: "EXPIRED", persons: [{ firstName: "Pat", lastName: "Lee" }] });
    await checkIn(active.persons[0]!.id);

    const answers = [await checkIn(active.persons[0]!.id), await checkIn(expired.persons[0]!.id), await checkIn("nobody")];
    expect(answers.map(({ status, body }) => [status, body.error.code, body.error.message])).toEqual([
      [409, "ALREADY_CHECKED_IN", "Member is already checked in"],
      [422, "MEMBERSHIP_NOT_ACTIVE", "Membership is expired"],
      [404, "PERSON_NOT_FOUND", "Member was not found"]
    ]);
  });
});
