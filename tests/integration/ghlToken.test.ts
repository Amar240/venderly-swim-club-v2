import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../../src/lib/prisma";
import { openSecret } from "../../src/lib/secretBox";
import { signStaffToken } from "../../src/lib/staffTokens";
import { getTestApp } from "../helpers/app";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedStaff, TEST_GHL_LOCATION_ID } from "../helpers/seed";

const firstToken = "pit-first-token-for-tests-ab12";
const secondToken = "pit-second-token-for-tests-cd34";
const familyDetails = "family@example.com";
const notSet = { isSet: false, tokenLast4: null, setAt: null, lastCheckedAt: null, lastCheckResult: null };

type Route = readonly ["put" | "delete" | "post", string];
const routes: Route[] = [
  ["put", ""],
  ["delete", ""],
  ["post", "/test"],
  ["post", "/sample-transactions"]
];

describe("GoHighLevel token API (integration)", () => {
  const fetchMock = vi.fn<typeof globalThis.fetch>();
  let clubId: string;
  let adminId: string;
  let platformToken: string;
  let clubAdminToken: string;
  /** Everything a person or a log reader could see. No test may put a token in it. */
  let seen: string[];

  const call = async ([method, path]: Route, options: { club?: string; body?: object; token?: string | null } = {}) => {
    const { club = clubId, body = method === "put" ? { token: firstToken } : undefined, token = platformToken } = options;
    const pending = request(await getTestApp())[method](`/api/v1/platform/clubs/${club}/ghl-token${path}`);
    if (token) pending.set("Authorization", `Bearer ${token}`);
    const response = await pending.send(body);
    seen.push(response.text);
    return response;
  };
  const setToken = (token = firstToken) => call(["put", ""], { body: { token } });
  const removeToken = () => call(["delete", ""]);
  const testToken = () => call(["post", "/test"]);

  const readListedToken = async (): Promise<unknown> => {
    const response = await request(await getTestApp())
      .get("/api/v1/platform/clubs")
      .set("Authorization", `Bearer ${platformToken}`);
    seen.push(response.text);
    return response.body.data.clubs.find((club: { id: string }) => club.id === clubId).ghlToken;
  };

  const readAuditRows = () =>
    prisma.platformAuditLog.findMany({
      orderBy: { createdAt: "asc" },
      select: { actorStaffId: true, action: true, targetType: true, targetId: true, metadata: true }
    });
  const auditRow = (action: string, metadata: object | null) => ({
    actorStaffId: adminId,
    action,
    targetType: "club",
    targetId: clubId,
    metadata
  });

  /** Stands in for GoHighLevel, answering each of the two reads with a status. */
  const answerWith = (payments: number, forms: number) =>
    fetchMock.mockImplementation((url) =>
      Promise.resolve(
        new Response(JSON.stringify({ email: familyDetails }), {
          status: String(url).includes("/payments/") ? payments : forms
        })
      )
    );

  beforeEach(async () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    fetchMock.mockReset().mockRejectedValue(new Error("No stand-in answer was set"));
    vi.stubGlobal("fetch", fetchMock);
    seen = [];
    for (const method of ["log", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((line: unknown) => void seen.push(String(line)));
    }
    await resetDb();
    clubId = (await seedClub()).id;
    const admin = await seedStaff({ clubId, name: "Sam Host", email: "sam@example.com", role: "ADMIN" });
    await prisma.staff.update({ where: { id: admin.id }, data: { isPlatformAdmin: true, accountPasswordHash: "set" } });
    adminId = admin.id;
    platformToken = signStaffToken(admin, { platformAdmin: true, amr: "password+email_code" }).token;
    clubAdminToken = loginToken(await seedStaff({ clubId, email: "club@example.com", pin: "202658", role: "ADMIN" }));
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    const everything = [...seen, JSON.stringify(await prisma.platformAuditLog.findMany())].join("\n");
    for (const secret of [firstToken, secondToken, familyDetails]) expect(everything).not.toContain(secret);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it.each(routes)("refuses %s %s from anyone but a Venderly admin", async (...route) => {
    const signedOut = await call(route, { token: null });
    const clubAdmin = await call(route, { token: clubAdminToken });

    expect(signedOut.status).toBe(401);
    expect(clubAdmin.status).toBe(403);
    expect(clubAdmin.body.error.code).toBe("PLATFORM_ADMIN_REQUIRED");
    expect(await prisma.clubIntegration.count()).toBe(0);
  });

  it.each(routes)("answers 404 on %s %s for the internal club and an unknown club", async (...route) => {
    const internal = await prisma.club.create({ data: { name: "Venderly", slug: "venderly", isInternal: true } });

    for (const club of [internal.id, "unknown"]) {
      const response = await call(route, { club });
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("CLUB_NOT_FOUND");
    }
    expect(await prisma.clubIntegration.count()).toBe(0);
    expect(await readAuditRows()).toEqual([]);
  });

  it.each(["", randomBytes(16).toString("base64")])("answers 503 when the key is %j, and still lists clubs", async (key) => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", key);

    for (const route of routes) {
      const response = await call(route);
      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe("INTEGRATIONS_NOT_CONFIGURED");
    }
    expect(await readListedToken()).toEqual(notSet);
    expect(await readAuditRows()).toEqual([]);
  });

  it("saves the token encrypted for this club, shows only its last 4 characters and records who did it", async () => {
    const response = await setToken();

    expect(response.status).toBe(200);
    const shown = { ...notSet, isSet: true, tokenLast4: "ab12", setAt: expect.any(String) };
    expect(response.body.data).toEqual({ ghlToken: shown });
    expect(await readListedToken()).toEqual(shown);

    const saved = await prisma.clubIntegration.findFirstOrThrow();
    expect(saved).toMatchObject({ clubId, provider: "ghl", keyVersion: 1, setByStaffId: adminId });
    expect(JSON.stringify(saved)).not.toContain(firstToken);
    expect(openSecret(saved, { clubId, provider: "ghl" })).toBe(firstToken);
    expect(await readAuditRows()).toEqual([auditRow("club.ghl_token.set", { tokenLast4: "ab12" })]);
  });

  it("replaces the earlier token and forgets its test, then removes it", async () => {
    answerWith(200, 200);
    await setToken();
    await testToken();

    await setToken(secondToken);

    expect(await readListedToken()).toEqual({ ...notSet, isSet: true, tokenLast4: "cd34", setAt: expect.any(String) });
    const saved = await prisma.clubIntegration.findMany();
    expect(saved).toHaveLength(1);
    expect(openSecret(saved[0]!, { clubId, provider: "ghl" })).toBe(secondToken);

    const removed = await removeToken();
    expect(removed.status).toBe(200);
    expect(removed.body.data).toEqual({ ghlToken: notSet });
    expect(await readListedToken()).toEqual(notSet);
    expect(await prisma.clubIntegration.count()).toBe(0);
    expect((await readAuditRows()).at(-1)).toEqual(auditRow("club.ghl_token.removed", null));

    const again = await removeToken();
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("GHL_TOKEN_NOT_SET");
    expect(await readAuditRows()).toHaveLength(4);
  });

  it.each([
    ["short", "a".repeat(19)],
    ["long", "a".repeat(301)],
    ["with a space", `${"a".repeat(20)} b`],
    ["with a line break", `${"a".repeat(20)}\n`],
    ["missing", undefined]
  ])("refuses a token that is %s, without repeating it", async (_case, token) => {
    const response = await call(["put", ""], { body: { token } });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    if (token) expect(response.text).not.toContain(token);
    expect(await prisma.clubIntegration.count()).toBe(0);
  });

  it.each([
    [200, 200, "ok", "ok"],
    [401, 401, "unauthorized", "unauthorized"],
    [200, 403, "ok", "missing_scope"],
    [403, 200, "missing_scope", "ok"],
    [422, 200, "unavailable", "ok"]
  ])("tests payments (%i) and forms (%i), and saves and records only the results", async (payStatus, formStatus, payments, forms) => {
    answerWith(payStatus, formStatus);
    await setToken();

    const response = await testToken();

    const results = { payments, forms };
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok", data: results });
    expect(await readListedToken()).toMatchObject({ lastCheckedAt: expect.any(String), lastCheckResult: results });
    expect((await readAuditRows()).at(-1)).toEqual(auditRow("club.ghl_token.tested", results));
    expect(JSON.stringify(await prisma.clubIntegration.findMany())).not.toContain(familyDetails);

    const urls = fetchMock.mock.calls.map(([url]) => new URL(String(url)));
    expect(urls.map((url) => url.pathname).sort()).toEqual(["/forms/submissions", "/payments/transactions"]);
    for (const url of urls) {
      expect(url.searchParams.get("altId") ?? url.searchParams.get("locationId")).toBe(TEST_GHL_LOCATION_ID);
      expect(url.searchParams.has("paymentMode")).toBe(false);
    }
  });

  it("does not test without a token or a location ID", async () => {
    const withoutToken = await testToken();
    expect(withoutToken.status).toBe(409);
    expect(withoutToken.body.error.code).toBe("GHL_TOKEN_NOT_SET");

    await setToken();
    await prisma.club.update({ where: { id: clubId }, data: { ghlLocationId: null } });
    const withoutLocation = await testToken();
    expect(withoutLocation.status).toBe(409);
    expect(withoutLocation.body.error.code).toBe("GHL_LOCATION_NOT_SET");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never uses a token copied from another club", async () => {
    await setToken();
    const other = await prisma.club.create({ data: { name: "Other", slug: "other", ghlLocationId: "other-location" } });
    const { id: _id, lastCheckResult: _result, ...copied } = await prisma.clubIntegration.findFirstOrThrow();
    await prisma.clubIntegration.create({ data: { ...copied, clubId: other.id } });

    const response = await call(["post", "/test"], { club: other.id });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("GHL_TOKEN_UNREADABLE");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not save the result on a token that replaced the tested one", async () => {
    await setToken();
    let replacement: Promise<unknown> | undefined;
    fetchMock.mockImplementation(async () => {
      replacement ??= setToken(secondToken);
      await replacement;
      return new Response(null, { status: 200 });
    });

    const response = await testToken();

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("GHL_TOKEN_CHANGED");
    expect(await readListedToken()).toMatchObject({ tokenLast4: "cd34", lastCheckedAt: null, lastCheckResult: null });
  });

  describe("sample transactions", () => {
    const contactId = "testContact12345";
    const testPayment = { _id: "txn-1", amount: 100, liveMode: false, contactEmail: familyDetails };

    // The answer is kept out of "seen", because a good one does hold what GoHighLevel sent.
    const sample = async (body: object = { contactId }) =>
      request(await getTestApp())
        .post(`/api/v1/platform/clubs/${clubId}/ghl-token/sample-transactions`)
        .set("Authorization", `Bearer ${platformToken}`)
        .send(body);
    const answerWithBody = (body: unknown, status = 200) =>
      fetchMock.mockImplementation(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
    const readSampleRows = async () =>
      (await readAuditRows()).filter(({ action }) => action === "club.ghl_token.sampled");
    const readSaved = async () => ({
      integrations: await prisma.clubIntegration.findMany(),
      events: await prisma.webhookEvent.count(),
      memberships: await prisma.membership.count(),
      persons: await prisma.person.count()
    });

    it("returns the body as it came when every payment is in test mode, saves nothing and records who asked", async () => {
      const body = { data: [testPayment, { _id: "txn-2", liveMode: "false" }], totalCount: 2 };
      answerWithBody(body);
      await setToken();
      const before = await readSaved();

      const response = await sample();

      expect(response.status).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.body).toEqual({ status: "ok", data: body });
      expect(await readSaved()).toEqual(before);
      expect(await readSampleRows()).toEqual([auditRow("club.ghl_token.sampled", { contactId, transactionCount: 2 })]);

      const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
      expect(Object.fromEntries(url.searchParams)).toEqual({
        altId: TEST_GHL_LOCATION_ID,
        altType: "location",
        contactId,
        limit: "50"
      });
    });

    it.each([
      ["one live payment", { ...testPayment, _id: "txn-2", liveMode: true }],
      ["one payment without liveMode", { _id: "txn-2", contactEmail: familyDetails }]
    ])("returns 409 and no data with %s", async (_case, payment) => {
      answerWithBody({ data: [testPayment, payment], totalCount: 2 });
      await setToken();

      const response = await sample();

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        status: "error",
        error: {
          code: "LIVE_PAYMENTS_PRESENT",
          message: "This contact has live payments. Samples can only be taken from a test contact."
        }
      });
      expect(await readSampleRows()).toEqual([auditRow("club.ghl_token.sampled", { contactId, transactionCount: 2 })]);
    });

    it.each([
      [401, {}, "GHL_TOKEN_REFUSED"],
      [403, {}, "GHL_SCOPE_MISSING"],
      [422, {}, "GHL_UNAVAILABLE"],
      [200, { email: familyDetails }, "GHL_UNAVAILABLE"]
    ])("answers 502 when GoHighLevel sends %i %j, and passes nothing on", async (status, body, code) => {
      answerWithBody(body, status);
      await setToken();

      const response = await sample();

      expect(response.status).toBe(502);
      expect(response.body.error.code).toBe(code);
      expect(response.text).not.toContain(familyDetails);
      expect(await readSampleRows()).toEqual([]);
    });

    it.each(["a".repeat(9), "a".repeat(41), "contact-12345", "contact12345\n", undefined])(
      "refuses the contact ID %j without asking GoHighLevel",
      async (badContactId) => {
        await setToken();

        const response = await sample({ contactId: badContactId });

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
        expect(fetchMock).not.toHaveBeenCalled();
      }
    );

    it("needs a token and a location ID, as the test does", async () => {
      expect((await sample()).body.error.code).toBe("GHL_TOKEN_NOT_SET");

      await setToken();
      await prisma.club.update({ where: { id: clubId }, data: { ghlLocationId: null } });
      const response = await sample();
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("GHL_LOCATION_NOT_SET");
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
