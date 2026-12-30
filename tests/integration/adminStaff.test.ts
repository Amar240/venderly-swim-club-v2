import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import bcrypt from "bcrypt";
import request from "supertest";
import { prisma } from "../../src/lib/prisma";
import { getTestApp } from "../helpers/app";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedStaff } from "../helpers/seed";

describe("Admin staff CRUD (integration)", () => {
  let clubId: string;
  let adminId: string;
  let adminToken: string;
  let staffToken: string;
  let createdStaffIds: string[] = [];

  const api = async () => getTestApp();

  beforeEach(async () => {
    await resetDb();
    createdStaffIds = [];
    const club = await seedClub();
    clubId = club.id;
    const admin = await seedStaff({ clubId, name: "Admin", email: "admin@example.com", pin: "123458", role: "ADMIN" });
    const staff = await seedStaff({ clubId, name: "Front Desk", email: "desk@example.com", pin: "202658", role: "STAFF" });
    createdStaffIds.push(admin.id, staff.id);
    adminId = admin.id;
    adminToken = loginToken(admin);
    staffToken = loginToken(staff);
  });

  afterEach(async () => {
    if (createdStaffIds.length > 0) {
      await prisma.staff.deleteMany({ where: { id: { in: createdStaffIds } } });
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("lists club staff for admins and rejects STAFF tokens", async () => {
    const app = await api();
    const response = await request(app).get("/api/v1/admin/staff").set("Authorization", `Bearer ${adminToken}`);

    expect(response.status).toBe(200);
    expect(response.body.staff).toHaveLength(2);
    expect(response.body.staff.map((member: { email: string }) => member.email).sort()).toEqual([
      "admin@example.com",
      "desk@example.com"
    ]);

    const forbidden = await request(app).get("/api/v1/admin/staff").set("Authorization", `Bearer ${staffToken}`);
    expect(forbidden.status).toBe(403);
  });

  it("creates staff with a bcrypt-hashed PIN", async () => {
    const app = await api();
    const response = await request(app)
      .post("/api/v1/admin/staff")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Lifeguard", email: "guard@example.com", pin: "567858", role: "STAFF" });

    expect(response.status).toBe(201);
    expect(response.body.staff).toMatchObject({ name: "Lifeguard", role: "STAFF", isActive: true });

    const created = await prisma.staff.findUniqueOrThrow({ where: { email: "guard@example.com" } });
    createdStaffIds.push(created.id);
    expect(created.passwordHash).not.toBe("567858"); // never plaintext
    expect(await bcrypt.compare("567858", created.passwordHash)).toBe(true);
  });

  it("rejects a duplicate PIN with 409 PIN_TAKEN", async () => {
    const app = await api();
    const response = await request(app)
      .post("/api/v1/admin/staff")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Copycat", email: "copy@example.com", pin: "202658", role: "STAFF" });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("PIN_TAKEN");
    expect(await prisma.staff.count()).toBe(2);
  });

  it("allows a PIN another club uses, so PIN_TAKEN reveals nothing about other clubs", async () => {
    const otherClub = await prisma.club.create({ data: { name: "Other Club", slug: "other-club" } });
    const theirs = await seedStaff({ clubId: otherClub.id, email: "theirs@example.com", pin: "739158" });
    createdStaffIds.push(theirs.id);

    const app = await api();
    const create = await request(app)
      .post("/api/v1/admin/staff")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Guard", email: "guard@example.com", pin: "739158", role: "STAFF" });
    expect(create.status).toBe(201);
    createdStaffIds.push(create.body.staff.id);

    const change = await request(app)
      .patch(`/api/v1/admin/staff/${adminId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ pin: "739158" });
    expect(change.body.error.code).toBe("PIN_TAKEN"); // Taken by our own guard, not by the other club.
  });

  it.each([
    ["2026", "exactly 6 digits"],
    ["555555", "same digit"],
    ["123456", "in order"],
    ["654321", "in order"]
  ])("refuses to create or change a staff PIN to %s", async (pin, reason) => {
    const app = await api();
    const create = await request(app)
      .post("/api/v1/admin/staff")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Guard", email: "guard@example.com", pin, role: "STAFF" });
    const change = await request(app)
      .patch(`/api/v1/admin/staff/${adminId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ pin });

    for (const response of [create, change]) {
      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain(reason);
    }
  });

  it("rotates a staff PIN", async () => {
    const desk = await prisma.staff.findUniqueOrThrow({ where: { email: "desk@example.com" } });

    const app = await api();
    const response = await request(app)
      .patch(`/api/v1/admin/staff/${desk.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ pin: "432158" });

    expect(response.status).toBe(200);

    const updated = await prisma.staff.findUniqueOrThrow({ where: { id: desk.id } });
    expect(await bcrypt.compare("432158", updated.passwordHash)).toBe(true);
    expect(await bcrypt.compare("202658", updated.passwordHash)).toBe(false);
  });

  it("deactivates staff (soft delete)", async () => {
    const desk = await prisma.staff.findUniqueOrThrow({ where: { email: "desk@example.com" } });

    const app = await api();
    const response = await request(app)
      .delete(`/api/v1/admin/staff/${desk.id}`)
      .set("Authorization", `Bearer ${adminToken}`);

    expect(response.status).toBe(204);

    const deactivated = await prisma.staff.findUniqueOrThrow({ where: { id: desk.id } });
    expect(deactivated.isActive).toBe(false);
  });

  it("blocks demoting the last active admin with 409 LAST_ADMIN", async () => {
    const app = await api();
    const response = await request(app)
      .patch(`/api/v1/admin/staff/${adminId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "STAFF" });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("LAST_ADMIN");

    const stillAdmin = await prisma.staff.findUniqueOrThrow({ where: { id: adminId } });
    expect(stillAdmin.role).toBe("ADMIN");
  });

  it("blocks deactivating the last active admin with 409 LAST_ADMIN", async () => {
    const app = await api();
    const response = await request(app)
      .delete(`/api/v1/admin/staff/${adminId}`)
      .set("Authorization", `Bearer ${adminToken}`);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("LAST_ADMIN");

    const stillActive = await prisma.staff.findUniqueOrThrow({ where: { id: adminId } });
    expect(stillActive.isActive).toBe(true);
  });
});
