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
  adultPriceCents: 25_000,
  childPriceCents: 15_000,
  childMaxAge: 20,
  maxMembers: 8,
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
    await save(otherAdminToken, { ...pricing, adultPriceCents: 99_900 }).expect(200);

    expect((await read(adminToken).query({ clubId: otherClubId })).body.data).toBeNull();
    const saved = await save(adminToken, { ...pricing, clubId: otherClubId });

    expect(saved.body.data.adultPriceCents).toBe(25_000);
    expect((await read(otherAdminToken)).body.data.adultPriceCents).toBe(99_900);
    expect(await prisma.clubSettingsChange.count({ where: { clubId: otherClubId } })).toBe(1);
  });

  it("records who saved, with the values before and after", async () => {
    const raised = { ...pricing, adultPriceCents: 27_550 };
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
    const responses = await Promise.all(prices.map((adultPriceCents) => save(adminToken, { ...pricing, adultPriceCents })));
    expect(responses.map(({ status }) => status)).toEqual([200, 200, 200, 200]);

    const changes = await prisma.clubSettingsChange.findMany();
    const priceIn = (value: unknown) => (value as typeof pricing | null)?.adultPriceCents ?? null;
    const replaced = changes.map(({ before }) => priceIn(before));
    // Each price is replaced at most once, so no two saves think they replaced the same one.
    expect(new Set(replaced).size).toBe(prices.length);
    expect(replaced).toContain(null);
  });

  it.each([
    ["seasonYear", [thisYear - 1, thisYear + 3, "2027"], `Season must be a year from ${thisYear} to ${thisYear + 2}.`],
    ["adultPriceCents", [-1, 1_000_001, 10.5, "250", null], "Adult price must be between $0 and $10,000, sent as a whole number of cents."],
    ["childMaxAge", [-1, 26, 1.5], "The oldest child age must be a whole number from 0 to 25."],
    ["maxMembers", [0, 21], "Most people per household must be a whole number from 1 to 20."],
    ["babysitterLimit", [-1, 6], "Babysitter passes per household must be a whole number from 0 to 5."]
  ])("explains what is wrong with %s, and saves nothing", async (field, values, message) => {
    for (const value of [...values, undefined]) {
      const response = await save(adminToken, { ...pricing, [field]: value });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ status: "error", error: { code: "VALIDATION_ERROR", message } });
    }
    expect(await prisma.clubSettings.count()).toBe(0);
    expect(await prisma.clubSettingsChange.count()).toBe(0);
  });

  it("accepts the lowest and highest values allowed", async () => {
    const free = { adultPriceCents: 0, childPriceCents: 0, babysitterPriceCents: 0, guestPassAdultCents: 0, guestPassChildCents: 0 };
    await save(adminToken, { ...free, seasonYear: thisYear, childMaxAge: 0, maxMembers: 1, babysitterLimit: 0 }).expect(200);
    await save(adminToken, {
      ...pricing,
      adultPriceCents: 1_000_000,
      seasonYear: thisYear + 2,
      childMaxAge: 25,
      maxMembers: 20,
      babysitterLimit: 5
    }).expect(200);
  });

  it("does not give a new club any prices", async () => {
    await prisma.club.create({ data: { name: "New", slug: "new" } });
    expect(await prisma.clubSettings.count()).toBe(0);
  });
});
