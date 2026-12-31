import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/lib/prisma";
import { getNewYorkDateTimeParts } from "../../src/lib/timezone";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedStaff } from "../helpers/seed";

const PATH = "/api/v1/admin/settings/pricing";
const thisYear = getNewYorkDateTimeParts(new Date()).year;

const pricing = {
  seasonYear: thisYear,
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
  adultAsChildFeeCents: 5_000,
  babysitterPriceCents: 10_000,
  babysitterLimit: 1,
  guestPassAdultCents: 1_000,
  guestPassChildCents: 500
};

describe("Pricing settings API (integration)", () => {
  const apps = { full: createApp("full"), pilot: createApp("pilot"), demo: createApp("demo") };
  let clubId: string;
  let otherClubId: string;
  let adminId: string;
  let adminToken: string;
  let staffToken: string;
  let otherAdminToken: string;

  const read = (token: string, app = apps.full) => request(app).get(PATH).set("Authorization", `Bearer ${token}`);
  const save = (token: string, body: object, app = apps.full) =>
    request(app).put(PATH).set("Authorization", `Bearer ${token}`).send(body);

  beforeEach(async () => {
    await resetDb();
    clubId = (await seedClub()).id;
    otherClubId = (await prisma.club.create({ data: { name: "Other Club", slug: "other-club" } })).id;
    const admin = await seedStaff({ clubId, name: "Amy Rey", email: "amy@example.com", pin: "123458", role: "ADMIN" });
    adminId = admin.id;
    adminToken = loginToken(admin);
    staffToken = loginToken(await seedStaff({ clubId, email: "desk@example.com", pin: "202658", role: "STAFF" }));
    otherAdminToken = loginToken(
      await seedStaff({ clubId: otherClubId, email: "other@example.com", pin: "303658", role: "ADMIN" })
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it.each(["full", "pilot"] as const)("starts empty, then returns what was saved, in %s mode", async (mode) => {
    const empty = await read(adminToken, apps[mode]);
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ status: "ok", data: null });

    const saved = await save(adminToken, pricing, apps[mode]);
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({
      status: "ok",
      data: { ...pricing, updatedAt: expect.any(String), updatedByName: "Amy Rey" }
    });
    expect((await read(adminToken, apps[mode])).body).toEqual(saved.body);
  });

  it("does not exist in demo mode", async () => {
    expect((await read(adminToken, apps.demo)).status).toBe(404);
  });

  it.each(["full", "pilot"] as const)("refuses pool staff, demo admins and signed-out callers in %s mode", async (mode) => {
    const app = apps[mode];
    const demoClub = await prisma.club.create({ data: { name: "Demo", slug: "demo" } });
    const prospect = await prisma.prospect.create({
      data: {
        clubName: "Demo",
        contactName: "Owner",
        email: "owner@example.com",
        clubId: demoClub.id,
        expiresAt: new Date(Date.now() + 60_000)
      }
    });
    const demoSession = await request(apps.pilot)
      .post(`/api/v1/demo/${demoClub.id}/admin-session`)
      .send({ prospectId: prospect.id })
      .expect(201);

    for (const [token, status, code] of [
      [staffToken, 403, "ADMIN_REQUIRED"],
      [demoSession.body.token, 403, "DEMO_FEATURE_UNAVAILABLE"],
      ["not-a-token", 401, "INVALID_AUTH_TOKEN"]
    ] as const) {
      for (const response of [await read(token, app), await save(token, pricing, app)]) {
        expect(response.status).toBe(status);
        expect(response.body.error.code).toBe(code);
      }
    }
    expect(await prisma.clubSettings.count()).toBe(0);
  });

  it("never returns or changes another club's prices, whatever club id is sent", async () => {
    await save(otherAdminToken, { ...pricing, firstMemberCents: 99_900 }).expect(200);

    expect((await read(adminToken).query({ clubId: otherClubId })).body.data).toBeNull();
    const saved = await save(adminToken, { ...pricing, clubId: otherClubId });

    expect(saved.body.data.firstMemberCents).toBe(61_200);
    expect((await read(otherAdminToken)).body.data.firstMemberCents).toBe(99_900);
    expect(await prisma.clubSettingsChange.count({ where: { clubId: otherClubId } })).toBe(1);
  });

  it("records who saved, with the values before and after", async () => {
    const raised = { ...pricing, firstMemberCents: 27_550 };
    await save(adminToken, pricing).expect(200);
    await save(adminToken, raised).expect(200);

    const changes = await prisma.clubSettingsChange.findMany({ orderBy: { createdAt: "asc" } });
    expect(changes).toEqual([
      expect.objectContaining({ clubId, staffId: adminId, before: null, after: pricing }),
      expect.objectContaining({ clubId, staffId: adminId, before: pricing, after: raised })
    ]);
    expect(await prisma.clubSettings.findMany()).toEqual([
      expect.objectContaining({ ...raised, clubId, updatedByStaffId: adminId })
    ]);
  });

  it("keeps the history in step when several saves arrive together", async () => {
    const prices = [100, 200, 300, 400];
    const responses = await Promise.all(prices.map((firstMemberCents) => save(adminToken, { ...pricing, firstMemberCents })));
    expect(responses.map(({ status }) => status)).toEqual([200, 200, 200, 200]);

    const changes = await prisma.clubSettingsChange.findMany();
    const priceIn = (value: unknown) => (value as typeof pricing | null)?.firstMemberCents ?? null;
    const replaced = changes.map(({ before }) => priceIn(before));
    // Each price is replaced at most once, so no two saves think they replaced the same one.
    expect(new Set(replaced).size).toBe(prices.length);
    expect(replaced).toContain(null);
  });

  it.each([
    ["seasonYear", [thisYear - 1, thisYear + 3, "2027"], `Season must be a year from ${thisYear} to ${thisYear + 2}.`],
    ["firstMemberCents", [-1, 1_000_001, 10.5, "250", null], "First member price must be between $0 and $10,000, sent as a whole number of cents."],
    ["childMaxAge", [-1, 26, 1.5], "The oldest child age must be a whole number from 0 to 25."],
    ["maxAdults", [0, 7], "Most adults per household must be a whole number from 1 to 6."],
    ["maxChildren", [-1, 13], "Most children per household must be a whole number from 0 to 12."],
    ["babysitterLimit", [-1, 6], "Babysitters per household must be a whole number from 0 to 5."]
  ])("explains what is wrong with %s, and saves nothing", async (field, values, message) => {
    for (const value of [...values, undefined]) {
      const response = await save(adminToken, { ...pricing, [field]: value });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ status: "error", error: { code: "VALIDATION_ERROR", message } });
    }
    expect(await prisma.clubSettings.count()).toBe(0);
    expect(await prisma.clubSettingsChange.count()).toBe(0);
  });

  it("explains what is missing from a body in the old shape, and saves nothing", async () => {
    const response = await save(adminToken, {
      seasonYear: thisYear,
      adultPriceCents: 25_000,
      childPriceCents: 15_000,
      childMaxAge: 20,
      maxMembers: 8,
      babysitterPriceCents: 10_000,
      babysitterLimit: 1,
      guestPassAdultCents: 1_000,
      guestPassChildCents: 500
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(response.body.error.message.split("; ")).toEqual([
      "First member price must be between $0 and $10,000, sent as a whole number of cents.",
      "Additional member price must be between $0 and $10,000, sent as a whole number of cents.",
      "Most adults per household must be a whole number from 1 to 6.",
      "Most children per household must be a whole number from 0 to 12.",
      "Send a list of 1 to 8 membership types.",
      "Part owner now price must be between $0 and $10,000, sent as a whole number of cents.",
      "Fee for an adult listed as a child must be between $0 and $10,000, sent as a whole number of cents."
    ]);
    expect(await prisma.clubSettings.count()).toBe(0);
  });

  const type = { name: "Trial year", bondCents: 10_000, trial: true };
  const typesNamed = (count: number) => Array.from({ length: count }, (_, index) => ({ ...type, name: `Type ${index}` }));

  it.each([
    ["an empty list", [], "Send a list of 1 to 8 membership types."],
    ["nine types", typesNamed(9), "Send a list of 1 to 8 membership types."],
    [
      "names that differ only by case and spaces",
      [type, { ...type, name: " TRIAL   year" }],
      "Two membership types have the same name. Give each one its own name."
    ],
    ["a blank name", [{ ...type, name: "   " }], "Each membership type needs a name of 1 to 80 characters."],
    ["a name of 81 characters", [{ ...type, name: "a".repeat(81) }], "Each membership type needs a name of 1 to 80 characters."],
    [
      "part of a cent",
      [{ ...type, bondCents: 0.5 }],
      "Each bond amount must be between $0 and $10,000, sent as a whole number of cents."
    ],
    [
      "no trial setting",
      [{ name: "Trial year", bondCents: 0 }],
      "Each membership type must say whether it is a trial year, as true or false."
    ],
    ["a type that is only text", ["Trial year"], "Each membership type must have a name, a bond amount and a trial year setting."]
  ])("refuses membership types with %s", async (_case, membershipTypes, message) => {
    const response = await save(adminToken, { ...pricing, membershipTypes });

    expect(response.status).toBe(400);
    expect(response.body.error).toEqual({ code: "VALIDATION_ERROR", message });
    expect(await prisma.clubSettings.count()).toBe(0);
  });

  it("saves type names without the spaces around them", async () => {
    const saved = await save(adminToken, { ...pricing, membershipTypes: [{ ...type, name: "  Trial year " }] });
    expect(saved.body.data.membershipTypes).toEqual([type]);
  });

  it("returns settings carried over from the old shape with an empty type list, and records them when replaced", async () => {
    await prisma.clubSettings.create({ data: { ...pricing, membershipTypes: [], clubId } });
    expect((await read(adminToken)).body.data.membershipTypes).toEqual([]);

    await save(adminToken, pricing).expect(200);
    expect(await prisma.clubSettingsChange.findFirst()).toMatchObject({
      before: { ...pricing, membershipTypes: [] },
      after: pricing
    });
  });

  it("accepts the lowest and highest values allowed", async () => {
    await save(adminToken, {
      seasonYear: thisYear,
      firstMemberCents: 0,
      additionalMemberCents: 0,
      maxAdults: 1,
      maxChildren: 0,
      childMaxAge: 0,
      membershipTypes: [{ name: "a", bondCents: 0, trial: false }],
      ownerNowCents: 0,
      adultAsChildFeeCents: 0,
      babysitterPriceCents: 0,
      babysitterLimit: 0,
      guestPassAdultCents: 0,
      guestPassChildCents: 0
    }).expect(200);
    await save(adminToken, {
      ...pricing,
      firstMemberCents: 1_000_000,
      seasonYear: thisYear + 2,
      maxAdults: 6,
      maxChildren: 12,
      childMaxAge: 25,
      membershipTypes: typesNamed(8).map((each) => ({ ...each, name: each.name.padEnd(80, "x"), bondCents: 1_000_000 })),
      babysitterLimit: 5
    }).expect(200);
  });

  it("does not give a new club any prices", async () => {
    await prisma.club.create({ data: { name: "New", slug: "new" } });
    expect(await prisma.clubSettings.count()).toBe(0);
  });
});
