import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { runDemoCleanupJob } from "../../src/lib/demoCleanup";
import { prisma } from "../../src/lib/prisma";
import { runWebhookCleanupJob } from "../../src/lib/webhookCleanup";
import { createWebhookSecret, hashWebhookSecret } from "../../src/lib/webhookSecret";
import { resetDb } from "../helpers/reset";

const PATH = "/webhooks/ghl/registration";
const DAY_MS = 24 * 60 * 60 * 1000;

describe("Registration webhook (integration)", () => {
  const apps = { full: createApp("full"), pilot: createApp("pilot"), demo: createApp("demo") };
  const secret = createWebhookSecret();
  const otherSecret = createWebhookSecret();
  let clubId: string;

  const payload = (locationId = "location-1") => ({ location: { id: locationId }, first_name: "Test", "Adult Count": "2" });

  const send = (
    body: object,
    webhookSecret: string | undefined,
    { ip = "10.7.0.1", app = apps.full }: { ip?: string; app?: typeof apps.full } = {}
  ) => {
    const call = request(app).post(PATH).set("X-Forwarded-For", ip);
    if (webhookSecret !== undefined) call.set("X-Webhook-Secret", webhookSecret);
    return call.send(body);
  };

  const seedClubWithSecret = (slug: string, ghlLocationId: string, webhookSecret: string | null) =>
    prisma.club.create({
      data: {
        name: slug,
        slug,
        ghlLocationId,
        webhookSecretHash: webhookSecret && hashWebhookSecret(webhookSecret),
        webhookSecretSetAt: webhookSecret ? new Date() : null
      }
    });

  beforeEach(async () => {
    await resetDb();
    clubId = (await seedClubWithSecret("club-one", "location-1", secret)).id;
    await seedClubWithSecret("club-two", "location-2", otherSecret);
    await seedClubWithSecret("club-without-secret", "location-3", null);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it.each(["full", "pilot"] as const)("records a registration sent with the right secret in %s mode", async (mode) => {
    const response = await send(payload(), secret, { app: apps[mode] });

    expect(response.status).toBe(202);
    expect(response.body).toEqual({ status: "ok", data: { received: true } });
    expect(await prisma.webhookEvent.findMany()).toEqual([
      expect.objectContaining({ clubId, endpoint: "registration", status: "RECEIVED", rawPayload: payload() })
    ]);
    expect(await prisma.membership.count()).toBe(0);
  });

  it("does not exist in demo mode", async () => {
    expect((await send(payload(), secret, { app: apps.demo })).status).toBe(404);
  });

  it("gives every refused call the same answer and records nothing", async () => {
    await prisma.club.create({
      data: {
        name: "Closed",
        slug: "closed",
        ghlLocationId: "location-closed",
        isActive: false,
        webhookSecretHash: hashWebhookSecret(secret)
      }
    });
    const refused = {
      "wrong secret": await send(payload(), createWebhookSecret()),
      "missing header": await send(payload(), undefined),
      "empty header": await send(payload(), ""),
      "club without a secret": await send(payload("location-3"), secret),
      "unknown location": await send(payload("nowhere"), secret),
      "no location": await send({ first_name: "Test" }, secret),
      "unreadable location": await send({ location: { id: 5 } }, secret),
      "global secret": await send(payload(), process.env.WEBHOOK_SECRET),
      "another club's secret": await send(payload(), otherSecret),
      "the saved hash": await send(payload(), hashWebhookSecret(secret)),
      "closed club": await send(payload("location-closed"), secret)
    };

    expect(process.env.WEBHOOK_SECRET).toBeTruthy();
    for (const [reason, response] of Object.entries(refused)) {
      expect({ reason, status: response.status, body: response.body }).toEqual({
        reason,
        status: 401,
        body: { status: "error", error: { code: "INVALID_WEBHOOK_SECRET", message: "Invalid webhook secret" } }
      });
    }
    expect(await prisma.webhookEvent.count()).toBe(0);
  });

  it("stops an address after 30 failed attempts for a location, and leaves other addresses alone", async () => {
    const failures = await Promise.all(Array.from({ length: 30 }, () => send(payload(), "wrong")));
    expect(failures.every(({ status }) => status === 401)).toBe(true);

    const blocked = await send(payload(), "wrong");
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("TOO_MANY_ATTEMPTS");
    expect((await send(payload(), secret, { ip: "10.7.0.2" })).status).toBe(202);
  });

  it("does not let one location's failures block another location at the same address", async () => {
    await Promise.all(Array.from({ length: 30 }, () => send(payload("location-1"), "wrong")));

    expect((await send(payload("location-1"), secret)).status).toBe(429);
    expect((await send(payload("location-2"), otherSecret)).status).toBe(202);
  });

  it("counts calls without a readable location against the address alone", async () => {
    const unreadable = [{ first_name: "Test" }, { location: { id: 5 } }];
    await Promise.all(Array.from({ length: 30 }, (_, call) => send(unreadable[call % 2], secret)));

    for (const body of unreadable) expect((await send(body, secret)).status).toBe(429);
    expect((await send(unreadable[0], secret, { ip: "10.7.0.2" })).status).toBe(401);
    expect((await send(payload(), secret)).status).toBe(202);
  });

  it("does not count correct calls towards the limit", async () => {
    for (let call = 0; call < 32; call += 1) expect((await send(payload(), secret)).status).toBe(202);
    expect((await send(payload(), "wrong")).status).toBe(401);
  });

  it("leaves the existing webhook routes on the global secret", async () => {
    const post = (webhookSecret: string) =>
      request(apps.full).post("/webhooks/ghl").set("X-Webhook-Secret", webhookSecret).send({ locationId: "location-1" });

    expect((await post(process.env.WEBHOOK_SECRET ?? "")).status).toBe(202);
    expect((await post(secret)).status).toBe(401);
  });

  it.each([
    ["webhook cleanup", runWebhookCleanupJob],
    ["pilot mode's nightly cleanup", runDemoCleanupJob]
  ])("%s deletes registrations after 90 days and keeps failed and newer ones", async (_name, runJob) => {
    const addEvent = (endpoint: string, status: "RECEIVED" | "FAILED", ageDays: number) =>
      prisma.webhookEvent.create({
        data: { clubId, endpoint, status, rawPayload: {}, receivedAt: new Date(Date.now() - ageDays * DAY_MS) }
      });
    await addEvent("registration", "RECEIVED", 91);
    const kept = [
      await addEvent("registration", "RECEIVED", 89),
      await addEvent("registration", "FAILED", 91),
      await addEvent("signup", "RECEIVED", 91)
    ];

    await runJob();

    const left = await prisma.webhookEvent.findMany({ select: { id: true } });
    expect(left.map(({ id }) => id).sort()).toEqual(kept.map(({ id }) => id).sort());
  });
});
