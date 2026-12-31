import type { Prisma } from "@prisma/client";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/lib/prisma";
import { processRegistrationEvent } from "../../src/services/registrationIntake";
import { registrationDelivery } from "../helpers/registrationSample";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedPricing, seedStaff } from "../helpers/seed";

const LIST = "/api/v1/admin/registrations/review";
const members = registrationDelivery()["Membership Members"];
const wrongTotal = { "Calculated Total": "802.00", "Due Today": "802.00", "Payment Schedule": "2026-12-30 = 802.00" };

describe("Registrations that need review (integration)", () => {
  const apps = { full: createApp("full"), pilot: createApp("pilot"), demo: createApp("demo") };
  let clubId: string;
  let otherClubId: string;
  let adminId: string;
  let adminToken: string;
  let staffToken: string;

  const list = (token = adminToken, app = apps.pilot) => request(app).get(LIST).set("Authorization", `Bearer ${token}`);
  const settle = (membershipId: string, body: object = { note: "Called the family." }, token = adminToken, app = apps.pilot) =>
    request(app)
      .post(`/api/v1/admin/registrations/${membershipId}/resolve`)
      .set("Authorization", `Bearer ${token}`)
      .send(body);

  /** Runs a delivery through the real intake and returns the household it made. */
  const register = async (
    changes: Record<string, unknown>,
    { club = clubId, contactId = "contact-1", receivedAt = new Date("2026-12-30T15:00:00Z") } = {}
  ) => {
    const event = await prisma.webhookEvent.create({
      data: {
        clubId: club,
        endpoint: "registration",
        receivedAt,
        rawPayload: registrationDelivery({ ...changes, contact_id: contactId }) as object
      }
    });
    await processRegistrationEvent(event.id);
    return prisma.membership.findFirstOrThrow({ where: { clubId: club, ghlContactId: contactId } });
  };
  const readMembership = (id: string) => prisma.membership.findUniqueOrThrow({ where: { id } });

  beforeEach(async () => {
    await resetDb();
    clubId = (await seedClub()).id;
    otherClubId = (await prisma.club.create({ data: { name: "Other", slug: "other" } })).id;
    await seedPricing(clubId, 2027);
    await seedPricing(otherClubId, 2027);
    const admin = await seedStaff({ clubId, email: "amy@example.com", role: "ADMIN" });
    adminId = admin.id;
    adminToken = loginToken(admin);
    staffToken = loginToken(await seedStaff({ clubId, email: "desk@example.com", pin: "202658", role: "STAFF" }));
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it.each(["full", "pilot"] as const)("lists this club's registrations, oldest first, in %s mode", async (mode) => {
    const newer = await register(wrongTotal, { contactId: "newer", receivedAt: new Date("2026-12-31T15:00:00Z") });
    const older = await register(
      { "Membership Members": members.replace("age 12", "age 21") },
      { contactId: "older", receivedAt: new Date("2026-12-29T15:00:00Z") }
    );
    await register({}, { contactId: "adds-up" });
    await register(wrongTotal, { club: otherClubId, contactId: "other-club" });

    const response = await list(adminToken, apps[mode]);

    expect(response.status).toBe(200);
    const row = {
      payerPersonId: expect.any(String),
      payerName: "Pat Sample",
      membershipType: "New member, trial year",
      adults: 2,
      children: 2,
      expectedCents: 90_200,
      paidCents: null,
      canAcceptPayment: false,
      needsPaymentHelp: false
    };
    expect(response.body).toEqual({
      status: "ok",
      data: [
        {
          ...row,
          membershipId: older.id,
          formTotalCents: 90_200,
          dueCents: 90_200,
          overAgeChildAge: 21,
          reasons: ["child_over_age"],
          submittedAt: "2026-12-29T15:00:00.000Z"
        },
        {
          ...row,
          membershipId: newer.id,
          formTotalCents: 80_200,
          dueCents: 80_200,
          overAgeChildAge: null,
          reasons: ["price_mismatch"],
          submittedAt: "2026-12-31T15:00:00.000Z"
        }
      ]
    });
  });

  it("gives no expected price for a household saved without pricing", async () => {
    await prisma.clubSettings.delete({ where: { clubId } });
    await register({ ...wrongTotal, "Child Count": "3" });

    expect((await list()).body.data).toEqual([
      expect.objectContaining({ expectedCents: null, formTotalCents: 80_200, reasons: ["count_mismatch"] })
    ]);
  });

  it("still lists a membership whose payment details are missing or odd", async () => {
    const [first, second] = [await register(wrongTotal, { contactId: "a" }), await register(wrongTotal, { contactId: "b" })];
    await prisma.$executeRaw`UPDATE memberships SET payment_data = NULL WHERE id = ${first.id}`;
    await prisma.membership.update({ where: { id: second.id }, data: { paymentData: { formTotalCents: "802" } } });

    const { data } = (await list()).body;
    expect(data).toHaveLength(2);
    for (const row of data) expect(row).toMatchObject({ formTotalCents: null, expectedCents: null, reasons: [] });
  });

  it.each(["full", "pilot"] as const)("settles one in %s mode, and changes nothing but its payment status", async (mode) => {
    const { updatedAt: _before, ...before } = await register(wrongTotal);

    const response = await settle(before.id, { note: "  Agreed on $902 by phone.  " }, adminToken, apps[mode]);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok", data: { membershipId: before.id, paymentStatus: "awaiting_payment" } });
    const { updatedAt: _after, ...after } = await readMembership(before.id);
    expect(after).toEqual({ ...before, paymentStatus: "awaiting_payment" });
    expect(after.status).toBe("INACTIVE");
    expect((await list()).body.data).toEqual([]);
    expect(await prisma.memberEditLog.findMany()).toEqual([
      expect.objectContaining({
        clubId,
        staffId: adminId,
        targetType: "registration_review",
        membershipId: before.id,
        targetLabel: "Pat Sample",
        createdAt: expect.any(Date),
        changes: {
          paymentStatus: { from: "needs_review", to: "awaiting_payment" },
          note: { from: null, to: "Agreed on $902 by phone." }
        }
      })
    ]);
  });

  it("makes a household whose payment is confirmed paid and active", async () => {
    const { id, paymentData } = await register(wrongTotal);
    await prisma.membership.update({
      where: { id },
      data: { paymentData: { ...(paymentData as Prisma.JsonObject), confirmedPayment: { transactionId: "txn_1" } } }
    });

    expect((await settle(id)).body.data.paymentStatus).toBe("paid");
    expect(await readMembership(id)).toMatchObject({ paymentStatus: "paid", status: "ACTIVE" });
  });

  it("asks for a review again when the family sends another change after it was settled", async () => {
    const { id } = await register(wrongTotal);
    await settle(id).expect(200);
    await register({ ...wrongTotal, "Child Count": "3" });

    expect((await list()).body.data).toEqual([
      expect.objectContaining({ membershipId: id, reasons: ["price_mismatch", "submitted_again"] })
    ]);
  });

  it.each([[{}], [{ note: "" }], [{ note: "   " }], [{ note: 5 }], [{ note: "x".repeat(501) }]])(
    "needs a note, and refuses %o",
    async (body) => {
      const { id } = await register(wrongTotal);

      const response = await settle(id, body);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(await readMembership(id)).toMatchObject({ paymentStatus: "needs_review" });
      expect(await prisma.memberEditLog.count()).toBe(0);
    }
  );

  it("answers 404 for another club's membership and one that does not exist", async () => {
    const { id } = await register(wrongTotal, { club: otherClubId });

    for (const response of [await settle(id), await settle("missing")]) {
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("MEMBERSHIP_NOT_FOUND");
    }
    expect(await readMembership(id)).toMatchObject({ paymentStatus: "needs_review" });
    expect(await prisma.memberEditLog.count()).toBe(0);
  });

  it("settles once when two admins do it at the same moment", async () => {
    const { id } = await register(wrongTotal);

    const responses = await Promise.all([settle(id), settle(id)]);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(responses.find(({ status }) => status === 409)?.body.error.code).toBe("REGISTRATION_ALREADY_SETTLED");
    expect(await prisma.memberEditLog.count()).toBe(1);
  });

  it.each(["full", "pilot"] as const)("refuses pool staff and signed-out callers in %s mode", async (mode) => {
    const { id } = await register(wrongTotal);

    for (const [token, status] of [[staffToken, 403], ["not-a-token", 401]] as const) {
      expect((await list(token, apps[mode])).status).toBe(status);
      expect((await settle(id, undefined, token, apps[mode])).status).toBe(status);
    }
    expect(await readMembership(id)).toMatchObject({ paymentStatus: "needs_review" });
  });

  it("does not exist in demo mode", async () => {
    expect((await list(adminToken, apps.demo)).status).toBe(404);
  });

  it("tells the Members page and the member details what a registration waits for", async () => {
    const { id } = await register(wrongTotal);
    const waiting = { source: "ghl_registration", paymentStatus: "needs_review", status: "INACTIVE" };
    const read = (path: string) => request(apps.pilot).get(path).set("Authorization", `Bearer ${staffToken}`).expect(200);

    const { memberships } = (await read("/api/v1/memberships")).body;
    expect(memberships).toEqual([expect.objectContaining({ membershipId: id, ...waiting })]);
    const { member } = (await read(`/api/v1/members/${memberships[0].accountHolderPersonId}`)).body;
    expect(member.membership).toMatchObject(waiting);
  });
});
