import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runPaymentConfirmationJob } from "../../src/lib/paymentConfirmationJob";
import { prisma } from "../../src/lib/prisma";
import { sealSecret } from "../../src/lib/secretBox";
import { lookForPaymentInBackground } from "../../src/services/paymentLooks";
import { processRegistrationEvent } from "../../src/services/registrationIntake";
import { payment, PRIVATE_DETAILS } from "../helpers/paymentSample";
import { registrationDelivery } from "../helpers/registrationSample";
import { resetDb } from "../helpers/reset";
import { seedClub, seedPricing } from "../helpers/seed";

const ARRIVED_AT = new Date("2026-12-31T03:40:30Z");
const json = (body: unknown, init?: ResponseInit) => Promise.resolve(new Response(JSON.stringify(body), init));
const notReady = () => json({ data: [{ ...payment(), status: "pending", chargeSnapshot: { amount_received: 0 } }] });
const ready = () => json({ data: [payment()] });
// A wait this long ends the call at once, so nothing really waits.
const busy = () => json({}, { status: 429, headers: { "Retry-After": "600" } });

describe("Quick looks for a payment (integration)", () => {
  const fetchMock = vi.fn<typeof globalThis.fetch>();
  let clubId: string;
  let logs: string[];
  let answer: () => Promise<Response>;
  let paymentLooks: number;
  let emails: number;

  /** The database is real, so this waits for it with a timer that is not faked. */
  const eventually = async (assertion: () => unknown) => {
    const giveUpAt = performance.now() + 3_000;
    for (;;) {
      try {
        return await assertion();
      } catch (error) {
        if (performance.now() > giveUpAt) throw error;
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
  };
  const readLogs = (message: string) =>
    logs.map((line) => JSON.parse(line) as Record<string, unknown>).filter((line) => line.message === message);
  const expectLooks = (count: number) => eventually(() => expect(readLogs("Payment checked")).toHaveLength(count));
  /** Once the look before it has set its timer, moves to the next look and waits for it to end. */
  const nextLook = async (seconds: number) => {
    const done = readLogs("Payment checked").length;
    await eventually(() => expect(vi.getTimerCount()).toBe(1));
    vi.advanceTimersByTime(seconds * 1000);
    await expectLooks(done + 1);
  };
  const register = async () => {
    const event = await prisma.webhookEvent.create({
      data: { clubId, endpoint: "registration", receivedAt: ARRIVED_AT, rawPayload: registrationDelivery() as object }
    });
    await processRegistrationEvent(event.id);
    await expectLooks(1);
    return prisma.membership.findFirstOrThrow();
  };
  const read = () => prisma.membership.findFirstOrThrow({ include: { payments: true, memberEmails: true } });
  const expectConfirmedOnce = async () => {
    await eventually(async () =>
      expect(await read()).toMatchObject({
        status: "ACTIVE",
        paymentStatus: "paid",
        payments: [{ transactionId: "SAMPLEtransaction0001" }],
        memberEmails: [{ kind: "welcome", status: "sent" }]
      })
    );
    expect(await prisma.membershipPayment.count()).toBe(1);
    expect(emails).toBe(1);
  };

  beforeEach(async () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    vi.stubEnv("GHL_PAYMENT_MODE", "test");
    vi.stubEnv("MEMBER_SITE_URL", "https://members.example.com");
    vi.stubGlobal("fetch", fetchMock);
    answer = notReady;
    paymentLooks = 0;
    emails = 0;
    fetchMock.mockReset().mockImplementation((url) => {
      if (String(url).endsWith("/conversations/messages")) {
        emails += 1;
        return json({ messageId: "message-1" }, { status: 201 });
      }
      paymentLooks += 1;
      return answer();
    });
    logs = [];
    for (const method of ["log", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((line: unknown) => void logs.push(String(line)));
    }
    await resetDb();
    clubId = (await seedClub()).id;
    await seedPricing(clubId, 2027);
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
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: ARRIVED_AT });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    const logged = logs.join("\n");
    for (const detail of [...PRIVATE_DETAILS, "SAMPLEtransaction", "pi_SAMPLE", "SMH1", "message-1"]) {
      expect(logged).not.toContain(detail);
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("confirms at the first look that can see the payment, sends one welcome email and stops", async () => {
    const { id } = await register();
    await nextLook(15);
    expect(await read()).toMatchObject({ status: "INACTIVE", paymentStatus: "awaiting_payment", memberEmails: [] });
    expect(readLogs("Payment checked").at(-1)).toEqual({
      level: "info",
      message: "Payment checked",
      timestamp: expect.any(String),
      membershipId: id,
      outcome: "not_found",
      transactions: 0,
      notReady: 1,
      unreadable: 0,
      candidates: 0,
      statuses: "pending"
    });

    answer = ready;
    await nextLook(30);
    await expectConfirmedOnce();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60 * 60_000);
    await runPaymentConfirmationJob();
    expect(paymentLooks).toBe(3);
    await expectConfirmedOnce();
  });

  it("goes on after a look that fails", async () => {
    answer = busy;
    await register();
    expect(readLogs("Payment checked")).toEqual([expect.objectContaining({ outcome: "ghl_unavailable" })]);
    answer = ready;
    await nextLook(15);
    await expectConfirmedOnce();
  });

  it("stops once the household needs a review", async () => {
    await register();
    answer = () => json({ data: [payment({ amount: 700 })] });
    await nextLook(15);
    expect(await read()).toMatchObject({ status: "INACTIVE", paymentStatus: "needs_review", memberEmails: [] });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("confirms once when two servers look at the same moment", async () => {
    const { id } = await register();
    vi.clearAllTimers();
    // Both servers have the payment in hand before either can save it.
    let release: () => void = () => undefined;
    const bothAsked = new Promise<void>((resolve) => (release = resolve));
    answer = async () => {
      if (paymentLooks === 3) release();
      await bothAsked;
      return ready();
    };

    await Promise.all([lookForPaymentInBackground(id), lookForPaymentInBackground(id)]);

    const outcomes = readLogs("Payment checked").slice(1).map(({ outcome }) => outcome);
    expect(outcomes.sort()).toEqual(["already_confirmed", "confirmed"]);
    await expectConfirmedOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves the household to the timed job when a restart drops the looks", async () => {
    await register();
    await eventually(() => expect(vi.getTimerCount()).toBe(1));
    vi.clearAllTimers();
    answer = ready;
    vi.setSystemTime(ARRIVED_AT.getTime() + 10 * 60_000);

    await runPaymentConfirmationJob();

    await expectConfirmedOnce();
  });
});
