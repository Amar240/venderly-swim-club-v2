import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/lib/prisma";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedStaff } from "../helpers/seed";

const newGuard = { name: "New Guard", email: "guard@example.com", pin: "567858", role: "STAFF" };

describe("Club admin routes in pilot mode (integration)", () => {
  const pilot = createApp("pilot");
  const full = createApp("full");
  let clubId: string;
  let adminToken: string;
  let deskToken: string;
  let deskId: string;
  let otherClubId: string;
  let otherStaffId: string;

  const call = (method: "get" | "post" | "patch" | "delete", path: string, token: string, app = pilot) =>
    request(app)[method](`/api/v1/admin${path}`).set("Authorization", `Bearer ${token}`);

  const seedEvent = (eventClubId: string | null, status: "FAILED" | "RECEIVED" = "FAILED") =>
    prisma.webhookEvent.create({
      data: { clubId: eventClubId, endpoint: "signup", status, rawPayload: { first_name: "Test", last_name: "Member" } }
    });

  const getDemoToken = async (): Promise<string> => {
    const club = await prisma.club.create({ data: { name: "Demo", slug: "demo" } });
    const prospect = await prisma.prospect.create({
      data: {
        clubName: "Demo",
        contactName: "Owner",
        email: "owner@example.com",
        clubId: club.id,
        expiresAt: new Date(Date.now() + 60_000)
      }
    });
    const session = await request(pilot)
      .post(`/api/v1/demo/${club.id}/admin-session`)
      .send({ prospectId: prospect.id })
      .expect(201);
    return session.body.token;
  };

  beforeEach(async () => {
    await resetDb();
    clubId = (await seedClub()).id;
    adminToken = loginToken(await seedStaff({ clubId, email: "admin@example.com", pin: "123458", role: "ADMIN" }));
    const desk = await seedStaff({ clubId, email: "desk@example.com", pin: "202658" });
    deskId = desk.id;
    deskToken = loginToken(desk);
    otherClubId = (await prisma.club.create({ data: { name: "Other Club", slug: "other-club" } })).id;
    otherStaffId = (await seedStaff({ clubId: otherClubId, email: "other@example.com", pin: "303658" })).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("lets a real admin create, list, change and deactivate staff", async () => {
    const created = await call("post", "/staff", adminToken).send(newGuard);
    expect(created.status).toBe(201);
    const { id } = created.body.staff;

    const listed = await call("get", "/staff", adminToken);
    expect(listed.status).toBe(200);
    expect(listed.body.staff.map((member: { email: string }) => member.email).sort()).toEqual([
      "admin@example.com",
      "desk@example.com",
      "guard@example.com"
    ]);

    const changed = await call("patch", `/staff/${id}`, adminToken).send({ name: "Head Guard" });
    expect(changed.body.staff.name).toBe("Head Guard");
    expect((await call("delete", `/staff/${id}`, adminToken)).status).toBe(204);
    expect(await prisma.staff.findUniqueOrThrow({ where: { id } })).toMatchObject({ clubId, isActive: false });
  });

  it("never lists or changes another club's staff", async () => {
    const listed = await call("get", "/staff", adminToken).query({ clubId: otherClubId });
    expect(JSON.stringify(listed.body)).not.toContain("other@example.com");

    expect((await call("patch", `/staff/${otherStaffId}`, adminToken).send({ name: "Taken" })).status).toBe(404);
    expect((await call("delete", `/staff/${otherStaffId}`, adminToken)).status).toBe(404);
    expect(await prisma.staff.findUniqueOrThrow({ where: { id: otherStaffId } })).toMatchObject({
      name: "Test Staff",
      isActive: true
    });
  });

  it.each([
    ["pool staff", "ADMIN_REQUIRED", async () => deskToken],
    ["demo sessions", "DEMO_FEATURE_UNAVAILABLE", getDemoToken]
  ])("refuses %s on every staff and webhook route", async (_who, code, getToken) => {
    const token = await getToken();
    const event = await seedEvent(clubId);

    for (const response of [
      await call("get", "/staff", token),
      await call("post", "/staff", token).send(newGuard),
      await call("patch", `/staff/${deskId}`, token).send({ name: "Changed" }),
      await call("delete", `/staff/${deskId}`, token),
      await call("get", "/webhooks", token),
      await call("get", `/webhooks/${event.id}`, token)
    ]) {
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe(code);
    }
    expect(await prisma.staff.count({ where: { email: newGuard.email } })).toBe(0);
    expect(await prisma.staff.findUniqueOrThrow({ where: { id: deskId } })).toMatchObject({ isActive: true });
  });

  it("lists and opens the club's own webhook events", async () => {
    const event = await seedEvent(clubId);

    const listed = await call("get", "/webhooks", adminToken);
    expect(listed.status).toBe(200);
    expect(listed.body).toMatchObject({ canReplay: false, events: [{ id: event.id, memberName: "Test Member" }] });
    const opened = await call("get", `/webhooks/${event.id}`, adminToken);
    expect(opened.body.event.rawPayload).toEqual({ first_name: "Test", last_name: "Member" });
  });

  it("hides events of another club and events that match no club", async () => {
    for (const hidden of [await seedEvent(otherClubId), await seedEvent(null)]) {
      expect((await call("get", `/webhooks/${hidden.id}`, adminToken)).status).toBe(404);
    }
    expect((await call("get", "/webhooks", adminToken)).body.events).toEqual([]);
  });

  it("offers replay in full mode only", async () => {
    // Not failed, so full mode answers 409 instead of running it again.
    const event = await seedEvent(clubId, "RECEIVED");

    expect((await call("post", `/webhooks/${event.id}/replay`, adminToken)).status).toBe(404);
    expect((await call("post", `/webhooks/${event.id}/replay`, adminToken, full)).status).toBe(409);
    expect((await call("get", "/webhooks", adminToken, full)).body.canReplay).toBe(true);
  });

  it("still shows events that match no club in full mode, which hosts one club", async () => {
    const unmatched = await seedEvent(null);

    expect((await call("get", "/webhooks", adminToken, full)).body.events).toMatchObject([{ id: unmatched.id }]);
  });
});
