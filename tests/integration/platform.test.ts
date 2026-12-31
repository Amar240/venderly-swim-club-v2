import bcrypt from "bcrypt";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sendMailMock } = vi.hoisted(() => ({ sendMailMock: vi.fn() }));

vi.mock("../../src/lib/mailer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/mailer")>()),
  sendMail: sendMailMock
}));

import { prisma } from "../../src/lib/prisma";
import { hashWebhookSecret } from "../../src/lib/webhookSecret";
import { signStaffToken } from "../../src/lib/staffTokens";
import { getTestApp } from "../helpers/app";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedMembership, seedStaff } from "../helpers/seed";

const newClub = {
  name: "Graylyn Crest",
  slug: "graylyn-crest",
  adminName: "Pat Lee",
  adminEmail: "pat@example.com",
  ghlLocationId: "graylyn-location",
  maxCapacity: 250
};

describe("Platform clubs API (integration)", () => {
  let homeClubId: string;
  let platformAdminId: string;
  let platformToken: string;
  let clubAdminToken: string;

  const call = async (method: "get" | "post" | "patch", path: string, body?: object, token = platformToken) =>
    request(await getTestApp())
      [method](`/api/v1/platform${path}`)
      .set("Authorization", `Bearer ${token}`)
      .send(body);

  const countCreated = async () => ({
    clubs: await prisma.club.count(),
    staff: await prisma.staff.count(),
    auditRows: await prisma.platformAuditLog.count()
  });

  beforeEach(async () => {
    vi.stubEnv("DASHBOARD_URL", "https://sandbox.example.com");
    sendMailMock.mockReset();
    await resetDb();
    homeClubId = (await seedClub()).id;
    const platformAdmin = await seedStaff({ clubId: homeClubId, name: "Sam Host", email: "sam@example.com", role: "ADMIN" });
    await prisma.staff.update({ where: { id: platformAdmin.id }, data: { isPlatformAdmin: true, accountPasswordHash: "set" } });
    platformAdminId = platformAdmin.id;
    platformToken = signStaffToken(platformAdmin, { platformAdmin: true, amr: "password+email_code" }).token;
    clubAdminToken = loginToken(await seedStaff({ clubId: homeClubId, email: "club@example.com", pin: "202658", role: "ADMIN" }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it.each([
    ["get", "/clubs"],
    ["post", "/clubs"],
    ["patch", "/clubs/any"],
    ["get", "/clubs/any/admins"],
    ["post", "/clubs/any/admins"],
    ["post", "/clubs/any/admins/any/resend-invite"],
    ["post", "/clubs/any/admins/any/remove"],
    ["post", "/clubs/any/webhook-secret"],
    ["get", "/clubs/any/registration-events"],
    ["get", "/clubs/any/registration-events/any"],
    ["post", "/clubs/any/registration-events/any/process"]
  ] as const)("rejects a club admin on %s %s", async (method, path) => {
    const response = await call(method, path, method === "post" ? newClub : undefined, clubAdminToken);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("PLATFORM_ADMIN_REQUIRED");
  });

  it("lists real clubs newest first with counts, and leaves out demo clubs", async () => {
    await seedMembership({ clubId: homeClubId, persons: [{ firstName: "Test", lastName: "Member" }] });
    const newest = await prisma.club.create({
      data: { name: "Newest", slug: "newest", createdAt: new Date(Date.now() + 60_000) }
    });
    const demo = await prisma.club.create({ data: { name: "Demo", slug: "demo" } });
    await prisma.prospect.create({
      data: {
        clubName: "Demo",
        contactName: "Owner",
        email: "owner@example.com",
        clubId: demo.id,
        expiresAt: new Date(Date.now() + 60_000)
      }
    });
    // A prospect without a club must not empty the list.
    await prisma.prospect.create({
      data: { clubName: "None", contactName: "Owner", email: "none@example.com", expiresAt: new Date() }
    });

    const response = await call("get", "/clubs");

    expect(response.status).toBe(200);
    expect(response.body.data.clubs).toEqual([
      expect.objectContaining({ id: newest.id, staffCount: 0, membershipCount: 0 }),
      {
        id: homeClubId,
        name: "Test Club",
        slug: "test-club",
        ghlLocationId: expect.any(String),
        webhookSecretSetAt: null,
        ghlToken: { isSet: false, tokenLast4: null, setAt: null, lastCheckedAt: null, lastCheckResult: null },
        isActive: true,
        createdAt: expect.any(String),
        staffCount: 2,
        membershipCount: 1
      }
    ]);
  });

  it("hides the Venderly team's own club from the list and from every route about one club", async () => {
    const internal = await prisma.club.create({ data: { name: "Venderly", slug: "venderly", isInternal: true } });
    const colleague = await seedStaff({ clubId: internal.id, email: "colleague@example.com", role: "ADMIN" });
    const event = await prisma.webhookEvent.create({
      data: { clubId: internal.id, endpoint: "registration", rawPayload: {} }
    });
    const before = await countCreated();

    const list = await call("get", "/clubs");
    expect(list.body.data.clubs.map((club: { id: string }) => club.id)).toEqual([homeClubId]);

    const responses = [
      await call("patch", `/clubs/${internal.id}`, { ghlLocationId: "new-location" }),
      await call("get", `/clubs/${internal.id}/admins`),
      await call("post", `/clubs/${internal.id}/admins`, { adminName: "Pat Lee", adminEmail: "pat@example.com" }),
      await call("post", `/clubs/${internal.id}/admins/${colleague.id}/resend-invite`),
      await call("post", `/clubs/${internal.id}/admins/${colleague.id}/remove`),
      await call("post", `/clubs/${internal.id}/webhook-secret`),
      await call("get", `/clubs/${internal.id}/registration-events`),
      await call("get", `/clubs/${internal.id}/registration-events/${event.id}`),
      await call("post", `/clubs/${internal.id}/registration-events/${event.id}/process`)
    ];
    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("CLUB_NOT_FOUND");
    }
    expect(await countCreated()).toEqual(before);
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("creates the club, its admin and an audit row, and emails the invite", async () => {
    const response = await call("post", "/clubs", newClub);

    expect(response.status).toBe(201);
    const { club, admin, inviteSent } = response.body.data;
    expect(club).toMatchObject({ name: "Graylyn Crest", slug: "graylyn-crest", maxCapacity: 250, isActive: true });
    expect(admin).toEqual({ id: expect.any(String), name: "Pat Lee", email: "pat@example.com" });
    expect(inviteSent).toBe(true);

    const savedAdmin = await prisma.staff.findUniqueOrThrow({ where: { id: admin.id } });
    expect(savedAdmin).toMatchObject({ clubId: club.id, role: "ADMIN", isActive: true, isPlatformAdmin: false });
    expect(JSON.stringify(response.body)).not.toContain(savedAdmin.passwordHash);

    expect(await prisma.platformAuditLog.findMany()).toEqual([
      expect.objectContaining({
        actorStaffId: platformAdminId,
        action: "club.create",
        targetType: "club",
        targetId: club.id,
        metadata: { slug: "graylyn-crest", adminEmail: "pat@example.com" }
      })
    ]);
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    expect(sendMailMock.mock.calls[0]?.[0]).toMatchObject({ to: "pat@example.com" });
  });

  it("keeps the club when the invite email fails", async () => {
    sendMailMock.mockRejectedValue(new Error("SES is down"));

    const response = await call("post", "/clubs", newClub);

    expect(response.status).toBe(201);
    expect(response.body.data.inviteSent).toBe(false);
    expect(await prisma.club.count({ where: { slug: newClub.slug } })).toBe(1);
  });

  it.each([
    ["CLUB_SLUG_TAKEN", { slug: "test-club" }],
    ["STAFF_EMAIL_TAKEN", { adminEmail: "Club@Example.com" }],
    ["GHL_LOCATION_TAKEN", { ghlLocationId: "test-location-1" }]
  ])("returns 409 %s and creates nothing", async (code, conflict) => {
    const before = await countCreated();

    const response = await call("post", "/clubs", { ...newClub, ...conflict });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe(code);
    expect(await countCreated()).toEqual(before);
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("gives the new admin no usable PIN", async () => {
    const created = await call("post", "/clubs", newClub);
    const { passwordHash } = await prisma.staff.findUniqueOrThrow({ where: { id: created.body.data.admin.id } });
    // All one million PINs would take minutes to hash, so check a sample directly and through login.
    const pins = ["000058", "111158", "123458", "432158", "567858", "999958"];

    expect(await Promise.all(pins.map((pin) => bcrypt.compare(pin, passwordHash)))).not.toContain(true);

    const app = await getTestApp();
    await prisma.staff.updateMany({ where: { clubId: homeClubId }, data: { isActive: false } });
    for (const [index, pin] of pins.entries()) {
      const login = await request(app)
        .post("/api/v1/auth/login")
        .set("X-Forwarded-For", `10.4.0.${index + 1}`)
        .send({ clubSlug: newClub.slug, pin });
      expect(login.status).toBe(401);
    }
  });

  it("lists only that club's admins, oldest first, with no secret fields", async () => {
    const created = await call("post", "/clubs", newClub);
    const { club, admin } = created.body.data;
    await seedStaff({ clubId: club.id, email: "guard@example.com", pin: "313158", role: "STAFF" });
    const former = await seedStaff({ clubId: club.id, name: "Former Admin", email: "former@example.com", pin: "414158", role: "ADMIN" });
    await prisma.staff.update({
      where: { id: former.id },
      data: { isActive: false, createdAt: new Date(Date.now() + 60_000) }
    });

    const response = await call("get", `/clubs/${club.id}/admins`);

    expect(response.status).toBe(200);
    // toEqual fails on any extra field, so a leaked hash or flag would break this test.
    expect(response.body.data.admins).toEqual([
      { id: admin.id, name: "Pat Lee", email: "pat@example.com", isActive: true, createdAt: expect.any(String) },
      { id: former.id, name: "Former Admin", email: "former@example.com", isActive: false, createdAt: expect.any(String) }
    ]);
  });

  it("answers 404 when listing the admins of an unknown club", async () => {
    const response = await call("get", "/clubs/unknown/admins");

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("CLUB_NOT_FOUND");
  });

  it("invites a second admin to an existing club and audits it", async () => {
    const response = await call("post", `/clubs/${homeClubId}/admins`, {
      adminName: "Second Admin",
      adminEmail: "second@example.com"
    });

    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({ admin: { email: "second@example.com" }, inviteSent: true });
    expect(await prisma.staff.findUniqueOrThrow({ where: { email: "second@example.com" } })).toMatchObject({
      clubId: homeClubId,
      role: "ADMIN",
      isPlatformAdmin: false
    });
    expect(await prisma.platformAuditLog.count({ where: { action: "club.admin_invite", targetId: homeClubId } })).toBe(1);
  });

  it("rejects an invite to an unknown club or for a taken email", async () => {
    const unknownClub = await call("post", "/clubs/unknown/admins", { adminName: "Pat Lee", adminEmail: "pat@example.com" });
    expect(unknownClub.status).toBe(404);

    const takenEmail = await call("post", `/clubs/${homeClubId}/admins`, {
      adminName: "Pat Lee",
      adminEmail: "club@example.com"
    });
    expect(takenEmail.status).toBe(409);
    expect(takenEmail.body.error.code).toBe("STAFF_EMAIL_TAKEN");
    expect(await prisma.platformAuditLog.count()).toBe(0);
  });

  it("resends at most 3 times an hour per admin, even when requests arrive together", async () => {
    const created = await call("post", "/clubs", newClub);
    const { club, admin } = created.body.data;
    const resend = () => call("post", `/clubs/${club.id}/admins/${admin.id}/resend-invite`);
    sendMailMock.mockClear();

    const responses = await Promise.all([resend(), resend(), resend(), resend(), resend()]);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 200, 200, 429, 429]);
    expect(sendMailMock).toHaveBeenCalledTimes(3);
    expect(await prisma.platformAuditLog.count({ where: { action: "club.admin_invite_resend" } })).toBe(3);

    // The limit is per admin, and it clears once the hour has passed.
    const other = await call("post", `/clubs/${club.id}/admins`, { adminName: "Other", adminEmail: "other@example.com" });
    expect((await call("post", `/clubs/${club.id}/admins/${other.body.data.admin.id}/resend-invite`)).status).toBe(200);
    await prisma.platformAuditLog.updateMany({ data: { createdAt: new Date(Date.now() - 61 * 60 * 1000) } });
    expect((await resend()).status).toBe(200);
  });

  it("does not count a resend that could not be sent, but still records it", async () => {
    const created = await call("post", "/clubs", newClub);
    const { club, admin } = created.body.data;
    const resend = () => call("post", `/clubs/${club.id}/admins/${admin.id}/resend-invite`);

    sendMailMock.mockRejectedValue(new Error("SES is down"));
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await resend()).body.data.inviteSent).toBe(false);
    }
    expect(await prisma.platformAuditLog.count({ where: { action: "club.admin_invite_resend_failed" } })).toBe(3);

    sendMailMock.mockResolvedValue(undefined);
    for (let attempt = 0; attempt < 3; attempt += 1) expect((await resend()).status).toBe(200);
    expect((await resend()).status).toBe(429);
  });

  it("makes a webhook secret, shows it once, saves only its hash and records who did it", async () => {
    const response = await call("post", `/clubs/${homeClubId}/webhook-secret`);

    expect(response.status).toBe(201);
    expect(response.headers["cache-control"]).toBe("no-store");
    const { secret, webhookSecretSetAt } = response.body.data;
    const saved = await prisma.club.findUniqueOrThrow({ where: { id: homeClubId } });
    expect(saved.webhookSecretHash).toBe(hashWebhookSecret(secret));
    expect(saved.webhookSecretSetAt?.toISOString()).toBe(webhookSecretSetAt);

    const auditRows = await prisma.platformAuditLog.findMany();
    expect(auditRows).toEqual([
      expect.objectContaining({
        actorStaffId: platformAdminId,
        action: "club.webhook_secret.set",
        targetType: "club",
        targetId: homeClubId
      })
    ]);
    const list = await call("get", "/clubs");
    expect(list.body.data.clubs[0].webhookSecretSetAt).toBe(webhookSecretSetAt);
    for (const text of [JSON.stringify(auditRows), list.text]) {
      expect(text).not.toContain(secret);
      expect(text).not.toContain(saved.webhookSecretHash);
    }
  });

  it("replaces the first webhook secret when asked again", async () => {
    const { ghlLocationId } = await prisma.club.findUniqueOrThrow({ where: { id: homeClubId } });
    const makeSecret = async (): Promise<string> =>
      (await call("post", `/clubs/${homeClubId}/webhook-secret`)).body.data.secret;
    const register = async (secret: string) =>
      request(await getTestApp())
        .post("/webhooks/ghl/registration")
        .set("X-Webhook-Secret", secret)
        .send({ location: { id: ghlLocationId } });

    const first = await makeSecret();
    expect((await register(first)).status).toBe(202);
    const second = await makeSecret();

    expect((await register(first)).status).toBe(401);
    expect((await register(second)).status).toBe(202);
    expect(await prisma.platformAuditLog.count({ where: { action: "club.webhook_secret.set" } })).toBe(2);
  });

  it("answers 404 for the webhook secret of an unknown club, and records nothing", async () => {
    const response = await call("post", "/clubs/nope/webhook-secret");

    expect(response.status).toBe(404);
    expect(await prisma.platformAuditLog.count()).toBe(0);
  });

  describe("GoHighLevel location ID", () => {
    const savedId = async () =>
      (await prisma.club.findUniqueOrThrow({ where: { id: homeClubId } })).ghlLocationId;

    it("saves a new ID without its spaces, clears it with null, and records both changes", async () => {
      const changed = await call("patch", `/clubs/${homeClubId}`, { ghlLocationId: "  new-location " });
      expect(changed.status).toBe(200);
      expect(changed.body).toEqual({
        status: "ok",
        data: { club: { id: homeClubId, ghlLocationId: "new-location" } }
      });
      expect(await savedId()).toBe("new-location");

      const cleared = await call("patch", `/clubs/${homeClubId}`, { ghlLocationId: null });
      expect(cleared.body.data.club.ghlLocationId).toBeNull();
      expect(await savedId()).toBeNull();

      const row = { actorStaffId: platformAdminId, action: "club.ghl_location.set", targetId: homeClubId };
      expect(await prisma.platformAuditLog.findMany({ orderBy: { createdAt: "asc" } })).toEqual([
        expect.objectContaining({
          ...row,
          metadata: { slug: "test-club", before: "test-location-1", after: "new-location" }
        }),
        expect.objectContaining({ ...row, metadata: { slug: "test-club", before: "new-location", after: null } })
      ]);
    });

    it("lets several clubs have no ID", async () => {
      await prisma.club.create({ data: { name: "Other", slug: "other" } });

      expect((await call("patch", `/clubs/${homeClubId}`, { ghlLocationId: null })).status).toBe(200);
    });

    it("refuses an ID another club uses, in readable words, and records nothing", async () => {
      await prisma.club.create({ data: { name: "Other", slug: "other", ghlLocationId: "taken" } });

      const response = await call("patch", `/clubs/${homeClubId}`, { ghlLocationId: "taken" });

      expect(response.status).toBe(409);
      expect(response.body.error).toMatchObject({
        code: "GHL_LOCATION_TAKEN",
        message: "Another club already uses this GHL location ID. Check the ID and try again."
      });
      expect(await savedId()).toBe("test-location-1");
      expect(await prisma.platformAuditLog.count()).toBe(0);
    });

    it.each([{}, { ghlLocationId: "  " }, { ghlLocationId: 5 }])("refuses %j and keeps the saved ID", async (body) => {
      expect((await call("patch", `/clubs/${homeClubId}`, body)).status).toBe(400);
      expect(await savedId()).toBe("test-location-1");
    });

    it("answers 404 for an unknown club", async () => {
      const response = await call("patch", "/clubs/nope", { ghlLocationId: "new-location" });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("CLUB_NOT_FOUND");
    });
  });

  describe("registration events", () => {
    const rawPayload = { first_name: "Test", "Adult Count": "2" };
    const seedEvent = (clubId: string | null, endpoint = "registration", receivedAt = new Date()) =>
      prisma.webhookEvent.create({ data: { clubId, endpoint, rawPayload, receivedAt } });

    it("lists only that club's 20 newest registrations, without what the family sent", async () => {
      const otherClub = await prisma.club.create({ data: { name: "Other", slug: "other" } });
      const start = Date.now();
      const events = [];
      for (let minute = 0; minute < 21; minute += 1) {
        events.push(await seedEvent(homeClubId, "registration", new Date(start + minute * 60_000)));
      }
      await seedEvent(homeClubId, "signup");
      await seedEvent(otherClub.id);
      await seedEvent(null);

      const response = await call("get", `/clubs/${homeClubId}/registration-events`);

      expect(response.status).toBe(200);
      const newestFirst = events.reverse().slice(0, 20);
      expect(response.body.data.events).toEqual(
        newestFirst.map(({ id, receivedAt }) => ({
          id,
          receivedAt: receivedAt.toISOString(),
          status: "RECEIVED",
          errorMessage: null
        }))
      );
      expect(await prisma.platformAuditLog.count()).toBe(0);
    });

    it("shows one registration in full, keeps it out of caches and records who looked", async () => {
      const event = await seedEvent(homeClubId);

      const response = await call("get", `/clubs/${homeClubId}/registration-events/${event.id}`);

      expect(response.status).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.body.data.event).toEqual({
        id: event.id,
        receivedAt: event.receivedAt.toISOString(),
        status: "RECEIVED",
        errorMessage: null,
        rawPayload
      });
      expect(await prisma.platformAuditLog.findMany()).toEqual([
        expect.objectContaining({
          actorStaffId: platformAdminId,
          action: "club.registration_event.viewed",
          targetType: "club",
          targetId: homeClubId,
          metadata: { eventId: event.id }
        })
      ]);
    });

    it("refuses another club's event, an event with no club and other kinds of event, and records nothing", async () => {
      const otherClub = await prisma.club.create({ data: { name: "Other", slug: "other" } });
      const refused = [await seedEvent(otherClub.id), await seedEvent(null), await seedEvent(homeClubId, "signup")];

      for (const event of refused) {
        const response = await call("get", `/clubs/${homeClubId}/registration-events/${event.id}`);
        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe("REGISTRATION_EVENT_NOT_FOUND");
      }
      expect(await prisma.platformAuditLog.count()).toBe(0);
    });

    it("answers 404 for an unknown club", async () => {
      const event = await seedEvent(homeClubId);

      for (const path of ["", `/${event.id}`]) {
        const response = await call("get", `/clubs/nope/registration-events${path}`);
        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe("CLUB_NOT_FOUND");
      }
    });
  });

  it("ends the session of a platform admin whose home club has been closed", async () => {
    expect((await call("get", "/clubs")).status).toBe(200);
    await prisma.club.update({ where: { id: homeClubId }, data: { isActive: false } });

    expect((await call("get", "/clubs")).status).toBe(401);
  });

  it("does not resend to an admin of a different club or an inactive admin", async () => {
    const created = await call("post", "/clubs", newClub);
    const { club, admin } = created.body.data;
    sendMailMock.mockClear();

    expect((await call("post", `/clubs/${homeClubId}/admins/${admin.id}/resend-invite`)).status).toBe(404);
    await prisma.staff.update({ where: { id: admin.id }, data: { isActive: false } });
    expect((await call("post", `/clubs/${club.id}/admins/${admin.id}/resend-invite`)).status).toBe(404);
    expect(sendMailMock).not.toHaveBeenCalled();
  });
});
