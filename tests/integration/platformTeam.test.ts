import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sendMailMock } = vi.hoisted(() => ({ sendMailMock: vi.fn() }));

vi.mock("../../src/lib/mailer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/mailer")>()),
  sendMail: sendMailMock
}));

import { createApp } from "../../src/app";
import { hashAccountPassword } from "../../src/lib/loginCodes";
import { prisma } from "../../src/lib/prisma";
import { signStaffToken } from "../../src/lib/staffTokens";
import { removeTeamMember } from "../../src/services/platformTeam";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedStaff } from "../helpers/seed";

const PASSWORD = "a long enough password";
const RYAN = { name: "Ryan Cole", email: "ryan@example.com" };

describe.each(["full", "pilot"])("The Venderly team in %s mode (integration)", (mode) => {
  const app = createApp(mode);
  let internalClubId: string;
  let customerClubId: string;
  let sam: { id: string; token: string };
  let address = 0;

  const call = (method: "get" | "post" | "patch" | "delete", path: string, body?: object, token = sam.token) =>
    request(app)[method](`/api/v1${path}`).set("Authorization", `Bearer ${token}`).send(body);
  const invite = (body: object = RYAN, token = sam.token) => call("post", "/platform/team/invites", body, token);
  const remove = (staffId: string, token = sam.token) => call("post", `/platform/team/${staffId}/remove`, undefined, token);
  const resend = (staffId: string) => call("post", `/platform/team/${staffId}/resend-invite`);
  const readTeam = async () => (await call("get", "/platform/team").expect(200)).body.data.team;
  const readAudit = () => prisma.platformAuditLog.findMany({ where: { action: { startsWith: "platform.admin" } }, orderBy: { createdAt: "asc" } });
  const readRows = async () => ({
    staff: await prisma.staff.findMany({ orderBy: { id: "asc" } }),
    audit: await prisma.platformAuditLog.count()
  });

  const seedVenderlyAdmin = async (name: string, email: string) => {
    const staff = await seedStaff({ clubId: internalClubId, name, email, role: "ADMIN" });
    await prisma.staff.update({
      where: { id: staff.id },
      data: { isPlatformAdmin: true, accountPasswordHash: await hashAccountPassword(PASSWORD) }
    });
    return { id: staff.id, token: signStaffToken(staff, { platformAdmin: true, amr: "password+email_code" }).token };
  };

  // Every request comes from its own address, so the sign-in limits stay out of the way.
  const auth = (path: string, body: object) =>
    request(app).post(`/api/v1/auth${path}`).set("X-Forwarded-For", `10.9.0.${(address += 1)}`).send(body);
  /** Asks for a code by email and enters it. */
  const enterCode = async (email: string) => {
    sendMailMock.mockClear();
    await auth("/email/request", { email }).expect(200);
    const mail = sendMailMock.mock.calls.find(([sent]) => sent.to === email)?.[0];
    return auth("/email/verify", { email, code: mail?.text.match(/\d{6}/)?.[0] ?? "000000" });
  };

  beforeEach(async () => {
    vi.stubEnv("DASHBOARD_URL", "https://sandbox.example.com");
    vi.stubEnv("LOGIN_CODE_SECRET", "test-code-secret");
    sendMailMock.mockReset().mockResolvedValue(undefined);
    await resetDb();
    customerClubId = (await seedClub()).id;
    internalClubId = (await prisma.club.create({ data: { name: "Venderly", slug: "venderly", isInternal: true } })).id;
    sam = await seedVenderlyAdmin("Sam Host", "sam@example.com");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("is closed to club admins, pool staff and people who are not signed in", async () => {
    const clubAdmin = loginToken(await seedStaff({ clubId: customerClubId, role: "ADMIN" }));
    const poolStaff = loginToken(await seedStaff({ clubId: customerClubId }));
    const before = await readRows();
    for (const token of [clubAdmin, poolStaff]) {
      await call("get", "/platform/team", undefined, token).expect(403);
      await invite(RYAN, token).expect(403);
      await call("post", `/platform/team/${sam.id}/resend-invite`, undefined, token).expect(403);
      await remove(sam.id, token).expect(403);
    }
    await request(app).get("/api/v1/platform/team").expect(401);
    expect(await readRows()).toEqual(before);
  });

  it("invites someone, who signs in with a code and a new password", async () => {
    const invited = (await invite({ ...RYAN, email: " Ryan@Example.com " }).expect(201)).body.data;
    expect(invited).toEqual({ member: { id: expect.any(String), ...RYAN }, inviteSent: true });
    expect(sendMailMock.mock.calls[0]?.[0]).toMatchObject({ to: RYAN.email, subject: "You're invited to the Venderly team" });
    expect(await prisma.staff.findUniqueOrThrow({ where: { email: RYAN.email } })).toMatchObject({
      clubId: internalClubId, role: "ADMIN", isPlatformAdmin: true, isActive: true, accountPasswordHash: null, lastSignInAt: null
    });
    expect((await readTeam())[1]).toEqual({
      id: invited.member.id, ...RYAN, status: "invited", addedAt: expect.any(String), addedBy: "Sam Host", lastSignInAt: null
    });

    const { setupToken } = (await enterCode(RYAN.email)).body.data;
    expect((await readTeam())[1].status).toBe("invited");
    const session = (await auth("/password/setup", { setupToken, newPassword: PASSWORD }).expect(200)).body.data;
    await call("get", "/platform/clubs", undefined, session.token).expect(200);
    expect((await readTeam())[1]).toMatchObject({ status: "active", lastSignInAt: expect.any(String) });
    expect((await resend(invited.member.id).expect(409)).body.error.code).toBe("ALREADY_SIGNED_IN");
  });

  it("shows the first admin without someone who added them", async () => {
    expect(await readTeam()).toEqual([
      { id: sam.id, name: "Sam Host", email: "sam@example.com", status: "active", addedAt: expect.any(String), addedBy: null, lastSignInAt: null }
    ]);
  });

  it.each([
    ["a club admin", "ADMIN", true, "This email is already on the staff of Test Club. Use a different one."],
    ["pool staff who were switched off", "STAFF", false, "This email is already on the staff of Test Club (switched off). Use a different one."]
  ] as const)("refuses the email of %s, says where it is used, and changes nothing", async (_who, role, isActive, message) => {
    // Written with a capital, as an older row can be.
    await seedStaff({ clubId: customerClubId, email: "Ryan@example.com", role, isActive });
    const before = await readRows();
    expect((await invite().expect(409)).body.error).toEqual({ code: "STAFF_EMAIL_TAKEN", message });
    expect(await readRows()).toEqual(before);
    expect(await prisma.staff.count({ where: { clubId: customerClubId, isPlatformAdmin: true } })).toBe(0);
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("refuses the email of someone on the team, and of an unflagged row in Venderly's own club", async () => {
    await invite({ name: "Sam", email: "sam@example.com" }).expect(409);
    await seedStaff({ clubId: internalClubId, email: RYAN.email, role: "ADMIN", isActive: false });
    await invite().expect(409);
    expect((await prisma.staff.findUniqueOrThrow({ where: { email: RYAN.email } })).isPlatformAdmin).toBe(false);
  });

  it.each([{ name: "R", email: "ryan@example.com" }, { name: "Ryan", email: "ryan" }, {}])("refuses %o", async (body) => {
    await invite(body).expect(400);
  });

  it("ends a removed admin's session on every route at once, and their way back in", async () => {
    const ryan = await seedVenderlyAdmin(RYAN.name, RYAN.email);
    const { challengeToken } = (await enterCode(RYAN.email)).body.data;
    const routes = ["/platform/clubs", "/platform/team", "/dashboard/summary", "/members", "/admin/staff", "/reports/summary"];
    for (const path of routes.slice(0, 5)) await call("get", path, undefined, ryan.token).expect(200);

    await remove(ryan.id).expect(200);
    for (const path of routes) {
      const refused = await call("get", path, undefined, ryan.token);
      expect([path, refused.status]).toEqual([path, 401]);
    }
    await auth("/password/verify", { challengeToken, password: PASSWORD }).expect(401);
    expect((await enterCode(RYAN.email)).status).toBe(401);
    expect(await readTeam()).toHaveLength(1);
  });

  it("lets a removed admin come back with a new password, and keeps their old session ended", async () => {
    const ryan = await seedVenderlyAdmin("Ryan", RYAN.email);
    await remove(ryan.id).expect(200);
    const again = (await invite().expect(201)).body.data.member;
    expect(again).toEqual({ id: ryan.id, ...RYAN });
    expect(await prisma.staff.findUniqueOrThrow({ where: { id: ryan.id } })).toMatchObject({ isActive: true, accountPasswordHash: null });
    await call("get", "/platform/clubs", undefined, ryan.token).expect(401);
    expect((await enterCode(RYAN.email)).body.data).toMatchObject({ passwordSetupRequired: true });
    expect((await readAudit()).map(({ action }) => action)).toEqual(["platform.admin.removed", "platform.admin.invited"]);
  });

  it("cancels the invite of someone removed before they signed in", async () => {
    const { member } = (await invite().expect(201)).body.data;
    await remove(member.id).expect(200);
    expect((await enterCode(RYAN.email)).status).toBe(401);
    await resend(member.id).expect(404);
  });

  it("refuses removing yourself, someone unknown, and a club's staff", async () => {
    const guard = await seedStaff({ clubId: customerClubId, role: "ADMIN" });
    const before = await readRows();
    expect((await remove(sam.id).expect(409)).body.error.code).toBe("CANNOT_REMOVE_SELF");
    await remove("unknown").expect(404);
    await remove(guard.id).expect(404);
    expect(await readRows()).toEqual(before);
  });

  it("always keeps one Venderly admin", async () => {
    const ryan = await seedVenderlyAdmin(RYAN.name, RYAN.email);
    // Each removes the other at the same moment.
    const statuses = (await Promise.all([remove(ryan.id), remove(sam.id, ryan.token)])).map(({ status }) => status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect(await prisma.staff.count({ where: { isPlatformAdmin: true, isActive: true } })).toBe(1);

    const [left, gone] = await prisma.staff.findMany({ where: { isPlatformAdmin: true }, orderBy: { isActive: "desc" } });
    await expect(removeTeamMember(gone!.id, left!.id)).rejects.toMatchObject({ code: "LAST_PLATFORM_ADMIN" });
    expect(await prisma.staff.count({ where: { isPlatformAdmin: true, isActive: true } })).toBe(1);
  });

  it("allows 10 invites and resends together an hour, also when they arrive at once", async () => {
    const people = Array.from({ length: 9 }, (_, number) => ({ name: `Person ${number}`, email: `p${number}@example.com` }));
    const invited = await Promise.all(people.map((person) => invite(person)));
    expect(invited.every(({ status }) => status === 201)).toBe(true);
    const id = invited[0]!.body.data.member.id;

    expect((await Promise.all([resend(id), resend(id)])).map(({ status }) => status).sort()).toEqual([200, 429]);
    const refused = await invite();
    expect([refused.status, refused.body.error.code]).toEqual([429, "TEAM_INVITE_LIMIT"]);
    expect(await prisma.staff.count({ where: { email: RYAN.email } })).toBe(0);

    await prisma.platformAuditLog.updateMany({ data: { createdAt: new Date(Date.now() - 61 * 60 * 1000) } });
    await invite().expect(201);
  });

  it("resends to one person at most 3 times an hour", async () => {
    const { member } = (await invite().expect(201)).body.data;
    for (let count = 0; count < 3; count += 1) await resend(member.id).expect(200);
    expect((await resend(member.id).expect(429)).body.error.code).toBe("TOO_MANY_INVITES");
  });

  it("adds one audit row for each step and never changes one, also when the email fails", async () => {
    sendMailMock.mockRejectedValue(new Error("SES is down"));
    const { member, inviteSent } = (await invite().expect(201)).body.data;
    expect(inviteSent).toBe(false);
    const [first] = await readAudit();
    expect((await resend(member.id).expect(200)).body.data.inviteSent).toBe(false);
    await remove(member.id).expect(200);

    const rows = await readAudit();
    expect(rows[0]).toEqual(first);
    const saved = { actorStaffId: sam.id, targetType: "staff", targetId: member.id, metadata: { email: RYAN.email } };
    expect(rows).toEqual([
      expect.objectContaining({ ...saved, action: "platform.admin.invited" }),
      expect.objectContaining({ ...saved, action: "platform.admin.invite_resent" }),
      expect.objectContaining({ ...saved, action: "platform.admin.removed" })
    ]);
  });

  it("refuses staff changes in Venderly's own club through the club routes, and allows them in a customer's", async () => {
    const ryan = await seedVenderlyAdmin(RYAN.name, RYAN.email);
    const newStaff = { name: "New Person", email: "new@example.com", pin: "739164", role: "ADMIN" };
    const before = await readRows();
    for (const refused of [
      await call("post", "/admin/staff", newStaff),
      await call("patch", `/admin/staff/${ryan.id}`, { role: "STAFF" }),
      await call("delete", `/admin/staff/${ryan.id}`)
    ]) {
      expect([refused.status, refused.body.error.code]).toEqual([403, "USE_TEAM_PAGE"]);
    }
    expect(await readRows()).toEqual(before);

    const clubAdmin = loginToken(await seedStaff({ clubId: customerClubId, role: "ADMIN" }));
    const added = (await call("post", "/admin/staff", newStaff, clubAdmin).expect(201)).body.staff;
    await call("delete", `/admin/staff/${added.id}`, undefined, clubAdmin).expect(204);
  });

  it("saves when club admins and pool staff signed in, and not when they failed to", async () => {
    const admin = await seedStaff({ clubId: customerClubId, email: "pat@example.com", role: "ADMIN" });
    const guard = await seedStaff({ clubId: customerClubId, pin: "739164" });
    const readSignIn = async (id: string) => (await prisma.staff.findUniqueOrThrow({ where: { id } })).lastSignInAt;

    await auth("/login", { clubSlug: "test-club", pin: "111222" }).expect(401);
    await auth("/email/verify", { email: "pat@example.com", code: "000000" }).expect(401);
    expect([await readSignIn(admin.id), await readSignIn(guard.id)]).toEqual([null, null]);

    await auth("/login", { clubSlug: "test-club", pin: "739164" }).expect(200);
    expect((await enterCode("pat@example.com")).status).toBe(200);
    expect(await readSignIn(admin.id)).toBeInstanceOf(Date);
    expect(await readSignIn(guard.id)).toBeInstanceOf(Date);

    // A Venderly admin has not signed in until the password is right too.
    const { challengeToken } = (await enterCode("sam@example.com")).body.data;
    expect(await readSignIn(sam.id)).toBeNull();
    await auth("/password/verify", { challengeToken, password: PASSWORD }).expect(200);
    expect(await readSignIn(sam.id)).toBeInstanceOf(Date);
  });

  describe("removing a club admin", () => {
    const removeAdmin = (staffId: string, body?: object, clubId = customerClubId) =>
      call("post", `/platform/clubs/${clubId}/admins/${staffId}/remove`, body);
    const seedAdmin = (email: string, isActive = true) =>
      seedStaff({ clubId: customerClubId, name: "Pat Lee", email, role: "ADMIN", isActive });

    beforeEach(() => seedAdmin("other@example.com"));

    it("deletes an admin who never did anything, and frees the email", async () => {
      const invited = await call("post", `/platform/clubs/${customerClubId}/admins`, { adminName: "Ryan", adminEmail: RYAN.email }).expect(201);
      const { id } = invited.body.data.admin;
      // A code they asked for and never used is not history.
      await auth("/email/request", { email: RYAN.email }).expect(200);
      await vi.waitFor(async () => expect(await prisma.loginCode.count({ where: { staffId: id } })).toBe(1));
      await invite().expect(409);

      expect((await removeAdmin(id).expect(200)).body.data).toEqual({ outcome: "deleted" });
      expect(await prisma.staff.count({ where: { id } })).toBe(0);
      expect(await prisma.platformAuditLog.findFirst({ where: { action: "club.admin.removed" } })).toMatchObject({
        actorStaffId: sam.id, targetType: "staff", targetId: id,
        metadata: { clubId: customerClubId, slug: "test-club", adminEmail: RYAN.email, outcome: "deleted" }
      });
      await invite().expect(201);
    });

    const soon = () => new Date(Date.now() + 60_000);
    it.each<[string, (staffId: string) => Promise<unknown>]>([
      ["signed in", (id) => prisma.staff.update({ where: { id }, data: { lastSignInAt: new Date() } })],
      ["used a code", (staffId) => prisma.loginCode.create({ data: { staffId, codeHash: "x", expiresAt: soon(), consumedAt: new Date() } })],
      ["checked someone in", (staffId) => prisma.checkinEvent.create({ data: { clubId: customerClubId, staffId, source: "staff_manual" } })],
      [
        "edited a member",
        (staffId) => prisma.memberEditLog.create({ data: { clubId: customerClubId, staffId, targetType: "person", targetLabel: "x", changes: {} } })
      ],
      [
        "acted for Venderly",
        (actorStaffId) => prisma.platformAuditLog.create({ data: { actorStaffId, action: "x", targetType: "club", targetId: "x" } })
      ],
      [
        "changed the pricing",
        (staffId) => prisma.clubSettingsChange.create({ data: { clubId: customerClubId, staffId, after: {} } })
      ],
      [
        "set the GoHighLevel token",
        (setByStaffId) =>
          prisma.clubIntegration.create({
            data: { clubId: customerClubId, provider: "ghl", ciphertext: "x", iv: "x", authTag: "x", keyVersion: 1, tokenLast4: "1234", setByStaffId, setAt: new Date() }
          })
      ],
      [
        "accepted a payment",
        async (confirmedByStaffId) => {
          const { id: membershipId } = await prisma.membership.create({ data: { clubId: customerClubId } });
          return prisma.membershipPayment.create({
            data: {
              clubId: customerClubId, membershipId, provider: "ghl", transactionId: "t1", amountCents: 1, currency: "usd",
              liveMode: false, paidAt: new Date(), source: "manual", confirmedByStaffId
            }
          });
        }
      ],
      [
        "added guest passes",
        async (grantedByStaffId) => {
          const { id: membershipId } = await prisma.membership.create({ data: { clubId: customerClubId } });
          return prisma.guestPass.create({
            data: { clubId: customerClubId, membershipId, ticketType: "adult", amountCents: 0, status: "available", source: "granted", grantedByStaffId }
          });
        }
      ]
    ])("switches off an admin who %s, and keeps the email in use", async (_what, act) => {
      const { id } = await seedAdmin("pat@example.com");
      await act(id);
      expect((await removeAdmin(id).expect(200)).body.data).toEqual({ outcome: "switched_off" });
      expect((await prisma.staff.findUniqueOrThrow({ where: { id } })).isActive).toBe(false);
      expect((await prisma.platformAuditLog.findFirstOrThrow({ where: { action: "club.admin.removed" } })).metadata).toMatchObject({
        outcome: "switched_off"
      });
      expect((await removeAdmin(id).expect(409)).body.error.code).toBe("ADMIN_ALREADY_SWITCHED_OFF");
      expect(await prisma.platformAuditLog.count({ where: { action: "club.admin.removed" } })).toBe(1);
    });

    it("frees the email of an unused account that was already switched off", async () => {
      const { id } = await seedAdmin("pat@example.com", false);
      expect((await removeAdmin(id).expect(200)).body.data.outcome).toBe("deleted");
    });

    it("needs a second yes for the last active admin, also when two are removed at once", async () => {
      const { id } = await seedAdmin("pat@example.com");
      const other = await prisma.staff.findUniqueOrThrow({ where: { email: "other@example.com" } });
      const answers = await Promise.all([removeAdmin(id), removeAdmin(other.id)]);
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(answers.find(({ status }) => status === 409)!.body.error.code).toBe("LAST_CLUB_ADMIN");
      const last = await prisma.staff.findFirstOrThrow({ where: { clubId: customerClubId, role: "ADMIN" } });
      await removeAdmin(last.id, { removeLastAdmin: true }).expect(200);
    });

    it("finds nobody in another club, among pool staff or in Venderly's own club", async () => {
      const guard = await seedStaff({ clubId: customerClubId });
      const elsewhere = await prisma.club.create({ data: { name: "Elsewhere", slug: "elsewhere" } });
      const { id } = await seedAdmin("pat@example.com");
      await removeAdmin(guard.id).expect(404);
      await removeAdmin(id, undefined, elsewhere.id).expect(404);
      await removeAdmin(sam.id, undefined, internalClubId).expect(404);
      expect(await prisma.platformAuditLog.count()).toBe(0);
    });
  });
});

afterAll(() => prisma.$disconnect());
