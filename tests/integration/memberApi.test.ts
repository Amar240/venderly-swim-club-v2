import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import { CHANGED_BY } from "../../src/lib/editLog";
import { createLinkToken, hashLinkToken } from "../../src/lib/householdLinks";
import { prisma } from "../../src/lib/prisma";
import { sealSecret } from "../../src/lib/secretBox";
import { confirmPayment } from "../../src/services/paymentConfirmation";
import { processRegistrationEvent } from "../../src/services/registrationIntake";
import { sampleTransactions } from "../helpers/paymentSample";
import { registrationDelivery } from "../helpers/registrationSample";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedPricing, seedStaff } from "../helpers/seed";

const SUBMITTED_AT = new Date("2026-12-31T03:40:30Z");
const SITE = "https://members.example.com";
const ADDRESS = { street: "5 New Lane", city: "Newark", state: "DE", postalCode: "19711", country: "US" };
const NOT_RECOGNIZED = {
  status: "error",
  error: { code: "INVALID_MEMBER_LINK", message: "This link does not work. Ask the club office for your current link." }
};

describe.each(["full", "pilot"])("The member API in %s mode (integration)", (mode) => {
  const app = createApp(mode);
  const fetchMock = vi.fn<typeof globalThis.fetch>();
  let clubId: string;
  let adminId: string;
  let adminToken: string;
  let staffToken: string;
  /** Every log line. No test may put a link token in it. */
  let logged: string[];
  let usedTokens: string[];

  type Method = "get" | "post" | "patch";
  const send = (method: Method, path: string, token: string | null, body?: object) => {
    const pending = request(app)[method](`/api/v1${path}`);
    if (token) pending.set("Authorization", `Bearer ${token}`);
    return pending.send(body);
  };
  const readMember = (token: string | null) => send("get", "/member", token);
  const editPerson = (token: string, id: string, body: object) => send("patch", `/member/household/members/${id}`, token, body);
  const editAddress = (token: string, body: object) => send("patch", "/member/household/address", token, body);
  const linkPath = (membershipId: string) => `/admin/memberships/${membershipId}/site-link`;
  const copyLink = (membershipId: string, token: string | null = adminToken) => send("get", linkPath(membershipId), token);
  const replaceLink = (membershipId: string, token: string | null = adminToken) =>
    send("post", `${linkPath(membershipId)}/replace`, token);

  const tokenIn = (response: { body: { data: { url: string } } }): string => {
    const [address, token] = response.body.data.url.split("#");
    expect(address).toBe(`${SITE}/my-graylyn`);
    usedTokens.push(token!);
    return token!;
  };
  const getToken = async (membershipId: string, staff = adminToken) => tokenIn(await copyLink(membershipId, staff).expect(200));

  const register = async (club = clubId, changes: Record<string, unknown> = {}) => {
    const event = await prisma.webhookEvent.create({
      data: { clubId: club, endpoint: "registration", receivedAt: SUBMITTED_AT, rawPayload: registrationDelivery(changes) as object }
    });
    await processRegistrationEvent(event.id);
    return prisma.membership.findFirstOrThrow({
      where: { clubId: club, paymentData: { path: ["eventId"], equals: event.id } },
      include: { persons: { orderBy: { createdAt: "asc" } }, householdLink: true }
    });
  };
  const pay = async (membershipId: string) => {
    await prisma.clubIntegration.create({
      data: {
        ...sealSecret("pit-token-for-tests-ab12", { clubId, provider: "ghl" }),
        clubId,
        provider: "ghl",
        tokenLast4: "ab12",
        setByStaffId: "staff",
        setAt: new Date()
      }
    });
    expect(await confirmPayment(membershipId, "auto")).toBe("confirmed");
  };
  const seedOtherClub = async () => {
    const club = await prisma.club.create({ data: { name: "Other Club", slug: "other-club" } });
    return { id: club.id, adminToken: loginToken(await seedStaff({ clubId: club.id, role: "ADMIN" })) };
  };

  beforeEach(async () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    vi.stubEnv("GHL_PAYMENT_MODE", "test");
    vi.stubEnv("MEMBER_SITE_URL", SITE);
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    fetchMock.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ data: sampleTransactions() }))));
    logged = [];
    usedTokens = [];
    for (const method of ["log", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((line: unknown) => void logged.push(String(line)));
    }
    await resetDb();
    clubId = (await seedClub()).id;
    await seedPricing(clubId, 2027);
    const admin = await seedStaff({ clubId, name: "Amy Admin", role: "ADMIN" });
    adminId = admin.id;
    adminToken = loginToken(admin);
    staffToken = loginToken(await seedStaff({ clubId }));
  });

  afterEach(async () => {
    const kept = JSON.stringify([
      logged,
      await prisma.householdLink.findMany(),
      await prisma.memberEditLog.findMany(),
      await prisma.platformAuditLog.findMany()
    ]);
    for (const token of usedTokens) expect(kept).not.toContain(token.slice(5));
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe("reading the household", () => {
    it("answers for the sample registration before its payment is confirmed", async () => {
      const { id, persons } = await register();
      const response = await readMember(await getToken(id)).expect(200);

      expect(response.headers["cache-control"]).toBe("no-store");
      const person = (index: number, rest: object) => ({
        id: persons[index]!.id,
        isPrimary: false,
        age: null,
        phone: null,
        email: null,
        ...rest
      });
      expect(response.body).toEqual({
        householdEmail: "pat.sample@example.com",
        address: { street: "100 Example Street", city: "Wilmington", state: "Delaware", postalCode: "19810", country: "US" },
        roster: [
          person(0, { firstName: "Pat", lastName: "Sample", isPrimary: true, kind: "adult", phone: "3025550101", email: "pat.sample@example.com" }),
          person(1, { firstName: "Jo", lastName: "Sample", kind: "adult", phone: "3025550102" }),
          person(2, { firstName: "Ari", lastName: "Sample", kind: "child", age: 12 }),
          person(3, { firstName: "Bea", lastName: "Sample", kind: "child", age: 11 }),
          person(4, { firstName: "Kim", lastName: "Helper", kind: "babysitter" })
        ],
        members: [
          { firstName: "Pat", lastName: "Sample", kind: "adult", age: null },
          { firstName: "Jo", lastName: "Sample", kind: "adult", age: null },
          { firstName: "Ari", lastName: "Sample", kind: "child", age: 12 },
          { firstName: "Bea", lastName: "Sample", kind: "child", age: 11 },
          { firstName: "Kim", lastName: "Helper", kind: "babysitter", age: null }
        ],
        payment: {
          checkoutId: `GC27-${id.slice(0, 8).toUpperCase()}`,
          amountCents: 0,
          totalCents: 90_200,
          installments: []
        },
        paymentMode: "highlevel_test",
        schedule: [{ date: "2026-12-30", amountCents: 90_200 }],
        registrationReceipt: {
          subject: "2027 Test Club registration",
          body:
            'Your membership for the 2027 season is "New member, trial year". It covers 2 adults, 2 children and 1 babysitter. ' +
            "The total is $902.00. We have not confirmed a payment yet."
        },
        memberPasses: [],
        guestPasses: [],
        guestPrices: { adult: 1000, child: 500 },
        guestPurchaseEnabled: false
      });
      expect(await prisma.personPass.count()).toBe(0);
    });

    it("shows the payment and everyone's pass once the payment is confirmed", async () => {
      const { id, persons } = await register();
      const token = await getToken(id);
      await pay(id);

      const { body } = await readMember(token).expect(200);
      expect(body.payment).toMatchObject({ amountCents: 90_200, totalCents: 90_200 });
      expect(body.registrationReceipt.body).toMatch(/You paid \$902\.00 on December 30, 2026\.$/);
      const code = expect.stringMatching(/^SM1\.[A-Za-z0-9_-]{32}$/);
      expect(body.memberPasses).toEqual(
        [
          { name: "Pat Sample", kind: "adult" },
          { name: "Jo Sample", kind: "adult" },
          { name: "Ari Sample", kind: "child" },
          { name: "Bea Sample", kind: "child" },
          { name: "Kim Helper", kind: "babysitter" }
        ].map((pass, index) => ({
          id: persons[index]!.id,
          ...pass,
          code
        }))
      );
      expect((await readMember(token)).body.memberPasses).toEqual(body.memberPasses);
    });

    it("never shows passes for a household that is not active, even one that was", async () => {
      const { id } = await register();
      const token = await getToken(id);
      await pay(id);
      await readMember(token).expect(200);
      await prisma.membership.update({ where: { id }, data: { status: "SUSPENDED" } });
      expect((await readMember(token).expect(200)).body.memberPasses).toEqual([]);
    });

    it("never holds a GoHighLevel id, a review reason, a staff name, an internal id or a token", async () => {
      const { id, persons } = await register(clubId, { "Calculated Total": "999.00" });
      const token = await getToken(id);
      const { paymentData } = await prisma.membership.findUniqueOrThrow({ where: { id } });
      const { reviewReasons, eventId } = paymentData as { reviewReasons: string[]; eventId: string };
      expect(reviewReasons).toContain("price_mismatch");
      await prisma.membership.update({ where: { id }, data: { status: "ACTIVE" } });
      await prisma.membershipPayment.create({
        data: {
          clubId,
          membershipId: id,
          provider: "ghl",
          transactionId: "SAMPLEtransaction0001",
          chargeId: "pi_SAMPLE0003",
          amountCents: 90_200,
          currency: "usd",
          liveMode: false,
          paidAt: SUBMITTED_AT,
          source: "manual",
          confirmedByStaffId: adminId
        }
      });

      const answer = (await readMember(token).expect(200)).text;
      const hidden = [id, clubId, eventId, adminId, "Amy Admin", token, "SAMPLE", "pi_", "needs_review", "SMH1", ...reviewReasons];
      expect(persons[0]!.ghlContactId).toContain("SAMPLE");
      for (const detail of hidden) expect(answer).not.toContain(detail);
    });

    it("leaves out the address without a street, and people who left", async () => {
      const { id, persons } = await register(clubId, { address1: "" });
      const token = await getToken(id);
      await prisma.person.update({ where: { id: persons[4]!.id }, data: { status: "INACTIVE" } });
      const { body } = await readMember(token).expect(200);
      expect(body).not.toHaveProperty("address");
      expect(body.roster).toHaveLength(4);
      expect(body.members).toHaveLength(4);
      // Kim, who left, was the only babysitter.
      expect(body.registrationReceipt.body).toContain("It covers 2 adults and 2 children.");
    });

    it("says the same kind of everyone as the dashboard, also for a child of 19", async () => {
      const { id } = await register(clubId, {
        "Membership Members":
          "Adult 1: Pat Sample (paying)\nAdult 2: Jo Sample, 3025550102\nChild 1: Ari Sample, age 19\nChild 2: Bea Sample, age 11\nBabysitter: Kim Helper"
      });
      await prisma.membership.update({ where: { id }, data: { status: "ACTIVE" } });
      const { body } = await readMember(await getToken(id)).expect(200);

      const kinds = ["adult", "adult", "child", "child", "babysitter"];
      const kindsOf = (people: { kind: string }[]) => people.map(({ kind }) => kind);
      expect(body.roster[2]).toMatchObject({ firstName: "Ari", age: 19, kind: "child" });
      expect(kindsOf(body.roster)).toEqual(kinds);
      expect(kindsOf(body.members)).toEqual(kinds);
      expect(kindsOf(body.memberPasses)).toEqual(kinds);
      const dashboard = await send("get", `/admin/memberships/${id}/passes`, adminToken).expect(200);
      expect(kindsOf(dashboard.body.data)).toEqual(kinds);
    });

    it("keeps the dashboard's own word for a household from elsewhere", async () => {
      const { id } = await register();
      const token = await getToken(id);
      // Only registered households get a link, so this one is turned into another kind afterwards.
      await prisma.membership.update({ where: { id }, data: { source: "ghl_signup" } });
      const { body } = await readMember(token).expect(200);
      expect(body.roster.map(({ kind }: { kind: string }) => kind)).toEqual([
        "self",
        "family_member",
        "family_member",
        "family_member",
        "babysitter"
      ]);
    });

    it("says live unless the mode is exactly test, and has usual guest prices without settings", async () => {
      const { id } = await register();
      const token = await getToken(id);
      await prisma.clubSettings.deleteMany();
      for (const setting of ["live", "", "TEST"]) {
        vi.stubEnv("GHL_PAYMENT_MODE", setting);
        const { body } = await readMember(token).expect(200);
        expect(body.paymentMode).toBe("live");
        expect(body.guestPrices).toEqual({ adult: 1000, child: 500 });
      }
    });

    it("shows the club's own guest prices", async () => {
      const { id } = await register();
      await prisma.clubSettings.update({ where: { clubId }, data: { guestPassAdultCents: 1500, guestPassChildCents: 700 } });
      expect((await readMember(await getToken(id))).body.guestPrices).toEqual({ adult: 1500, child: 700 });
    });
  });

  describe("who may come in", () => {
    it("gives every link that does not work one and the same 401", async () => {
      const { id } = await register();
      const replaced = await getToken(id);
      await replaceLink(id).expect(200);

      const other = await seedOtherClub();
      const theirs = await register(other.id);
      const switchedOff = await getToken(theirs.id, other.adminToken);
      await readMember(switchedOff).expect(200);
      await prisma.club.update({ where: { id: other.id }, data: { isActive: false } });

      // A link row that says one club but leads into another club's household.
      const crossed = createLinkToken();
      await prisma.householdLink.update({
        where: { membershipId: theirs.id },
        data: { clubId, tokenHash: hashLinkToken(crossed) }
      });
      await prisma.club.update({ where: { id: other.id }, data: { isActive: true } });

      for (const token of [createLinkToken(), replaced, switchedOff, crossed, "hello", adminToken, null]) {
        const refused = await readMember(token);
        expect(refused.status).toBe(401);
        expect(refused.body).toEqual(NOT_RECOGNIZED);
        expect(refused.headers["cache-control"]).toBe("no-store");
      }
    });

    it("refuses the link of a club that is switched off", async () => {
      const { id } = await register();
      const token = await getToken(id);
      await prisma.club.update({ where: { id: clubId }, data: { isActive: false } });
      expect((await readMember(token).expect(401)).body).toEqual(NOT_RECOGNIZED);
      await editAddress(token, ADDRESS).expect(401);
    });

    it("does not open any staff page with a family's link", async () => {
      const { id } = await register();
      const token = await getToken(id);
      for (const path of ["/admin/edits", "/dashboard/summary", linkPath(id)]) await send("get", path, token).expect(401);
    });

    it("counts only failures, for each address apart", async () => {
      const { id } = await register();
      const token = await getToken(id);
      for (let count = 0; count < 3; count += 1) await readMember(token).expect(200);

      const misses = await Promise.all(Array.from({ length: 30 }, () => readMember("wrong")));
      expect(misses.every(({ status }) => status === 401)).toBe(true);
      const limited = await readMember("wrong").expect(429);
      expect(limited.body.error.code).toBe("TOO_MANY_ATTEMPTS");
      expect(limited.headers["cache-control"]).toBe("no-store");
      await readMember(token).set("X-Forwarded-For", "203.0.113.9").expect(200);
    });

    it("lets no browser keep the answer to an unreadable body", async () => {
      const response = await request(app)
        .patch("/api/v1/member/household/address")
        .set("Content-Type", "application/json")
        .send("{");
      expect(response.status).toBe(400);
      expect(response.headers["cache-control"]).toBe("no-store");
    });
  });

  describe("changing the household", () => {
    it("saves a person's name and phone, logged as the family's change", async () => {
      const { id, persons } = await register();
      const token = await getToken(id);
      const response = await editPerson(token, persons[1]!.id, { firstName: " Joanna ", lastName: "Sample", phone: "+1 (302) 555-0199" });
      expect(response.status).toBe(204);
      expect(response.headers["cache-control"]).toBe("no-store");

      expect((await readMember(token)).body.roster[1]).toMatchObject({ firstName: "Joanna", phone: "3025550199" });
      expect(await prisma.memberEditLog.findMany()).toEqual([
        expect.objectContaining({
          clubId,
          changedBy: "family",
          staffId: null,
          targetType: "person",
          personId: persons[1]!.id,
          membershipId: id,
          targetLabel: "Joanna Sample",
          changes: { firstName: { from: "Jo", to: "Joanna" }, phone: { from: "3025550102", to: "3025550199" } }
        })
      ]);
    });

    it("clears the phone when it is left out, and logs nothing when nothing changed", async () => {
      const { id, persons } = await register();
      const token = await getToken(id);
      const names = { firstName: "Jo", lastName: "Sample" };
      await editPerson(token, persons[1]!.id, names).expect(204);
      expect((await prisma.person.findUniqueOrThrow({ where: { id: persons[1]!.id } })).phone).toBeNull();
      await editPerson(token, persons[1]!.id, names).expect(204);
      expect(await prisma.memberEditLog.count()).toBe(1);
    });

    it("changes nothing but the name and phone, whatever else is sent", async () => {
      const { id, persons } = await register();
      const { updatedAt: _before, ...before } = persons[1]!;
      await editPerson(await getToken(id), before.id, {
        firstName: "Joanna", lastName: "Sample", phone: "3025550102", email: "new@example.com", isPrimary: true, age: 5, membershipId: "x"
      }).expect(204);
      const { updatedAt: _after, ...after } = await prisma.person.findUniqueOrThrow({ where: { id: before.id } });
      expect(after).toEqual({ ...before, firstName: "Joanna" });
    });

    it("saves the address, logged as the family's change", async () => {
      const { id } = await register();
      const token = await getToken(id);
      await editAddress(token, ADDRESS).expect(204);
      expect((await readMember(token)).body.address).toEqual(ADDRESS);
      expect(await prisma.memberEditLog.findFirstOrThrow()).toMatchObject({
        changedBy: "family",
        staffId: null,
        targetType: "membership_address",
        membershipId: id,
        targetLabel: "Sample household",
        changes: { addressStreet: { from: "100 Example Street", to: "5 New Lane" } }
      });
    });

    it("cannot read or change a person of another household, or one who left", async () => {
      const mine = await register();
      const neighbors = await register(clubId, { contact_id: "SAMPLEcontactId00002", email: "neighbor@example.com" });
      const other = await seedOtherClub();
      const elsewhere = await register(other.id);
      await prisma.person.update({ where: { id: mine.persons[4]!.id }, data: { status: "INACTIVE" } });
      const token = await getToken(mine.id);

      const answer = (await readMember(token)).text;
      for (const { persons } of [neighbors, elsewhere]) for (const { id } of persons) expect(answer).not.toContain(id);
      const targets = [neighbors.persons[1]!.id, elsewhere.persons[1]!.id, mine.persons[4]!.id, "unknown"];
      for (const id of targets) {
        const refused = await editPerson(token, id, { firstName: "Changed", lastName: "Name" }).expect(404);
        expect(refused.body.error.code).toBe("PERSON_NOT_FOUND");
      }
      expect(await prisma.person.count({ where: { firstName: "Changed" } })).toBe(0);
      expect(await prisma.memberEditLog.count()).toBe(0);
    });

    it.each([
      {},
      { firstName: "", lastName: "Sample" },
      { firstName: "Jo", lastName: "   " },
      { firstName: "x".repeat(81), lastName: "Sample" },
      { firstName: "Jo", lastName: "Sample", phone: "555-0199" },
      { firstName: "Jo", lastName: "Sample", phone: "+44 20 7946 0958" },
      { firstName: "Jo", lastName: "Sample", phone: 3025550199 }
    ])("refuses the person details %o", async (body) => {
      const { id, persons } = await register();
      await editPerson(await getToken(id), persons[1]!.id, body).expect(400);
      expect(await prisma.memberEditLog.count()).toBe(0);
    });

    it("refuses an address with a part missing or too long", async () => {
      const { id } = await register();
      const token = await getToken(id);
      for (const change of [{ street: "" }, { city: undefined }, { state: 5 }, { country: "x".repeat(161) }]) {
        await editAddress(token, { ...ADDRESS, ...change }).expect(400);
      }
      await editAddress(token, { ...ADDRESS, street: "x".repeat(160) }).expect(204);
    });

    it("shows the family's change to an admin, and does not count it as staff work", async () => {
      const { id } = await register();
      await editAddress(await getToken(id), ADDRESS).expect(204);
      await replaceLink(id).expect(200);

      const edits = (await send("get", "/admin/edits", adminToken).expect(200)).body.events;
      expect(edits).toEqual([
        expect.objectContaining({ changedBy: "staff", staff: { id: adminId, name: "Amy Admin" } }),
        expect.objectContaining({ changedBy: "family", staff: null, targetType: "membership_address" })
      ]);
      const filtered = (await send("get", `/admin/edits?staffId=${adminId}`, adminToken).expect(200)).body.events;
      expect(filtered).toHaveLength(1);
      const report = await send("get", "/reports/summary?range=today", adminToken).expect(200);
      expect(report.body.staffActivity).toEqual([expect.objectContaining({ staffId: adminId, edits: 1 })]);
    });
  });

  it("says that guest passes are not on sale yet", async () => {
    const { id } = await register();
    const refused = await send("post", "/member/guest-pass", await getToken(id), { name: "Guest" }).expect(409);
    expect(refused.body.error.code).toBe("GUEST_PASSES_NOT_OPEN");
  });

  describe("the link, for the office", () => {
    it("is made with the household, and is the same each time it is copied", async () => {
      const { id, householdLink } = await register();
      expect(householdLink).not.toBeNull();
      const copied = await copyLink(id).expect(200);
      expect(copied.headers["cache-control"]).toBe("no-store");
      const token = tokenIn(copied);
      expect(hashLinkToken(token)).toBe(householdLink!.tokenHash);
      expect(await getToken(id)).toBe(token);
      expect(await prisma.memberEditLog.count()).toBe(0);
    });

    it("is made once on first need for a household that has none", async () => {
      const { id } = await register();
      await prisma.householdLink.deleteMany();
      const tokens = await Promise.all(Array.from({ length: 5 }, () => getToken(id)));
      expect(new Set(tokens).size).toBe(1);
      await readMember(tokens[0]!).expect(200);
    });

    it("stops the old link at once when it is replaced, and logs who did it", async () => {
      const { id } = await register();
      const old = await getToken(id);
      const replaced = await replaceLink(id).expect(200);
      expect(replaced.headers["cache-control"]).toBe("no-store");
      const token = tokenIn(replaced);

      await readMember(old).expect(401);
      await readMember(token).expect(200);
      expect(await getToken(id)).toBe(token);
      expect((await prisma.householdLink.findUniqueOrThrow({ where: { membershipId: id } })).replacedAt).not.toBeNull();
      expect(await prisma.memberEditLog.findMany()).toEqual([
        expect.objectContaining({
          changedBy: "staff",
          staffId: adminId,
          targetType: "household_link_replace",
          membershipId: id,
          targetLabel: "Pat Sample",
          changes: { memberSiteLink: { from: "Old link", to: "New link" } }
        })
      ]);
    });

    it("is refused to pool staff, other clubs and nobody, and to households from elsewhere", async () => {
      const { id, householdLink } = await register();
      const other = await seedOtherClub();
      const older = await prisma.membership.create({ data: { clubId, source: "ghl_signup" } });
      for (const ask of [copyLink, replaceLink]) {
        const refused = await ask(id, staffToken).expect(403);
        expect(refused.body.error.code).toBe("ADMIN_REQUIRED");
        expect(refused.text).not.toContain("SMH1.");
        await ask(id, null).expect(401);
        await ask(id, other.adminToken).expect(404);
        await ask(older.id).expect(404);
      }
      expect(await prisma.householdLink.findMany()).toEqual([householdLink]);
      expect(await prisma.memberEditLog.count()).toBe(0);
    });

    it("keeps the old link when the member site's address is not set", async () => {
      const { id } = await register();
      const token = await getToken(id);
      vi.stubEnv("MEMBER_SITE_URL", "");
      vi.stubEnv("DASHBOARD_URL", "");
      for (const ask of [copyLink, replaceLink]) {
        expect((await ask(id).expect(503)).body.error.code).toBe("MEMBER_SITE_NOT_CONFIGURED");
      }
      await readMember(token).expect(200);
    });
  });

  describe("without a usable encryption key", () => {
    it.each(["", "not-a-key"])("keeps the registration and makes its link later when the key is %o", async (key) => {
      const usable = process.env.INTEGRATION_ENCRYPTION_KEY!;
      vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", key);
      const { id, persons, householdLink } = await register();
      expect(persons).toHaveLength(5);
      expect(householdLink).toBeNull();
      expect(await prisma.webhookEvent.findFirstOrThrow()).toMatchObject({ status: "PROCESSED", errorMessage: null });
      for (const ask of [copyLink, replaceLink]) {
        expect((await ask(id).expect(503)).body.error.code).toBe("INTEGRATIONS_NOT_CONFIGURED");
      }

      vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", usable);
      await readMember(await getToken(id)).expect(200);
    });

    it.each(["", "not-a-key", randomBytes(32).toString("base64")])("answers 503 when a family's passes cannot be read", async (key) => {
      const { id } = await register();
      const token = await getToken(id);
      await pay(id);
      await readMember(token).expect(200);
      vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", key);
      const response = await readMember(token).expect(503);
      expect(response.body.error.code).toBe("PASSES_UNAVAILABLE");
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.text).not.toMatch(/Venderly|encryption/);
    });

    it("can replace a link that was sealed with another key", async () => {
      const { id } = await register();
      vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
      expect((await copyLink(id).expect(409)).body.error.code).toBe("HOUSEHOLD_LINK_UNREADABLE");
      await readMember(tokenIn(await replaceLink(id).expect(200))).expect(200);
    });
  });

  it("lets the database refuse a log row that mixes up who made the change", async () => {
    const row = { clubId, targetType: "person", targetLabel: "x", changes: {} };
    const save = (who: { changedBy?: string; staffId?: string }) => prisma.memberEditLog.create({ data: { ...row, ...who } });
    const refused = /member_edit_logs_changed_by_check/;
    await expect(save({ changedBy: CHANGED_BY.family, staffId: adminId })).rejects.toThrow(refused);
    await expect(save({ changedBy: CHANGED_BY.staff })).rejects.toThrow(refused);
    await expect(save({})).rejects.toThrow(refused);
    await expect(save({ changedBy: "someone", staffId: adminId })).rejects.toThrow(refused);
    await save({ staffId: adminId });
    await save({ changedBy: CHANGED_BY.family });
    expect(await prisma.memberEditLog.count()).toBe(2);
  });
});

it("does not exist in demo mode", async () => {
  await request(createApp("demo")).get("/api/v1/member").expect(404);
});

afterAll(() => prisma.$disconnect());
