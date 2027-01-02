import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import cron from "node-cron";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import { JOB_LOCKS } from "../../src/lib/jobLock";
import { runPaymentConfirmationJob, startPaymentConfirmationJob } from "../../src/lib/paymentConfirmationJob";
import { prisma } from "../../src/lib/prisma";
import { sealSecret } from "../../src/lib/secretBox";
import { confirmPayment } from "../../src/services/paymentConfirmation";
import { processRegistrationEvent } from "../../src/services/registrationIntake";
import { payment, PRIVATE_DETAILS, sampleTransactions } from "../helpers/paymentSample";
import { registrationDelivery } from "../helpers/registrationSample";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedPricing, seedStaff } from "../helpers/seed";
import { waitFor } from "../helpers/waitFor";

const CONTACT_ID = "SAMPLEcontactId00001";
const SUBMITTED_AT = new Date("2026-12-31T03:40:30Z");
const TOKEN = "pit-token-for-tests-ab12";
const minutesFromSubmission = (minutes: number) => new Date(SUBMITTED_AT.getTime() + minutes * 60_000).toISOString();

describe("Payment confirmation (integration)", () => {
  const apps = { full: createApp("full"), pilot: createApp("pilot"), demo: createApp("demo") };
  const fetchMock = vi.fn<typeof globalThis.fetch>();
  let clubId: string;
  let adminId: string;
  let adminToken: string;
  let staffToken: string;
  let logs: string[];

  const answerWith = (transactions: unknown[], status = 200) =>
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ data: transactions, totalCount: transactions.length }), { status }))
    );
  const connect = (club: string) =>
    prisma.clubIntegration.create({
      data: {
        ...sealSecret(TOKEN, { clubId: club, provider: "ghl" }),
        clubId: club,
        provider: "ghl",
        tokenLast4: "ab12",
        setByStaffId: "staff",
        setAt: new Date()
      }
    });
  const createHousehold = (
    changes: Partial<Prisma.MembershipUncheckedCreateInput> = {},
    paymentData: Prisma.InputJsonObject = {}
  ) =>
    prisma.membership.create({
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
  const read = (id: string) => prisma.membership.findUniqueOrThrow({ where: { id }, include: { payments: true } });
  const post = (path: string, body: object = {}, token = adminToken, app = apps.pilot) =>
    request(app).post(`/api/v1/admin/registrations/${path}`).set("Authorization", `Bearer ${token}`).send(body);
  const checkPayment = (id: string, token?: string, app?: (typeof apps)["pilot"]) => post(`${id}/check-payment`, {}, token, app);
  const settle = (id: string, body: object = {}) => post(`${id}/resolve`, { note: "Called the family.", ...body });

  beforeEach(async () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    vi.stubEnv("GHL_PAYMENT_MODE", "test");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    answerWith(sampleTransactions());
    logs = [];
    for (const method of ["log", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((line: unknown) => void logs.push(String(line)));
    }
    await resetDb();
    clubId = (await seedClub()).id;
    await connect(clubId);
    const admin = await seedStaff({ clubId, email: "amy@example.com", role: "ADMIN" });
    adminId = admin.id;
    adminToken = loginToken(admin);
    staffToken = loginToken(await seedStaff({ clubId, email: "desk@example.com", pin: "202658", role: "STAFF" }));
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    const saved = await Promise.all([
      prisma.membership.findMany(),
      prisma.membershipPayment.findMany(),
      prisma.person.findMany(),
      prisma.webhookEvent.findMany(),
      prisma.memberEditLog.findMany(),
      prisma.platformAuditLog.findMany()
    ]);
    const everything = [...logs, JSON.stringify(saved)].join("\n");
    for (const detail of [...PRIVATE_DETAILS, TOKEN]) expect(everything).not.toContain(detail);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("confirms the sample's $902 payment, ignores the earlier ones and makes the household active", async () => {
    const { id } = await createHousehold();

    expect(await confirmPayment(id, "auto")).toBe("confirmed");

    const membership = await read(id);
    expect(membership).toMatchObject({
      status: "ACTIVE",
      paymentStatus: "paid",
      paymentAmountCents: 90_200,
      externalOrderId: "SAMPLEtransaction0001",
      stripePaymentIntentId: "pi_SAMPLE0003",
      paymentData: {
        dueTodayCents: 90_200,
        confirmedPayment: {
          transactionId: "SAMPLEtransaction0001",
          amountCents: 90_200,
          paidAt: "2026-12-31T03:40:06.212Z"
        }
      }
    });
    expect(membership.payments).toEqual([
      {
        id: expect.any(String),
        clubId,
        membershipId: id,
        provider: "ghl",
        transactionId: "SAMPLEtransaction0001",
        amountCents: 90_200,
        currency: "usd",
        refundedCents: 0,
        liveMode: false,
        paidAt: new Date("2026-12-31T03:40:06.212Z"),
        chargeId: "pi_SAMPLE0003",
        submissionId: "00000000-0000-4000-8000-000000000002",
        source: "auto",
        confirmedByStaffId: null,
        createdAt: expect.any(Date)
      }
    ]);
    expect(await confirmPayment(id, "auto")).toBe("already_confirmed");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["live payments in test mode", "test", { liveMode: true }],
    ["test payments in live mode", "live", {}],
    ["test payments without the setting", undefined, {}],
    ["test payments with an odd setting", "TEST", {}],
    ["another contact's payment", "test", { contactId: "someoneElse123" }],
    ["a payment that is not from a form", "test", { entitySourceType: "invoice" }],
    ["another currency", "test", { currency: "cad" }],
    ["a payment 16 minutes before", "test", { createdAt: minutesFromSubmission(-16) }],
    ["a payment 11 minutes after", "test", { createdAt: minutesFromSubmission(11) }],
    ["a failed payment", "test", { status: "failed" }]
  ])("does not count %s", async (_case, mode, changes) => {
    vi.stubEnv("GHL_PAYMENT_MODE", mode);
    answerWith([payment(changes)]);
    const household = await createHousehold();

    expect(await confirmPayment(household.id, "auto")).toBe("not_found");
    expect(await read(household.id)).toEqual({ ...household, payments: [] });
  });

  it("counts a live payment in live mode, and one at each end of the window", async () => {
    vi.stubEnv("GHL_PAYMENT_MODE", "live");
    for (const [index, minutes] of [0, -15, 10].entries()) {
      answerWith([payment({ _id: `txn-${index}`, contactId: `contact-${index}`, liveMode: true, createdAt: minutesFromSubmission(minutes) })]);
      const { id } = await createHousehold({ ghlContactId: `contact-${index}` });
      expect(await confirmPayment(id, "auto")).toBe("confirmed");
    }
  });

  it("compares with the form's total when nothing says what was due today", async () => {
    const { id } = await createHousehold({}, { dueTodayCents: null });
    expect(await confirmPayment(id, "auto")).toBe("confirmed");
  });

  it.each([
    ["amount_differs", "payment_amount_differs", [payment({ amount: 700 })]],
    ["several_payments", "several_payments", [payment(), payment({ _id: "txn-2" })]],
    ["refunded", "payment_refunded", [payment({ amountRefunded: 100 })]],
    ["refunded", "payment_refunded", [payment({ amountRefunded: 902, status: "refunded" })]]
  ])("asks for a review when the outcome is %s, and never again once a person settled it", async (outcome, reason, found) => {
    answerWith(found);
    const { id } = await createHousehold();

    expect(await confirmPayment(id, "auto")).toBe(outcome);
    const flagged = await read(id);
    expect(flagged).toMatchObject({ status: "INACTIVE", paymentStatus: "needs_review", paymentAmountCents: 0, payments: [] });
    expect(flagged.paymentData).toEqual({
      dueTodayCents: 90_200,
      formTotalCents: 90_200,
      reviewReasons: [reason],
      ...(outcome === "amount_differs"
        ? { observedPayment: { transactionId: "SAMPLEtransaction0001", amountCents: 70_000, paidAt: "2026-12-31T03:40:06.212Z" } }
        : {})
    });

    await confirmPayment(id, "auto");
    expect(await read(id)).toEqual(flagged);

    expect((await settle(id)).body.data.paymentStatus).toBe("awaiting_payment");
    const settled = await read(id);
    expect((await checkPayment(id)).body.data).toEqual({ outcome, paymentStatus: "awaiting_payment" });
    expect(await read(id)).toEqual(settled);
    expect(settled).toMatchObject({ status: "INACTIVE", payments: [] });
  });

  it("keeps a household that needs a review inactive until someone settles it", async () => {
    const { id } = await createHousehold({ paymentStatus: "needs_review" }, { reviewReasons: ["price_mismatch"] });

    expect(await confirmPayment(id, "auto")).toBe("confirmed");
    expect(await read(id)).toMatchObject({ status: "INACTIVE", paymentStatus: "needs_review", paymentAmountCents: 90_200 });

    expect((await settle(id)).body.data.paymentStatus).toBe("paid");
    expect(await read(id)).toMatchObject({ status: "ACTIVE", paymentStatus: "paid" });
  });

  it("never confirms two households with one payment", async () => {
    const first = await createHousehold();
    const second = await createHousehold({ seasonYear: 2028 });

    const outcomes = await Promise.all([confirmPayment(first.id, "auto"), confirmPayment(second.id, "auto")]);

    expect(outcomes.filter((outcome) => outcome === "confirmed")).toHaveLength(1);
    expect(await prisma.membershipPayment.count()).toBe(1);
    expect(await prisma.membership.count({ where: { status: "ACTIVE" } })).toBe(1);
    const unpaid = await prisma.membership.findFirstOrThrow({ where: { status: "INACTIVE" } });
    expect(await confirmPayment(unpaid.id, "auto")).toBe("not_found");
  });

  it("confirms one household once when it is checked several times at the same moment", async () => {
    const { id } = await createHousehold();

    const outcomes = await Promise.all([1, 2, 3].map(() => confirmPayment(id, "auto")));

    expect(outcomes.sort()).toEqual(["already_confirmed", "already_confirmed", "confirmed"]);
    expect(await prisma.membershipPayment.count()).toBe(1);
  });

  it("does not ask GoHighLevel about other memberships, or for a club that is not connected", async () => {
    const other = await createHousehold({ source: "ghl_signup" });
    expect(await confirmPayment(other.id, "auto")).toBe("already_confirmed");

    const { id } = await createHousehold({ seasonYear: 2028 });
    await prisma.club.update({ where: { id: clubId }, data: { ghlLocationId: null } });
    expect(await confirmPayment(id, "auto")).toBe("not_connected");
    await prisma.clubIntegration.deleteMany();
    expect(await confirmPayment(id, "auto")).toBe("not_connected");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [401, "ghl_unauthorized"],
    [403, "ghl_unauthorized"],
    [422, "ghl_unavailable"]
  ])("changes nothing when GoHighLevel answers %i", async (status, outcome) => {
    answerWith([], status);
    const household = await createHousehold();
    expect(await confirmPayment(household.id, "auto")).toBe(outcome);
    expect(await read(household.id)).toEqual({ ...household, payments: [] });
  });

  it("changes nothing when GoHighLevel is down", async () => {
    fetchMock.mockRejectedValue(new Error("down"));
    const household = await createHousehold();
    expect(await confirmPayment(household.id, "auto")).toBe("ghl_unavailable");
    expect(await read(household.id)).toEqual({ ...household, payments: [] });
  });

  it("starts by itself after intake, without making intake wait", async () => {
    await seedPricing(clubId, 2027);
    let answer: () => void = () => undefined;
    fetchMock.mockImplementation(
      () => new Promise((resolve) => (answer = () => resolve(new Response(JSON.stringify({ data: sampleTransactions() })))))
    );
    const event = await prisma.webhookEvent.create({
      data: { clubId, endpoint: "registration", receivedAt: SUBMITTED_AT, rawPayload: registrationDelivery() as object }
    });

    await processRegistrationEvent(event.id);

    expect(await prisma.webhookEvent.findFirstOrThrow()).toMatchObject({ status: "PROCESSED" });
    expect(await prisma.membership.findFirstOrThrow()).toMatchObject({ status: "INACTIVE" });
    await waitFor(async () => expect(fetchMock).toHaveBeenCalled());
    answer();
    await waitFor(async () => expect(await prisma.membership.findFirstOrThrow()).toMatchObject({ status: "ACTIVE" }));
    await waitFor(async () => expect(logs.join("\n")).toContain("Payment checked"));
  });

  describe("accepting a payment whose amount differs", () => {
    const observe = async () => {
      answerWith([payment({ amount: 700 })]);
      const { id } = await createHousehold();
      await confirmPayment(id, "auto");
      return id;
    };

    it("tells the review list what was paid, what was due and that it can be accepted", async () => {
      const id = await observe();
      const response = await request(apps.pilot)
        .get("/api/v1/admin/registrations/review")
        .set("Authorization", `Bearer ${adminToken}`);
      expect(response.body.data).toEqual([
        expect.objectContaining({
          membershipId: id,
          reasons: ["payment_amount_differs"],
          dueCents: 90_200,
          paidCents: 70_000,
          canAcceptPayment: true,
          needsPaymentHelp: false
        })
      ]);
    });

    it("records the payment with who accepted it, and makes the household active", async () => {
      const id = await observe();

      const response = await settle(id, { acceptPayment: true });

      expect(response.status).toBe(200);
      expect(response.body.data).toEqual({ membershipId: id, paymentStatus: "paid" });
      const membership = await read(id);
      expect(membership).toMatchObject({
        status: "ACTIVE",
        paymentStatus: "paid",
        paymentAmountCents: 70_000,
        paymentData: { confirmedPayment: { transactionId: "SAMPLEtransaction0001", amountCents: 70_000 } },
        payments: [{ source: "manual", confirmedByStaffId: adminId, amountCents: 70_000 }]
      });
      expect(await prisma.memberEditLog.findMany()).toEqual([
        expect.objectContaining({
          staffId: adminId,
          changes: {
            paymentStatus: { from: "needs_review", to: "paid" },
            status: { from: "INACTIVE", to: "ACTIVE" },
            acceptedPayment: { from: null, to: "$700.00" },
            note: { from: null, to: "Called the family." }
          }
        })
      ]);
    });

    it("leaves the household unpaid and inactive when it is settled without the tick", async () => {
      const id = await observe();
      fetchMock.mockClear();

      expect((await settle(id, { acceptPayment: false })).body.data.paymentStatus).toBe("awaiting_payment");

      expect(await read(id)).toMatchObject({ status: "INACTIVE", paymentStatus: "awaiting_payment", payments: [] });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("still needs a note", async () => {
      const id = await observe();
      expect((await settle(id, { note: "", acceptPayment: true })).status).toBe(400);
      expect(await read(id)).toMatchObject({ paymentStatus: "needs_review", payments: [] });
    });

    it.each([
      ["was refunded", [payment({ amount: 700, amountRefunded: 700 })], 200, 409, "PAYMENT_REFUNDED"],
      ["failed after all", [payment({ amount: 700, status: "failed" })], 200, 409, "PAYMENT_NOT_SUCCEEDED"],
      ["has nothing received", [{ ...payment({ amount: 700, status: "failed" }), chargeSnapshot: { amount_received: 0 } }], 200, 409, "PAYMENT_NOT_SUCCEEDED"],
      ["is in the wrong mode", [payment({ amount: 700, liveMode: true })], 200, 409, "PAYMENT_WRONG_MODE"],
      ["has another amount now", [payment({ amount: 701 })], 200, 409, "PAYMENT_CHANGED"],
      ["is gone", [], 200, 409, "PAYMENT_NOT_FOUND"],
      ["cannot be read with this token", [], 401, 502, "GHL_TOKEN_REFUSED"],
      ["cannot be read now", [], 422, 502, "GHL_UNAVAILABLE"]
    ])("refuses a payment that %s, and changes nothing", async (_case, found, ghlStatus, status, code) => {
      const id = await observe();
      const before = await read(id);
      answerWith(found, ghlStatus);

      const response = await settle(id, { acceptPayment: true });

      expect(response.status).toBe(status);
      expect(response.body.error.code).toBe(code);
      expect(await read(id)).toEqual(before);
      expect(await prisma.memberEditLog.count()).toBe(0);
    });

    it("refuses a payment that another household already used", async () => {
      const id = await observe();
      const before = await read(id);
      const other = await createHousehold({ seasonYear: 2028 }, { dueTodayCents: 70_000 });
      expect(await confirmPayment(other.id, "auto")).toBe("confirmed");

      const response = await settle(id, { acceptPayment: true });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("PAYMENT_ALREADY_USED");
      expect(await read(id)).toEqual(before);
      expect(await prisma.memberEditLog.count()).toBe(0);
    });

    it("cannot accept one of several payments, a refund or a registration without a payment", async () => {
      for (const [index, reason] of ["several_payments", "payment_refunded", "price_mismatch"].entries()) {
        const { id } = await createHousehold(
          { seasonYear: 2030 + index, paymentStatus: "needs_review" },
          { reviewReasons: [reason] }
        );
        const response = await settle(id, { acceptPayment: true });
        expect(response.status).toBe(409);
        expect(response.body.error.code).toBe("PAYMENT_NOT_ACCEPTABLE");
        expect(await read(id)).toMatchObject({ paymentStatus: "needs_review", payments: [] });
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("the check-payment route", () => {
    it.each(["full", "pilot"] as const)("confirms on request in %s mode, and records who asked", async (mode) => {
      const { id } = await createHousehold();

      const response = await checkPayment(id, adminToken, apps[mode]);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ status: "ok", data: { outcome: "confirmed", paymentStatus: "paid" } });
      expect((await read(id)).payments).toEqual([expect.objectContaining({ source: "manual", confirmedByStaffId: adminId })]);
    });

    it("refuses pool staff, signed-out callers, another club's household and demo mode", async () => {
      const other = await prisma.club.create({ data: { name: "Other", slug: "other", ghlLocationId: "other-location" } });
      await connect(other.id);
      const own = await createHousehold();
      const theirs = await createHousehold({ clubId: other.id });

      expect((await checkPayment(own.id, staffToken)).status).toBe(403);
      expect((await checkPayment(own.id, "not-a-token")).status).toBe(401);
      expect((await checkPayment(own.id, adminToken, apps.demo)).status).toBe(404);
      for (const response of [await checkPayment(theirs.id), await settle(theirs.id, { acceptPayment: true })]) {
        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe("MEMBERSHIP_NOT_FOUND");
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("shows the payment in the member details, and who needs Venderly's help on the Members page", async () => {
      const paid = await createHousehold();
      await prisma.person.create({ data: { clubId, membershipId: paid.id, firstName: "Pat", lastName: "Sample", isPrimary: true } });
      await checkPayment(paid.id);
      await createHousehold({ seasonYear: 2028 }, { reviewReasons: ["payment_refunded"] });
      const get = async (path: string) =>
        (await request(apps.pilot).get(`/api/v1${path}`).set("Authorization", `Bearer ${staffToken}`).expect(200)).body;

      const { memberships } = await get("/memberships");
      expect(memberships).toHaveLength(2);
      const listed = memberships.find(({ membershipId }: { membershipId: string }) => membershipId === paid.id);
      expect(listed).toMatchObject({ status: "ACTIVE", paymentStatus: "paid", needsPaymentHelp: false });
      expect(memberships.filter(({ needsPaymentHelp }: { needsPaymentHelp: boolean }) => needsPaymentHelp)).toHaveLength(1);
      expect(JSON.stringify(memberships)).not.toContain("paymentData");
      const { member } = await get(`/members/${listed.accountHolderPersonId}`);
      expect(member.membership).toMatchObject({
        needsPaymentHelp: false,
        confirmedPayment: { amountCents: 90_200, paidAt: "2026-12-31T03:40:06.212Z" }
      });
    });
  });

  describe("the timed job", () => {
    const now = () => Date.now();
    const askedContacts = () => fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams.get("contactId"));
    const waiting = (contact: string, submittedAt: Date, changes: object = {}, paymentData = {}) =>
      createHousehold({ ghlContactId: contact, submittedAt, ...changes }, paymentData);

    it("takes the 25 oldest waiting households, oldest first", async () => {
      answerWith([]);
      for (let index = 0; index < 27; index += 1) await waiting(`contact-${index}`, new Date(now() - index * 60_000));

      await runPaymentConfirmationJob();

      expect(askedContacts()).toEqual(Array.from({ length: 25 }, (_, index) => `contact-${26 - index}`));
    });

    it("leaves alone what is old, paid, settled by a person or cannot be checked", async () => {
      answerWith([]);
      const today = new Date(now() - 60_000);
      const unconnected = await prisma.club.create({ data: { name: "Other", slug: "other", ghlLocationId: "other-location" } });
      await waiting("too-old", new Date(now() - 15 * 24 * 60 * 60_000));
      await waiting("paid", today, { paymentStatus: "paid" });
      await waiting("other-source", today, { source: "ghl_signup" });
      await waiting("not-connected", today, { clubId: unconnected.id });
      await waiting("settled", today, {}, { reviewReasons: ["price_mismatch", "several_payments"] });
      await waiting("settled-otherwise", today, {}, { reviewReasons: ["price_mismatch"] });
      await waiting("in-review", today, { paymentStatus: "needs_review" }, { reviewReasons: ["payment_amount_differs"] });
      await waiting("waiting", today);

      await runPaymentConfirmationJob();

      expect(askedContacts().sort()).toEqual(["in-review", "settled-otherwise", "waiting"]);
    });

    it("skips its run while another server holds the lock, and runs again after that", async () => {
      answerWith([]);
      await waiting("contact-1", new Date(now() - 60_000));

      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${JOB_LOCKS.paymentConfirmation}::bigint)`;
        await runPaymentConfirmationJob();
      });
      expect(fetchMock).not.toHaveBeenCalled();

      await runPaymentConfirmationJob();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("runs every 10 minutes, unless it is switched off", () => {
      const schedule = vi.spyOn(cron, "schedule").mockReturnValue({} as ReturnType<typeof cron.schedule>);
      vi.stubEnv("DISABLE_PAYMENT_CONFIRMATION", "true");
      startPaymentConfirmationJob();
      expect(schedule).not.toHaveBeenCalled();

      vi.stubEnv("DISABLE_PAYMENT_CONFIRMATION", "false");
      startPaymentConfirmationJob();
      expect(schedule).toHaveBeenCalledWith("*/10 * * * *", expect.any(Function), { timezone: "America/New_York" });
    });
  });
});
