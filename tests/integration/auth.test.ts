import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import request from "supertest";
import { prisma } from "../../src/lib/prisma";
import { getTestApp } from "../helpers/app";
import { resetDb } from "../helpers/reset";
import { seedClub, seedPricing, seedStaff } from "../helpers/seed";

const postLogin = async (pin: string, ip: string, clubSlug = "test-club") => {
  const app = await getTestApp();
  return request(app).post("/api/v1/auth/login").set("X-Forwarded-For", ip).send({ clubSlug, pin });
};

describe("POST /api/v1/auth/login (integration)", () => {
  let clubId: string;
  let createdStaffIds: string[] = [];

  beforeEach(async () => {
    await resetDb();
    createdStaffIds = [];
    const club = await seedClub();
    clubId = club.id;
    const admin = await seedStaff({ clubId, name: "Admin", email: "admin@example.com", pin: "123458", role: "ADMIN" });
    const staff = await seedStaff({ clubId, name: "Front Desk", email: "desk@example.com", pin: "202658", role: "STAFF" });
    createdStaffIds.push(admin.id, staff.id);
  });

  afterEach(async () => {
    if (createdStaffIds.length > 0) {
      await prisma.staff.deleteMany({ where: { id: { in: createdStaffIds } } });
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("returns a working JWT for a correct PIN", async () => {
    const response = await postLogin("123458", "10.1.0.1");

    expect(response.status).toBe(200);
    expect(response.body.data.staff).toMatchObject({ role: "ADMIN", email: "admin@example.com", clubId });
    expect(response.body.data.club).toEqual({ id: clubId, name: "Test Club", slug: "test-club", isInternal: false, seasonYear: null });

    // The token must actually work against a protected endpoint
    const app = await getTestApp();
    const protectedResponse = await request(app)
      .get("/api/v1/members")
      .set("Authorization", `Bearer ${response.body.data.token}`);
    expect(protectedResponse.status).toBe(200);
  });

  it("tells pool staff the season their own club saved", async () => {
    const otherClub = await prisma.club.create({ data: { name: "Other Club", slug: "other-club" } });
    await seedPricing(otherClub.id, 2028);
    await seedPricing(clubId, 2027);

    const response = await postLogin("202658", "10.1.0.14");

    expect(response.body.data.staff.role).toBe("STAFF");
    expect(response.body.data.club.seasonYear).toBe(2027);
    expect(response.body.data.club).not.toHaveProperty("settings");
  });

  it("accepts a PIN only at the club it belongs to", async () => {
    const otherClub = await prisma.club.create({ data: { name: "Other Club", slug: "other-club" } });
    const guard = await seedStaff({ clubId: otherClub.id, email: "guard@example.com", pin: "432158" });
    createdStaffIds.push(guard.id);

    const atWrongClub = await postLogin("432158", "10.1.0.9");
    expect(atWrongClub.status).toBe(401);

    const atOwnClub = await postLogin("432158", "10.1.0.9", "other-club");
    expect(atOwnClub.status).toBe(200);
    expect(atOwnClub.body.data.club).toEqual({
      id: otherClub.id,
      name: "Other Club",
      slug: "other-club",
      isInternal: false,
      seasonYear: null
    });
  });

  it("answers the same for an unknown club as for a wrong PIN", async () => {
    const wrongPin = await postLogin("000058", "10.1.0.10");
    const unknownClub = await postLogin("123458", "10.1.0.10", "no-such-club");

    expect(wrongPin.status).toBe(401);
    expect({ status: unknownClub.status, text: unknownClub.text }).toEqual({ status: 401, text: wrongPin.text });
  });

  it("refuses a PIN sent without a club", async () => {
    const response = await request(await getTestApp()).post("/api/v1/auth/login").send({ pin: "123458" });

    expect(response.status).toBe(400);
  });

  it("refuses the staff of a closed club", async () => {
    await prisma.club.update({ where: { id: clubId }, data: { isActive: false } });

    expect((await postLogin("123458", "10.1.0.11")).status).toBe(401);
  });

  it("treats the Venderly team's own club like a closed one", async () => {
    await prisma.club.update({ where: { id: clubId }, data: { isInternal: true } });

    expect((await postLogin("123458", "10.1.0.13")).status).toBe(401);
    const lookup = await request(await getTestApp()).get("/api/v1/auth/clubs/test-club");
    expect(lookup.status).toBe(404);
    expect(lookup.body.error.code).toBe("CLUB_NOT_FOUND");
  });

  it("no longer accepts a 4-digit PIN, even one saved before the change", async () => {
    const guard = await seedStaff({ clubId, email: "old-pin@example.com", pin: "1234" });
    createdStaffIds.push(guard.id);

    expect((await postLogin("1234", "10.1.0.12")).status).toBe(400);
  });

  it("gives the sign-in page the club's name and nothing else", async () => {
    const app = await getTestApp();
    const known = await request(app).get("/api/v1/auth/clubs/test-club");

    expect(known.status).toBe(200);
    expect(known.body).toEqual({ status: "ok", data: { club: { name: "Test Club", slug: "test-club" } } });
    expect((await request(app).get("/api/v1/auth/clubs/no-such-club")).status).toBe(404);

    await prisma.club.update({ where: { id: clubId }, data: { isActive: false } });
    expect((await request(app).get("/api/v1/auth/clubs/test-club")).status).toBe(404);
  });

  it("never gives platformAdmin to a PIN login, even for flagged staff", async () => {
    await prisma.staff.update({ where: { email: "admin@example.com" }, data: { isPlatformAdmin: true } });

    const response = await postLogin("123458", "10.1.0.8");

    expect(response.status).toBe(200);
    expect(response.body.data.staff).not.toHaveProperty("platformAdmin");
    const claims = jwt.decode(response.body.data.token);
    expect(claims).toMatchObject({ amr: "pin" });
    expect(claims).not.toHaveProperty("platformAdmin");

    const app = await getTestApp();
    const platformResponse = await request(app)
      .get("/api/v1/platform/clubs")
      .set("Authorization", `Bearer ${response.body.data.token}`);
    expect(platformResponse.status).toBe(403);
  });

  it("rejects a wrong PIN with 401 INVALID_PIN", async () => {
    const response = await postLogin("000058", "10.1.0.2");

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("INVALID_PIN");
  });

  it("rate limits the 6th attempt from the same IP, even with the correct PIN", async () => {
    const ip = "10.1.0.3";

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failed = await postLogin("000058", ip);
      expect(failed.status).toBe(401);
    }

    const sixth = await postLogin("123458", ip);
    expect(sixth.status).toBe(429);
    expect(sixth.body.error.code).toBe("TOO_MANY_ATTEMPTS");

    // A different IP is unaffected
    const otherIp = await postLogin("123458", "10.1.0.4");
    expect(otherIp.status).toBe(200);
  });

  it("a successful sign-in never clears earlier failures from the same address", async () => {
    const ip = "10.1.0.5";

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await postLogin("000058", ip);
    }

    const success = await postLogin("123458", ip);
    expect(success.status).toBe(200);

    expect((await postLogin("000058", ip)).status).toBe(401);
    expect((await postLogin("000058", ip)).status).toBe(429);
  });

  it("does not count successful sign-ins, so a busy front desk is never blocked", async () => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      expect((await postLogin("202658", "10.1.0.13")).status).toBe(200);
    }
  });

  it("allows exactly 5 wrong PINs when guesses arrive together", async () => {
    const responses = await Promise.all(Array.from({ length: 12 }, () => postLogin("000058", "10.1.0.14")));

    expect(responses.filter(({ status }) => status === 401)).toHaveLength(5);
    expect(responses.filter(({ status }) => status === 429)).toHaveLength(7);
  });

  it("limits wrong PINs per club when they come from many addresses", async () => {
    await prisma.club.create({ data: { name: "Other Club", slug: "other-club" } });
    for (let attempt = 0; attempt < 20; attempt += 1) {
      expect((await postLogin("000058", `10.1.1.${attempt}`)).status).toBe(401);
    }

    expect((await postLogin("000058", "10.1.1.100")).status).toBe(429);
    expect((await postLogin("000058", "10.1.1.100", "other-club")).status).toBe(401);
  });

  it("keeps counting after a restart and across servers", async () => {
    const ip = "10.1.0.15";
    for (let attempt = 0; attempt < 5; attempt += 1) await postLogin("000058", ip);

    vi.resetModules();
    const { createApp } = await import("../../src/app");
    const onAnotherServer = await request(createApp())
      .post("/api/v1/auth/login")
      .set("X-Forwarded-For", ip)
      .send({ clubSlug: "test-club", pin: "123458" });

    expect(onAnotherServer.status).toBe(429);
  });

  it("rejects an inactive staff member's PIN", async () => {
    const formerStaff = await seedStaff({
      clubId,
      name: "Former Staff",
      email: "former@example.com",
      pin: "999958",
      role: "STAFF",
      isActive: false
    });
    createdStaffIds.push(formerStaff.id);

    const response = await postLogin("999958", "10.1.0.6");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("INVALID_PIN");
  });

  it("rejects a malformed PIN with a validation error", async () => {
    const response = await postLogin("abc", "10.1.0.7");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });
});
