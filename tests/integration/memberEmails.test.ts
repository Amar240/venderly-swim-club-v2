import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sesSendMock = vi.hoisted(() => vi.fn());
vi.mock("@aws-sdk/client-sesv2", () => ({
  SESv2Client: class {
    public send = sesSendMock;
  },
  SendEmailCommand: class {
    public constructor(public input: unknown) {}
  }
}));

import { createApp } from "../../src/app";
import { runPaymentConfirmationJob } from "../../src/lib/paymentConfirmationJob";
import { prisma } from "../../src/lib/prisma";
import { sealSecret } from "../../src/lib/secretBox";
import { signStaffToken } from "../../src/lib/staffTokens";
import { sendRequestedLinks, sendWelcomeEmailInBackground } from "../../src/services/memberEmails";
import { confirmPayment } from "../../src/services/paymentConfirmation";
import { payment, sampleTransactions } from "../helpers/paymentSample";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedStaff } from "../helpers/seed";
import { waitFor } from "../helpers/waitFor";

const SITE = "https://members.example.com";
const CONTACT_ID = "SAMPLEcontactId00001";
const SUBMITTED_AT = new Date("2026-12-31T03:40:30Z");
const PAYER = "pat.sample@example.com";
const CONTACT_EMAIL = "office@example.com";
type SentEmail = { type: string; contactId: string; subject: string; html: string };

describe.each(["full", "pilot"])("Emails to families in %s mode (integration)", (mode) => {
  const app = createApp(mode);
  const fetchMock = vi.fn<typeof globalThis.fetch>();
  let clubId: string;
  let adminToken: string;
  let staffToken: string;
  let venderlyToken: string;
  let logs: string[];
  let emails: SentEmail[];
  let transactions: unknown[];
  let answerEmail: () => Promise<Response>;

  const accept = () => Promise.resolve(new Response(JSON.stringify({ conversationId: "c-1", messageId: "message-1" }), { status: 201 }));
  const refuseWith = (status: number) => () => Promise.resolve(new Response("{}", { status }));

  const connect = (club: string) =>
    prisma.clubIntegration.create({
      data: {
        ...sealSecret("pit-token-for-tests-ab12", { clubId: club, provider: "ghl" }),
        clubId: club,
        provider: "ghl",
        tokenLast4: "ab12",
        setByStaffId: "staff",
        setAt: new Date()
      }
    });
  const createHousehold = async (
    changes: Partial<Prisma.MembershipUncheckedCreateInput> = {},
    { email = PAYER, paymentData = {} }: { email?: string; paymentData?: Prisma.InputJsonObject } = {}
  ) => {
    const membership = await prisma.membership.create({
      data: {
        clubId,
        ghlContactId: CONTACT_ID,
        seasonYear: 2027,
        source: "ghl_registration",
        status: "INACTIVE",
        paymentStatus: "awaiting_payment",
        submittedAt: SUBMITTED_AT,
        ...changes,
        paymentData: { dueTodayCents: 90_200, formTotalCents: 90_200, reviewReasons: [], ...paymentData }
      }
    });
    await prisma.person.create({
      data: { clubId: membership.clubId, membershipId: membership.id, firstName: "Pat", lastName: "Sample", email, isPrimary: true }
    });
    return membership.id;
  };
  let contacts = 0;
  const createActive = (changes: Partial<Prisma.MembershipUncheckedCreateInput> = {}, options = {}) =>
    createHousehold({ status: "ACTIVE", paymentStatus: "paid", ghlContactId: `contact-${(contacts += 1)}`, ...changes }, options);

  const rows = (membershipId?: string) =>
    prisma.memberEmail.findMany({ where: { membershipId }, orderBy: { createdAt: "asc" } });
  const waitForRow = (match: object) =>
    waitFor(async () => expect(await rows()).toEqual([expect.objectContaining(match)]));
  /** Moves every try into the past, as if the job's next run had come. */
  const passTime = async (minutes = 10) => {
    for (const { id, createdAt } of await rows()) {
      await prisma.memberEmail.update({ where: { id }, data: { createdAt: new Date(createdAt.getTime() - minutes * 60_000) } });
    }
  };
  const send = (method: "get" | "post" | "put", path: string, token: string, body?: object) =>
    request(app)[method](`/api/v1${path}`).set("Authorization", `Bearer ${token}`).send(body);
  const settle = (id: string, body: object = {}) =>
    send("post", `/admin/registrations/${id}/resolve`, adminToken, { note: "Called the family.", ...body }).expect(200);
  const sendAgain = (id: string, token = adminToken) => send("post", `/admin/memberships/${id}/welcome-email`, token);
  const readProgress = async () =>
    (await send("get", `/platform/clubs/${clubId}/welcome-emails`, venderlyToken).expect(200)).body.data;
  const start = () => send("post", `/platform/clubs/${clubId}/welcome-emails/start`, venderlyToken);
  const recover = (body: object) => request(app).post("/api/v1/member/recover").send(body);

  beforeEach(async () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    vi.stubEnv("GHL_PAYMENT_MODE", "test");
    vi.stubEnv("MEMBER_SITE_URL", SITE);
    vi.stubGlobal("fetch", fetchMock);
    sesSendMock.mockReset().mockResolvedValue({});
    emails = [];
    transactions = sampleTransactions();
    answerEmail = accept;
    fetchMock.mockReset().mockImplementation((url, init) => {
      if (!String(url).endsWith("/conversations/messages")) {
        return Promise.resolve(new Response(JSON.stringify({ data: transactions })));
      }
      emails.push(JSON.parse(String(init?.body)) as SentEmail);
      return answerEmail();
    });
    logs = [];
    for (const method of ["log", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((line: unknown) => void logs.push(String(line)));
    }
    await resetDb();
    clubId = (await seedClub()).id;
    await prisma.club.update({ where: { id: clubId }, data: { name: "Graylyn Crest Swim Club", contactEmail: CONTACT_EMAIL } });
    await connect(clubId);
    adminToken = loginToken(await seedStaff({ clubId, role: "ADMIN" }));
    staffToken = loginToken(await seedStaff({ clubId }));
    const venderly = await seedStaff({ clubId, role: "ADMIN" });
    const platformAdmin = await prisma.staff.update({ where: { id: venderly.id }, data: { isPlatformAdmin: true, accountPasswordHash: "set" } });
    venderlyToken = signStaffToken(platformAdmin, { platformAdmin: true, amr: "password+email_code" }).token;
  });

  afterEach(async () => {
    const kept = [...logs, JSON.stringify([await rows(), await prisma.platformAuditLog.findMany()])].join("\n");
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    expect(kept).not.toMatch(/SMH1|my-graylyn#|[\w.]+@example\.com/);
    expect(logs.join("\n")).not.toContain("message-1");
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("the welcome email", () => {
    const expectOneWelcome = async (id: string) => {
      await waitForRow({ membershipId: id, clubId, kind: "welcome", via: "ghl", status: "sent", error: null, messageId: "message-1" });
      await sendWelcomeEmailInBackground(id);
      await passTime();
      await runPaymentConfirmationJob();
      expect(emails).toHaveLength(1);
    };

    it("goes out once when the payment is confirmed by itself", async () => {
      const id = await createHousehold();
      expect(await confirmPayment(id, "auto")).toBe("confirmed");
      await expectOneWelcome(id);

      const [email] = emails;
      expect(email).toEqual({
        type: "Email",
        contactId: CONTACT_ID,
        subject: "Welcome to Graylyn Crest Swim Club: your My Graylyn link",
        html: expect.stringContaining("Hi Pat,")
      });
      expect(email!.html).toContain(`GC27-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`);
      expect(email!.html).toContain(CONTACT_EMAIL);
      const [, token] = /my-graylyn#(SMH1\.[\w-]+)"/.exec(email!.html) ?? [];
      await request(app).get("/api/v1/member").set("Authorization", `Bearer ${token}`).expect(200);
    });

    it("goes out once when a review is settled, and not before", async () => {
      const id = await createHousehold({ paymentStatus: "needs_review" }, { paymentData: { reviewReasons: ["price_mismatch"] } });
      expect(await confirmPayment(id, "auto")).toBe("confirmed");
      await sendWelcomeEmailInBackground(id);
      expect(await rows()).toEqual([]);

      await settle(id);
      await expectOneWelcome(id);
    });

    it("goes out once when an admin accepts a payment", async () => {
      transactions = [payment({ amount: 700 })];
      const id = await createHousehold();
      await confirmPayment(id, "auto");
      await settle(id, { acceptPayment: true });
      await expectOneWelcome(id);
    });

    it("is sent once when several servers try at the same moment", async () => {
      const id = await createActive();
      await Promise.all([1, 2, 3, 4].map(() => sendWelcomeEmailInBackground(id)));
      expect(emails).toHaveLength(1);
      expect(await rows()).toHaveLength(1);
    });

    it("does not surprise a household that was active already when its review is settled", async () => {
      const id = await createActive({ paymentStatus: "needs_review" }, { paymentData: { confirmedPayment: { transactionId: "t-1" } } });
      await settle(id);
      await runPaymentConfirmationJob();
      expect(await rows()).toEqual([]);
    });

    it("does not hold up the confirmation while GoHighLevel is slow", async () => {
      let finish: () => void = () => undefined;
      answerEmail = () => new Promise((resolve) => (finish = () => void accept().then(resolve)));
      const id = await createHousehold();

      expect(await confirmPayment(id, "auto")).toBe("confirmed");
      expect(await prisma.membership.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "ACTIVE" });
      await waitForRow({ status: "failed", error: "not_finished" });
      await waitFor(async () => expect(emails).toHaveLength(1));
      finish();
      await waitForRow({ status: "sent", error: null });
    });

    it.each([
      [401, "unauthorized"],
      [403, "missing_scope"],
      [422, "bad_response"],
      [500, "unavailable"]
    ])("leaves the household active after a %i, and tries 3 times in all", async (status, error) => {
      answerEmail = refuseWith(status);
      const id = await createHousehold();
      await confirmPayment(id, "auto");
      await waitForRow({ status: "failed", error, messageId: null });
      expect(await prisma.membership.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "ACTIVE", paymentStatus: "paid" });

      await runPaymentConfirmationJob();
      expect(emails).toHaveLength(1);
      for (let run = 0; run < 4; run += 1) {
        await passTime();
        await runPaymentConfirmationJob();
      }
      expect(emails).toHaveLength(3);
      expect((await rows()).map((row) => row.error)).toEqual([error, error, error]);
      expect(await readProgress()).toMatchObject({ waiting: 0, due: 0, stopped: 1, lastError: error });
    });

    it("gets through on a later try, also after a timeout or a restart", async () => {
      answerEmail = () => Promise.reject(new DOMException("Timed out", "TimeoutError"));
      const id = await createActive();
      await sendWelcomeEmailInBackground(id);
      await prisma.memberEmail.updateMany({ data: { error: "not_finished" } });
      answerEmail = accept;

      await runPaymentConfirmationJob();
      expect(emails).toHaveLength(1);
      await passTime();
      await runPaymentConfirmationJob();
      expect((await rows(id)).map(({ status }) => status)).toEqual(["failed", "sent"]);
    });

    it("records why nothing could be sent when the club or the server is not set up", async () => {
      const id = await createActive();
      await prisma.clubIntegration.deleteMany();
      await sendWelcomeEmailInBackground(id);
      vi.stubEnv("MEMBER_SITE_URL", "");
      await sendWelcomeEmailInBackground(id);
      expect((await rows()).map(({ error }) => error)).toEqual(["not_connected", "not_configured"]);
      expect(emails).toEqual([]);
    });

    it("goes through the existing mailer when the server says so", async () => {
      vi.stubEnv("MEMBER_EMAIL_VIA", "ses");
      vi.stubEnv("SES_FROM_ADDRESS", "noreply@example.com");
      await sendWelcomeEmailInBackground(await createActive());
      expect(emails).toEqual([]);
      expect(sesSendMock.mock.calls[0]?.[0]).toMatchObject({ input: { Destination: { ToAddresses: [PAYER] } } });
      await waitForRow({ via: "ses", status: "sent", messageId: null });

      sesSendMock.mockRejectedValue(new Error(`${PAYER} is not verified`));
      await sendWelcomeEmailInBackground(await createActive());
      expect((await rows()).at(-1)).toMatchObject({ status: "failed", error: "email_service_failed" });
    });
  });

  describe("households that were active before", () => {
    it("get nothing until a Venderly admin presses the button, and then each gets one", async () => {
      await createActive();
      await createActive();
      await createActive({ status: "INACTIVE" });
      await createActive({ source: "ghl_signup" });
      await runPaymentConfirmationJob();
      expect(emails).toEqual([]);
      expect(await readProgress()).toEqual({
        contactEmail: CONTACT_EMAIL,
        isStarted: false,
        waiting: 2,
        stopped: 0,
        due: 0,
        lastError: null,
        isTestMode: true
      });

      expect((await start().expect(200)).body.data).toMatchObject({ waiting: 0, due: 2 });
      await runPaymentConfirmationJob();
      await passTime();
      await runPaymentConfirmationJob();
      expect(emails).toHaveLength(2);
      expect(await readProgress()).toMatchObject({ waiting: 0, due: 0, stopped: 0 });
      expect(await prisma.platformAuditLog.findMany()).toEqual([
        expect.objectContaining({ action: "club.welcome_emails.started", targetId: clubId, metadata: { waiting: 2, stopped: 0 } })
      ]);
    });

    it("can be started for a new club, whose timed job then also finds a household that a restart left out", async () => {
      expect((await start().expect(200)).body.data).toMatchObject({ isStarted: true, waiting: 0, due: 0 });
      // Active without any try: the server stopped between the payment and the email.
      const id = await createActive();
      await runPaymentConfirmationJob();
      expect(await rows()).toEqual([expect.objectContaining({ membershipId: id, status: "sent" })]);
    });

    it("get their tries back when the button is pressed after the cause was fixed", async () => {
      answerEmail = refuseWith(401);
      const id = await createActive();
      for (let run = 0; run < 3; run += 1) {
        await sendWelcomeEmailInBackground(id);
        await passTime();
      }
      answerEmail = accept;
      await sendWelcomeEmailInBackground(id);
      expect(emails).toHaveLength(3);

      await start().expect(200);
      await runPaymentConfirmationJob();
      expect((await rows(id)).at(-1)).toMatchObject({ status: "sent" });
      expect(await readProgress()).toMatchObject({ stopped: 0, lastError: null });
    });

    it("need the club's contact email first, which Venderly can set", async () => {
      await createActive();
      const setContact = (contactEmail: unknown) =>
        send("put", `/platform/clubs/${clubId}/contact-email`, venderlyToken, { contactEmail });
      expect((await setContact(null).expect(200)).body.data.contactEmail).toBeNull();
      expect((await start().expect(409)).body.error.code).toBe("CONTACT_EMAIL_NOT_SET");
      await setContact("not an address").expect(400);
      expect((await setContact("Office@Example.com").expect(200)).body.data.contactEmail).toBe(CONTACT_EMAIL);
      await start().expect(200);
    });

    it("are out of reach for club admins", async () => {
      await send("get", `/platform/clubs/${clubId}/welcome-emails`, adminToken).expect(403);
      await send("post", `/platform/clubs/${clubId}/welcome-emails/start`, adminToken).expect(403);
      await send("put", `/platform/clubs/${clubId}/contact-email`, adminToken, { contactEmail: null }).expect(403);
    });
  });

  describe("the member details", () => {
    const readDetails = async (membershipId: string) => {
      const { id } = await prisma.person.findFirstOrThrow({ where: { membershipId } });
      return (await send("get", `/members/${id}`, staffToken).expect(200)).body.member.membership.welcomeEmail;
    };

    it("show whether the email was sent, and let an admin send it again", async () => {
      const id = await createActive();
      expect(await readDetails(id)).toEqual({ state: "not_sent", sentAt: null, error: null, willTryAgain: false });

      await sendAgain(id).expect(200);
      const { body } = await sendAgain(id).expect(200);
      expect(body.data).toMatchObject({ state: "sent", sentAt: expect.any(String) });
      expect(await readDetails(id)).toEqual(body.data);
      expect(emails).toHaveLength(2);

      answerEmail = refuseWith(403);
      expect((await sendAgain(id).expect(200)).body.data).toMatchObject({ state: "failed", error: "missing_scope", willTryAgain: false });
    });

    it("have nothing to say about a household from elsewhere", async () => {
      expect(await readDetails(await createActive({ source: "ghl_signup" }))).toBeNull();
    });

    it("refuse pool staff, another club, an inactive household and an email that is being sent", async () => {
      const other = await prisma.club.create({ data: { name: "Other", slug: "other" } });
      const id = await createActive();
      await sendAgain(id, staffToken).expect(403);
      await sendAgain(await createActive({ clubId: other.id })).expect(404);
      expect((await sendAgain(await createActive({ status: "INACTIVE" })).expect(409)).body.error.code).toBe("MEMBERSHIP_NOT_ACTIVE");
      await prisma.memberEmail.create({
        data: { clubId, membershipId: id, kind: "welcome", via: "ghl", status: "failed", error: "not_finished" }
      });
      expect((await sendAgain(id).expect(409)).body.error.code).toBe("WELCOME_EMAIL_BEING_SENT");
      expect(emails).toEqual([]);
    });
  });

  describe("asking for the link again", () => {
    const ask = (email: string, ip = "203.0.113.1") => sendRequestedLinks(email, ip);

    it("answers the same for known, unknown and unreadable emails, and sends only to the known one", async () => {
      const id = await createActive();
      const answers = [];
      for (const body of [{ email: ` ${PAYER.toUpperCase()} ` }, { email: "nobody@example.com" }, { email: "nonsense" }, {}]) {
        const startedAt = Date.now();
        const { status, text, headers } = await recover(body);
        expect(Date.now() - startedAt).toBeGreaterThanOrEqual(390);
        answers.push({ status, text, cache: headers["cache-control"] });
      }
      expect(answers).toEqual(Array(4).fill({ status: 204, text: "", cache: "no-store" }));

      await waitForRow({ membershipId: id, kind: "link_requested", status: "sent" });
      expect(emails).toHaveLength(1);
      expect(emails[0]).toMatchObject({ subject: "Graylyn Crest Swim Club: your My Graylyn link", html: expect.stringContaining("#SMH1.") });
      // It does not count as the welcome email.
      expect(await readProgress()).toMatchObject({ waiting: 1 });
    });

    it("sends nothing when two households in the club share the email, or when only a similar one is saved", async () => {
      await createActive();
      await createActive();
      await createActive({}, { email: "axb@example.com" });
      await ask(PAYER);
      await ask("a_b@example.com");
      expect(await rows()).toEqual([]);
    });

    it("sends one link for each club the payer belongs to", async () => {
      const other = await prisma.club.create({ data: { name: "Other", slug: "other", ghlLocationId: "other-location" } });
      await connect(other.id);
      await createActive();
      await createActive({ clubId: other.id });
      await ask(PAYER);
      expect((await rows()).map((row) => row.clubId).sort()).toEqual([clubId, other.id].sort());
    });

    it("sends a household at most 3 a day, from whatever address it is asked", async () => {
      await createActive();
      for (let index = 0; index < 5; index += 1) await ask(PAYER, `203.0.113.${index}`);
      expect(emails).toHaveLength(3);
      const limit = await prisma.signInLimit.findFirstOrThrow({ where: { scope: "member_recover.household" } });
      expect(limit.resetsAt.getTime() - Date.now()).toBeGreaterThan(23 * 60 * 60_000);
    });

    it("listens to one address at most 10 times an hour, with the same answer after that", async () => {
      await createActive();
      for (let index = 0; index < 10; index += 1) await ask("nobody@example.com", "198.51.100.7");
      await ask(PAYER, "198.51.100.7");
      expect(emails).toEqual([]);
      const limit = await prisma.signInLimit.findFirstOrThrow({ where: { scope: "member_recover.ip" } });
      expect(limit.resetsAt.getTime() - Date.now()).toBeGreaterThan(55 * 60_000);

      const answer = await request(app).post("/api/v1/member/recover").set("X-Forwarded-For", "198.51.100.7").send({ email: PAYER });
      expect(answer.status).toBe(204);
      expect(emails).toEqual([]);
    });
  });
});
