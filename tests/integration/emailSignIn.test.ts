import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { sendMailMock } = vi.hoisted(() => ({ sendMailMock: vi.fn() }));

vi.mock("../../src/lib/mailer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/mailer")>()),
  sendMail: sendMailMock
}));
// The request route waits a fixed second. A shorter wait keeps the suite quick.
vi.mock("node:timers/promises", () => ({
  setTimeout: () => new Promise((resolve) => globalThis.setTimeout(resolve, 100))
}));

import { runLoginCodeCleanup } from "../../src/lib/loginCodeCleanup";
import { prisma } from "../../src/lib/prisma";
import { getTestApp } from "../helpers/app";
import { resetDb } from "../helpers/reset";
import { seedClub, seedStaff } from "../helpers/seed";

const PASSWORD = "correct horse battery staple";

describe("Email sign-in (integration)", () => {
  let clubId: string;
  let testNumber = 0;
  // Rate limits live in memory for the whole file, so each test uses its own address and email.
  let ip: string;
  let email: string;

  const post = async (path: string, body: object) =>
    request(await getTestApp())
      .post(`/api/v1/auth${path}`)
      .set("X-Forwarded-For", ip)
      .send(body);

  const get = async (path: string, token: string) =>
    request(await getTestApp())
      .get(`/api/v1${path}`)
      .set("Authorization", `Bearer ${token}`);

  const requestCode = async (): Promise<string> => {
    sendMailMock.mockClear();
    expect((await post("/email/request", { email })).status).toBe(200);
    await vi.waitFor(() => expect(sendMailMock).toHaveBeenCalledTimes(1));
    const mail = sendMailMock.mock.calls[0]?.[0] as { to: string; text: string };
    expect(mail.to).toBe(email);
    return /\d{6}/.exec(mail.text)?.[0] ?? "";
  };

  const wrongCode = (code: string) => (code === "000000" ? "111111" : "000000");
  const verify = (code: string) => post("/email/verify", { email, code });

  const expectedClub = () => ({ id: clubId, name: "Test Club", slug: "test-club" });

  const seedPlatformAdmin = async () => {
    const staff = await seedStaff({ clubId, email, role: "ADMIN" });
    await prisma.staff.update({ where: { id: staff.id }, data: { isPlatformAdmin: true } });
    return staff;
  };

  const getSetupToken = async (): Promise<string> => (await verify(await requestCode())).body.data.setupToken;

  const seedPlatformAdminWithPassword = async () => {
    const staff = await seedPlatformAdmin();
    const setup = await post("/password/setup", { setupToken: await getSetupToken(), newPassword: PASSWORD });
    expect(setup.status).toBe(200);
    return staff;
  };

  beforeEach(async () => {
    await resetDb();
    sendMailMock.mockReset();
    clubId = (await seedClub()).id;
    testNumber += 1;
    ip = `10.5.0.${testNumber}`;
    email = `person${testNumber}@example.com`;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("answers the same for known, unknown and ineligible emails, and only emails the known one", async () => {
    await seedStaff({ clubId, email, role: "ADMIN" });
    await seedStaff({ clubId, email: "guard@example.com", role: "STAFF", pin: "2222" });
    await seedStaff({ clubId, email: "former@example.com", role: "ADMIN", pin: "3333", isActive: false });

    const known = await post("/email/request", { email });
    const others = [];
    for (const other of ["nobody@example.com", "guard@example.com", "former@example.com"]) {
      others.push(await post("/email/request", { email: other }));
    }

    for (const other of others) {
      expect({ status: other.status, text: other.text }).toEqual({ status: known.status, text: known.text });
    }
    expect(known.status).toBe(200);
    expect(sendMailMock.mock.calls.map(([mail]) => mail.to)).toEqual([email]);
    expect(await prisma.loginCode.count()).toBe(1);
  });

  it("signs a club admin in with the right code, whatever the case of the email", async () => {
    await seedStaff({ clubId, email, role: "ADMIN" });
    const code = await requestCode();

    const response = await post("/email/verify", { email: ` ${email.toUpperCase()} `, code });

    expect(response.status).toBe(200);
    expect(response.body.data.staff).toMatchObject({ email, clubId, role: "ADMIN" });
    expect(response.body.data.club).toEqual(expectedClub());
    expect(jwt.decode(response.body.data.token)).toMatchObject({ amr: "email_code" });
    expect(jwt.decode(response.body.data.token)).not.toHaveProperty("platformAdmin");
    expect((await get("/admin/staff", response.body.data.token)).status).toBe(200);
    expect((await get("/platform/clubs", response.body.data.token)).status).toBe(403);
  });

  it("gives the same 401 for a wrong code and an unknown email", async () => {
    await seedStaff({ clubId, email, role: "ADMIN" });
    const wrong = await verify(wrongCode(await requestCode()));
    const unknown = await post("/email/verify", { email: "nobody@example.com", code: "123456" });

    expect(wrong.status).toBe(401);
    expect({ status: unknown.status, text: unknown.text }).toEqual({ status: wrong.status, text: wrong.text });
  });

  it("kills a code after five wrong attempts, even when they arrive together", async () => {
    await seedStaff({ clubId, email, role: "ADMIN" });
    const code = await requestCode();

    const wrong = await Promise.all(Array.from({ length: 8 }, () => verify(wrongCode(code))));

    expect(wrong.every(({ status }) => status === 401)).toBe(true);
    expect((await prisma.loginCode.findFirstOrThrow()).attempts).toBe(5);
    expect((await verify(code)).status).toBe(401);
  });

  it("still accepts the right code on the fifth attempt", async () => {
    await seedStaff({ clubId, email, role: "ADMIN" });
    const code = await requestCode();
    for (let attempt = 0; attempt < 4; attempt += 1) await verify(wrongCode(code));

    expect((await verify(code)).status).toBe(200);
  });

  it("stops an old code working once a new one is requested", async () => {
    await seedStaff({ clubId, email, role: "ADMIN" });
    const oldCode = await requestCode();
    let newCode = await requestCode();
    if (newCode === oldCode) newCode = await requestCode();

    expect((await verify(oldCode)).status).toBe(401);
    expect((await verify(newCode)).status).toBe(200);
  });

  it("accepts a code only once, even when used twice at the same moment", async () => {
    await seedStaff({ clubId, email, role: "ADMIN" });
    const code = await requestCode();

    const responses = await Promise.all([verify(code), verify(code)]);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 401]);
    expect((await verify(code)).status).toBe(401);
  });

  it("rejects an expired code, and a code for someone deactivated since", async () => {
    const staff = await seedStaff({ clubId, email, role: "ADMIN" });
    const expired = await requestCode();
    await prisma.loginCode.updateMany({ data: { expiresAt: new Date(Date.now() - 1_000) } });
    expect((await verify(expired)).status).toBe(401);

    const code = await requestCode();
    await prisma.staff.update({ where: { id: staff.id }, data: { isActive: false } });
    expect((await verify(code)).status).toBe(401);
  });

  it("sends nothing to a demo account", async () => {
    await seedStaff({ clubId, email: "owner+demo-abcdef123456@example.com", role: "ADMIN" });

    const response = await post("/email/request", { email: "owner+demo-abcdef123456@example.com" });

    expect(response.status).toBe(200);
    expect(sendMailMock).not.toHaveBeenCalled();
    expect(await prisma.loginCode.count()).toBe(0);
  });

  it("allows 3 code requests per email and 10 per address", async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await post("/email/request", { email })).status).toBe(200);
    }
    const fourth = await post("/email/request", { email });
    expect(fourth.status).toBe(429);
    expect(fourth.body.error.code).toBe("TOO_MANY_CODE_REQUESTS");

    const others = await Promise.all(
      Array.from({ length: 7 }, (_, index) => post("/email/request", { email: `other${index}@example.com` }))
    );
    expect(others.map(({ status }) => status).sort()).toEqual([200, 200, 200, 200, 200, 200, 429]);
  });

  it("asks a first-time platform admin to create a password before any session", async () => {
    await seedPlatformAdmin();
    const { data } = (await verify(await requestCode())).body;
    expect(data).toEqual({ passwordSetupRequired: true, setupToken: expect.any(String) });
    expect((await get("/members", data.setupToken)).status).toBe(401);
    expect((await get("/platform/clubs", data.setupToken)).status).toBe(401);

    const tooShort = await post("/password/setup", { setupToken: data.setupToken, newPassword: "short" });
    expect(tooShort.status).toBe(400);

    const created = await post("/password/setup", { setupToken: data.setupToken, newPassword: PASSWORD });
    expect(created.status).toBe(200);
    expect(created.body.data.staff.platformAdmin).toBe(true);
    expect(created.body.data.club).toEqual(expectedClub());
    expect(JSON.stringify(created.body)).not.toContain("asswordHash");
    expect((await get("/platform/clubs", created.body.data.token)).status).toBe(200);

    // The same setup token must not be able to replace the password.
    const again = await post("/password/setup", { setupToken: data.setupToken, newPassword: `${PASSWORD} again` });
    expect(again.status).toBe(401);
  });

  it("needs both the code and the password from a platform admin", async () => {
    await seedPlatformAdminWithPassword();
    const { data } = (await verify(await requestCode())).body;
    expect(data).toEqual({ passwordRequired: true, challengeToken: expect.any(String) });
    expect((await get("/members", data.challengeToken)).status).toBe(401);

    const wrong = await post("/password/verify", { challengeToken: data.challengeToken, password: "not the password" });
    expect(wrong.status).toBe(401);

    const right = await post("/password/verify", { challengeToken: data.challengeToken, password: PASSWORD });
    expect(right.status).toBe(200);
    expect(right.body.data.club).toEqual(expectedClub());
    expect(jwt.decode(right.body.data.token)).toMatchObject({ platformAdmin: true, amr: "password+email_code" });
    expect((await get("/platform/clubs", right.body.data.token)).status).toBe(200);

    const reused = await post("/password/verify", { challengeToken: data.challengeToken, password: PASSWORD });
    expect(reused.status).toBe(401);
  });

  it("kills the password step after five failures, not counting earlier code attempts", async () => {
    await seedPlatformAdminWithPassword();
    const code = await requestCode();
    await verify(wrongCode(code));
    const { challengeToken } = (await verify(code)).body.data;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await post("/password/verify", { challengeToken, password: "wrong" })).status).toBe(401);
    }

    expect((await prisma.loginCode.findFirstOrThrow({ orderBy: { createdAt: "desc" } })).attempts).toBe(5);
    expect((await post("/password/verify", { challengeToken, password: PASSWORD })).status).toBe(401);
  });

  it("does not accept one kind of token in place of another", async () => {
    await seedPlatformAdmin();
    const setupToken = await getSetupToken();
    const created = await post("/password/setup", { setupToken, newPassword: PASSWORD });

    for (const challengeToken of [setupToken, created.body.data.token, "not-a-token"]) {
      expect((await post("/password/verify", { challengeToken, password: PASSWORD })).status).toBe(401);
    }
    const asSetup = await post("/password/setup", { setupToken: created.body.data.token, newPassword: PASSWORD });
    expect(asSetup.status).toBe(401);
  });

  it("cleans up old codes but keeps one that may still be in use", async () => {
    const staff = await seedStaff({ clubId, email, role: "ADMIN" });
    const create = (expiresInMinutes: number) =>
      prisma.loginCode.create({
        data: { staffId: staff.id, codeHash: "x", expiresAt: new Date(Date.now() + expiresInMinutes * 60_000), consumedAt: new Date() }
      });
    await create(-61);
    const recent = await create(-1);

    await runLoginCodeCleanup();

    expect(await prisma.loginCode.findMany({ select: { id: true } })).toEqual([{ id: recent.id }]);
  });
});
