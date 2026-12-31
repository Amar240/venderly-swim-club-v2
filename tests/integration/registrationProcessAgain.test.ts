import type { WebhookEventStatus } from "@prisma/client";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/lib/prisma";
import { signStaffToken } from "../../src/lib/staffTokens";
import { processRegistrationEvent } from "../../src/services/registrationIntake";
import { registrationDelivery } from "../helpers/registrationSample";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedPricing, seedStaff } from "../helpers/seed";

const SEASON = 2027;

describe("Process a stored registration again (integration)", () => {
  const app = createApp("pilot");
  let clubId: string;
  let platformAdminId: string;
  let platformToken: string;

  const processAgain = (eventId: string, { club = clubId, token = platformToken } = {}) =>
    request(app)
      .post(`/api/v1/platform/clubs/${club}/registration-events/${eventId}/process`)
      .set("Authorization", `Bearer ${token}`);

  const seedEvent = (
    event: {
      clubId?: string | null;
      endpoint?: string;
      status?: WebhookEventStatus;
      errorMessage?: string;
      receivedAt?: Date;
    } = {},
    changes: Record<string, unknown> = {}
  ) =>
    prisma.webhookEvent.create({
      data: { clubId, endpoint: "registration", ...event, rawPayload: registrationDelivery(changes) as object }
    });

  const STARTED = "club.registration_event.process_started";
  const ENDED = "club.registration_event.processed";
  const readAuditRows = (action?: string) =>
    prisma.platformAuditLog.findMany({ where: { action }, orderBy: { createdAt: "asc" } });

  beforeEach(async () => {
    await resetDb();
    clubId = (await seedClub()).id;
    const admin = await seedStaff({ clubId, email: "sam@example.com", role: "ADMIN" });
    await prisma.staff.update({ where: { id: admin.id }, data: { isPlatformAdmin: true, accountPasswordHash: "set" } });
    platformAdminId = admin.id;
    platformToken = signStaffToken(admin, { platformAdmin: true, amr: "password+email_code" }).token;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("turns a waiting registration into a membership and records who asked", async () => {
    await seedPricing(clubId, SEASON);
    const event = await seedEvent({ status: "RECEIVED" });

    const response = await processAgain(event.id);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: "ok",
      data: {
        event: { id: event.id, receivedAt: event.receivedAt.toISOString(), status: "PROCESSED", errorMessage: null }
      }
    });
    expect(await prisma.membership.findMany({ include: { persons: true } })).toEqual([
      expect.objectContaining({
        clubId,
        status: "INACTIVE",
        paymentStatus: "awaiting_payment",
        submittedAt: event.receivedAt,
        persons: expect.objectContaining({ length: 5 })
      })
    ]);
    const row = { actorStaffId: platformAdminId, targetType: "club", targetId: clubId };
    expect(await readAuditRows()).toHaveLength(2);
    expect(await readAuditRows(STARTED)).toEqual([
      expect.objectContaining({ ...row, metadata: { eventId: event.id } })
    ]);
    expect(await readAuditRows(ENDED)).toEqual([
      expect.objectContaining({ ...row, metadata: { eventId: event.id, outcome: "PROCESSED", reason: null } })
    ]);
  });

  it("succeeds without pricing for an event that failed for lack of it, using the season it arrived in", async () => {
    const event = await seedEvent({
      status: "FAILED",
      errorMessage: "pricing_not_set",
      receivedAt: new Date("2025-10-15T12:00:00Z")
    });

    const response = await processAgain(event.id);

    expect(response.status).toBe(200);
    expect(response.body.data.event).toMatchObject({ status: "PROCESSED", errorMessage: null });
    expect(await prisma.membership.findMany({ include: { persons: true } })).toEqual([
      expect.objectContaining({
        seasonYear: 2026,
        paymentData: expect.objectContaining({ expectedCents: null }),
        persons: expect.objectContaining({ length: 5 })
      })
    ]);
  });

  it("records a failure, and succeeds once its cause is gone", async () => {
    await seedPricing(clubId, SEASON);
    const event = await seedEvent({}, { "Child Count": "two" });
    const reason = "unreadable_registration: Child Count";

    const early = await processAgain(event.id);
    expect(early.status).toBe(200);
    expect(early.body.data.event).toMatchObject({ status: "FAILED", errorMessage: reason });
    expect(await prisma.membership.count()).toBe(0);

    await prisma.webhookEvent.update({
      where: { id: event.id },
      data: { rawPayload: registrationDelivery() as object }
    });
    expect((await processAgain(event.id)).body.data.event).toMatchObject({ status: "PROCESSED", errorMessage: null });
    expect(await prisma.membership.count()).toBe(1);
    expect((await readAuditRows(STARTED)).map(({ metadata }) => metadata)).toEqual([
      { eventId: event.id },
      { eventId: event.id }
    ]);
    expect((await readAuditRows(ENDED)).map(({ metadata }) => metadata)).toEqual([
      { eventId: event.id, outcome: "FAILED", reason },
      { eventId: event.id, outcome: "PROCESSED", reason: null }
    ]);
  });

  it("refuses an event that is already processed, and leaves its membership alone", async () => {
    await seedPricing(clubId, SEASON);
    const event = await seedEvent();
    await processAgain(event.id);
    const before = await prisma.membership.findMany({ include: { persons: true } });

    const second = await processAgain(event.id);
    await processRegistrationEvent(event.id);

    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("REGISTRATION_ALREADY_PROCESSED");
    expect(await prisma.membership.findMany({ include: { persons: true } })).toEqual(before);
    expect(await readAuditRows()).toHaveLength(2); // Both from the first call.
  });

  it("creates one membership when the same event is processed several times at once", async () => {
    await seedPricing(clubId, SEASON);
    const event = await seedEvent();

    await Promise.all(Array.from({ length: 5 }, () => processRegistrationEvent(event.id)));

    expect(await prisma.membership.findMany()).toEqual([expect.objectContaining({ paymentStatus: "awaiting_payment" })]);
    expect(await prisma.person.count()).toBe(5);
    expect(await prisma.webhookEvent.findFirst()).toMatchObject({ status: "PROCESSED", errorMessage: null });
  });

  it("notes a changed registration once when it is processed several times at once", async () => {
    await seedPricing(clubId, SEASON);
    await processRegistrationEvent((await seedEvent()).id);
    const changed = await seedEvent({}, { "Child Count": "3" });

    await Promise.all(Array.from({ length: 5 }, () => processRegistrationEvent(changed.id)));

    expect(await prisma.membership.findMany()).toEqual([
      expect.objectContaining({
        paymentStatus: "needs_review",
        paymentData: expect.objectContaining({
          reviewReasons: ["submitted_again"],
          submittedAgainEventIds: [changed.id]
        })
      })
    ]);
  });

  it("answers 404 for another club's event, one without a club and other kinds of event", async () => {
    await seedPricing(clubId, SEASON);
    const otherClub = await prisma.club.create({ data: { name: "Other", slug: "other" } });
    await seedPricing(otherClub.id, SEASON);
    const refused = [
      await seedEvent({ clubId: otherClub.id }),
      await seedEvent({ clubId: null }),
      await seedEvent({ endpoint: "signup", status: "FAILED" })
    ];

    for (const { id } of refused) {
      const response = await processAgain(id);
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("REGISTRATION_EVENT_NOT_FOUND");
    }
    expect(await prisma.membership.count()).toBe(0);
    expect(await prisma.webhookEvent.count({ where: { processedAt: { not: null } } })).toBe(0);
    expect(await readAuditRows()).toEqual([]);
  });

  it("refuses anyone who is not a Venderly admin", async () => {
    await seedPricing(clubId, SEASON);
    const event = await seedEvent();
    const clubAdmin = await seedStaff({ clubId, email: "club@example.com", pin: "202658", role: "ADMIN" });

    const response = await processAgain(event.id, { token: loginToken(clubAdmin) });

    expect(response.status).toBe(403);
    expect(await prisma.membership.count()).toBe(0);
    expect(await readAuditRows()).toEqual([]);
  });
});
