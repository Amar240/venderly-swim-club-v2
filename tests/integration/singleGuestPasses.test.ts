import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/lib/prisma";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedMembership, seedPricing, seedStaff } from "../helpers/seed";

type Guests = { adults: number; children: number };

const MIGRATION = "prisma/migrations/20261231200000_add_guest_passes/migration.sql";

describe.each(["full", "pilot"])("Single guest passes in %s mode (integration)", (mode) => {
  const app = createApp(mode);
  let clubId: string;
  let adminId: string;
  let adminToken: string;
  let staffToken: string;
  let otherAdminToken: string;

  const send = (method: "get" | "post", path: string, token: string, body?: object) =>
    request(app)[method](`/api/v1${path}`).set("Authorization", `Bearer ${token}`).send(body);
  const grant = (membershipId: string, guests: Guests, token = adminToken, note = "A gift from the office") =>
    send("post", `/admin/memberships/${membershipId}/guest-passes`, token, { ...guests, note });
  const voidPass = (id: string, token = adminToken, note = "Added by mistake") =>
    send("post", `/admin/guest-passes/${id}/void`, token, { note });
  const checkIn = (membershipId: string, personIds: string[], guests?: Guests, token = staffToken) =>
    send("post", "/dashboard/checkin/household", token, { membershipId, personIds, guests });
  const readToday = async (path: string) => (await send("get", `/dashboard/${path}`, staffToken).expect(200)).body;

  const seedHousehold = async (state: { status?: "ACTIVE" | "INACTIVE"; maxMembers?: number } = {}) => {
    const membership = await prisma.membership.create({
      data: { clubId, source: "ghl_registration", tier: "Family", maxMembers: 8, paymentStatus: "paid", ...state }
    });
    const ids: string[] = [];
    for (const [firstName, isPrimary] of [["Ana", true], ["Ben", false]] as const) {
      const person = await prisma.person.create({
        data: { clubId, membershipId: membership.id, firstName, lastName: "Reyes", isPrimary, relationship: isPrimary ? "self" : "family_member" }
      });
      ids.push(person.id);
    }
    return { membershipId: membership.id, ids };
  };

  /** The counters, after checking that they equal the passes. */
  const readCounters = async (membershipId: string) => {
    const { guestPassesTotal: total, guestPassesUsed: used } = await prisma.membership.findUniqueOrThrow({ where: { id: membershipId } });
    const count = (status: string) => prisma.guestPass.count({ where: { membershipId, status } });
    expect(used).toBe(await count("used"));
    expect(total).toBe(used + (await count("available")));
    return { total, used };
  };
  const readEverything = async () => ({
    passes: await prisma.guestPass.findMany({ orderBy: { id: "asc" } }),
    events: await prisma.checkinEvent.count(),
    memberships: await prisma.membership.findMany({ orderBy: { id: "asc" } }),
    log: await prisma.memberEditLog.count()
  });

  beforeEach(async () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    await resetDb();
    clubId = (await seedClub()).id;
    const admin = await seedStaff({ clubId, role: "ADMIN" });
    adminId = admin.id;
    adminToken = loginToken(admin);
    staffToken = loginToken(await seedStaff({ clubId }));
    const otherClub = await prisma.club.create({ data: { name: "Other Club", slug: "other-club" } });
    otherAdminToken = loginToken(await seedStaff({ clubId: otherClub.id, role: "ADMIN" }));
  });
  afterEach(() => vi.unstubAllEnvs());

  describe("adding passes", () => {
    it("adds them at the club's prices, counts them and logs who did it and why", async () => {
      await seedPricing(clubId, 2026);
      const { membershipId } = await seedHousehold();
      const { guestPasses } = (await grant(membershipId, { adults: 2, children: 1 }).expect(201)).body.data;
      expect(guestPasses).toHaveLength(3);

      const passes = await prisma.guestPass.findMany({ orderBy: { ticketType: "asc" } });
      expect(passes.map(({ ticketType, amountCents }) => [ticketType, amountCents])).toEqual([["adult", 1_000], ["adult", 1_000], ["child", 500]]);
      for (const pass of passes) {
        expect(pass).toMatchObject({
          clubId, membershipId, status: "available", source: "granted", grantedByStaffId: adminId, note: "A gift from the office", usedAt: null
        });
      }
      expect(await readCounters(membershipId)).toEqual({ total: 3, used: 0 });
      expect(await prisma.memberEditLog.findMany()).toEqual([
        expect.objectContaining({
          clubId, staffId: adminId, membershipId, targetType: "guest_passes_grant", targetLabel: "Ana Reyes",
          changes: { adults: 2, children: 1, note: "A gift from the office" }
        })
      ]);
    });

    it("works for a club without saved prices", async () => {
      const { membershipId } = await seedHousehold();
      await grant(membershipId, { adults: 1, children: 0 }).expect(201);
      expect((await prisma.guestPass.findFirstOrThrow()).amountCents).toBe(0);
    });

    it.each([
      [{ adults: 0, children: 0, note: "x" }],
      [{ adults: 11, children: 10, note: "x" }],
      [{ adults: -1, children: 3, note: "x" }],
      [{ adults: 1.5, children: 0, note: "x" }],
      [{ adults: 1, children: 0, note: "   " }],
      [{ adults: 1, children: 0, note: "x".repeat(301) }],
      [{ adults: 1, children: 0 }]
    ])("refuses %o", async (body) => {
      const { membershipId } = await seedHousehold();
      await send("post", `/admin/memberships/${membershipId}/guest-passes`, adminToken, body).expect(400);
      expect(await prisma.guestPass.count()).toBe(0);
    });

    it("refuses pool staff and an admin of another club, for adding and for voiding", async () => {
      const { membershipId } = await seedHousehold();
      await grant(membershipId, { adults: 1, children: 0 }).expect(201);
      const { id } = await prisma.guestPass.findFirstOrThrow();
      const before = await readEverything();
      await grant(membershipId, { adults: 1, children: 0 }, staffToken).expect(403);
      await voidPass(id, staffToken).expect(403);
      await grant(membershipId, { adults: 1, children: 0 }, otherAdminToken).expect(404);
      await voidPass(id, otherAdminToken).expect(404);
      expect(await readEverything()).toEqual(before);
    });
  });

  describe("voiding a pass", () => {
    it("takes it out of use and logs why", async () => {
      const { membershipId, ids } = await seedHousehold();
      await grant(membershipId, { adults: 0, children: 2 }).expect(201);
      const { id } = await prisma.guestPass.findFirstOrThrow();
      expect((await voidPass(id).expect(200)).body.data.guestPasses).toHaveLength(1);
      expect(await readCounters(membershipId)).toEqual({ total: 1, used: 0 });
      expect(await prisma.memberEditLog.findFirst({ where: { targetType: "guest_pass_void" } })).toMatchObject({
        staffId: adminId, membershipId, changes: { ticketType: "child", note: "Added by mistake" }
      });
      expect((await voidPass(id).expect(409)).body.error.code).toBe("GUEST_PASS_NOT_AVAILABLE");
      expect((await checkIn(membershipId, [ids[0]!], { adults: 0, children: 2 }).expect(403)).body.error.message).toBe("Only 1 child guest pass is left.");
    });

    it("refuses a used pass and a missing note", async () => {
      const { membershipId, ids } = await seedHousehold();
      await grant(membershipId, { adults: 2, children: 0 }).expect(201);
      await checkIn(membershipId, [ids[0]!], { adults: 1, children: 0 }).expect(200);
      const used = await prisma.guestPass.findFirstOrThrow({ where: { status: "used" } });
      const available = await prisma.guestPass.findFirstOrThrow({ where: { status: "available" } });
      await voidPass(used.id).expect(409);
      await voidPass(available.id, adminToken, " ").expect(400);
      expect(await readCounters(membershipId)).toEqual({ total: 2, used: 1 });
    });
  });

  describe("using passes at the gate", () => {
    it("shows what is available when the pass is looked up", async () => {
      const { membershipId, ids } = await seedHousehold();
      await grant(membershipId, { adults: 2, children: 1 }).expect(201);
      const [pass] = (await send("get", `/admin/memberships/${membershipId}/passes`, adminToken).expect(200)).body.data;
      const readAvailable = async () =>
        (await send("post", "/dashboard/pass/lookup", staffToken, { code: pass.code }).expect(200)).body.data.guestPasses;
      expect(await readAvailable()).toEqual({ adults: 2, children: 1 });
      await checkIn(membershipId, [ids[0]!], { adults: 1, children: 1 }).expect(200);
      expect(await readAvailable()).toEqual({ adults: 1, children: 0 });
    });

    it("uses the oldest passes and puts the guests on the first person", async () => {
      const { membershipId, ids } = await seedHousehold();
      await grant(membershipId, { adults: 1, children: 0 }, adminToken, "Old").expect(201);
      await grant(membershipId, { adults: 1, children: 1 }, adminToken, "New").expect(201);

      const done = await checkIn(membershipId, ids, { adults: 1, children: 1 }).expect(200);
      expect(done.body.data.guests).toEqual({ adults: 1, children: 1 });
      const events = await prisma.checkinEvent.findMany({ orderBy: { numGuests: "desc" } });
      expect(events.map(({ personId, numGuests }) => [personId, numGuests])).toEqual([[ids[0], 2], [ids[1], 0]]);

      const used = await prisma.guestPass.findMany({ where: { status: "used" }, orderBy: { ticketType: "asc" } });
      expect(used.map(({ ticketType, note }) => [ticketType, note])).toEqual([["adult", "Old"], ["child", "New"]]);
      for (const pass of used) expect(pass).toMatchObject({ usedAt: events[0]!.checkedInAt, usedCheckinEventId: events[0]!.id });
      expect(await readCounters(membershipId)).toEqual({ total: 3, used: 2 });
    });

    it("refuses everything and changes nothing when one kind is short", async () => {
      const { membershipId, ids } = await seedHousehold();
      await grant(membershipId, { adults: 3, children: 1 }).expect(201);
      const before = await readEverything();
      const refused = await checkIn(membershipId, ids, { adults: 1, children: 2 }).expect(403);
      expect(refused.body.error).toEqual({ code: "INSUFFICIENT_GUEST_PASSES", message: "Only 1 child guest pass is left." });
      expect(await readEverything()).toEqual(before);
    });

    it("lets only one of two tablets use the last pass", async () => {
      const { membershipId, ids } = await seedHousehold();
      await grant(membershipId, { adults: 1, children: 0 }).expect(201);
      const answers = await Promise.all(ids.map((id) => checkIn(membershipId, [id], { adults: 1, children: 0 })));
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 403]);
      expect(await prisma.checkinEvent.count()).toBe(1);
      expect(await readCounters(membershipId)).toEqual({ total: 1, used: 1 });
    });

    it("does not void a pass that the gate uses at the same moment", async () => {
      const { membershipId, ids } = await seedHousehold();
      await grant(membershipId, { adults: 1, children: 0 }).expect(201);
      const { id } = await prisma.guestPass.findFirstOrThrow();
      const [used, voided] = await Promise.all([checkIn(membershipId, [ids[0]!], { adults: 1, children: 0 }), voidPass(id)]);
      expect([used.status, voided.status]).toEqual(used.status === 200 ? [200, 409] : [403, 200]);
      await readCounters(membershipId);
    });

    it("lets no guests in with a household that may not enter", async () => {
      const { membershipId } = await seedHousehold({ status: "INACTIVE" });
      await grant(membershipId, { adults: 1, children: 0 }).expect(201);
      expect((await checkIn(membershipId, [], { adults: 1, children: 0 }).expect(422)).body.error.code).toBe("MEMBERSHIP_NOT_ACTIVE");
      expect(await readCounters(membershipId)).toEqual({ total: 1, used: 0 });
    });

    it("refuses nobody at all, and another club's household", async () => {
      const { membershipId } = await seedHousehold();
      await grant(membershipId, { adults: 1, children: 0 }).expect(201);
      await checkIn(membershipId, [], { adults: 0, children: 0 }).expect(400);
      await checkIn(membershipId, [], { adults: 1, children: 0 }, otherAdminToken).expect(404);
      expect(await prisma.checkinEvent.count()).toBe(0);
    });
  });

  describe("guests who come in after their household", () => {
    it("records one check-in, counts only the guests, and signs them out from Today", async () => {
      const { membershipId, ids } = await seedHousehold({ maxMembers: 2 });
      await grant(membershipId, { adults: 2, children: 1 }).expect(201);
      await checkIn(membershipId, ids).expect(200);
      // The household is full, but guests do not take a member's place.
      await checkIn(membershipId, [], { adults: 2, children: 1 }).expect(200);

      const group = await prisma.checkinEvent.findFirstOrThrow({ where: { personId: null } });
      expect(group).toMatchObject({ clubId, membershipId, numGuests: 3, isActive: true });
      expect(await prisma.guestPass.count({ where: { usedCheckinEventId: group.id, usedAt: group.checkedInAt } })).toBe(3);
      expect(await readToday("summary")).toMatchObject({
        currentlyInPool: 5, currentlyInPoolMembers: 2, currentlyInPoolGuests: 3
      });

      const active = await readToday("active");
      expect(active.persons).toHaveLength(2);
      expect(active.guestGroups).toEqual([
        { checkinEventId: group.id, name: "Reyes Family guests", numGuests: 3, checkedInAt: group.checkedInAt.toISOString() }
      ]);
      const recent = await readToday("recent");
      expect(recent.events[0]).toMatchObject({ personId: null, personName: "Reyes Family guests", numGuests: 3 });
      const activity = (await send("get", "/admin/activity", adminToken).expect(200)).body;
      expect(JSON.stringify(activity)).toContain("Reyes Family guests");

      const signOut = (token: string) => send("post", "/dashboard/signout/manual", token, { scope: "guests", checkinEventId: group.id });
      await signOut(otherAdminToken).expect(404);
      expect((await signOut(staffToken).expect(200)).body.message).toBe("Signed out Reyes Family guests");
      await signOut(staffToken).expect(404);
      expect(await readToday("summary")).toMatchObject({ currentlyInPool: 2, currentlyInPoolGuests: 0 });
      // A guest who left does not get the pass back.
      expect(await readCounters(membershipId)).toEqual({ total: 3, used: 3 });
    });

    it("leaves room for the rest of the household after the guests", async () => {
      const { membershipId, ids } = await seedHousehold({ maxMembers: 2 });
      await grant(membershipId, { adults: 1, children: 0 }).expect(201);
      await checkIn(membershipId, [ids[0]!]).expect(200);
      await checkIn(membershipId, [], { adults: 1, children: 0 }).expect(200);
      await checkIn(membershipId, [ids[1]!]).expect(200);
    });

    it("are refused when no member of their household is in the pool, and nothing changes", async () => {
      const { membershipId } = await seedHousehold();
      const neighbors = await seedHousehold();
      await grant(membershipId, { adults: 1, children: 1 }).expect(201);
      await checkIn(neighbors.membershipId, [neighbors.ids[0]!]).expect(200);
      const before = await readEverything();
      const refused = await checkIn(membershipId, [], { adults: 1, children: 1 }).expect(422);
      expect(refused.body.error).toEqual({
        code: "GUESTS_NEED_MEMBER", message: "Guests come in with a member. Check a family member in first."
      });
      expect(await readEverything()).toEqual(before);
    });

    it("are refused once the last member has left, even when earlier guests are still in the pool", async () => {
      const { membershipId, ids } = await seedHousehold();
      await grant(membershipId, { adults: 2, children: 0 }).expect(201);
      await checkIn(membershipId, [ids[0]!]).expect(200);
      await checkIn(membershipId, [], { adults: 1, children: 0 }).expect(200);
      await send("post", "/dashboard/signout/manual", staffToken, { personId: ids[0] }).expect(200);
      expect((await checkIn(membershipId, [], { adults: 1, children: 0 }).expect(422)).body.error.code).toBe("GUESTS_NEED_MEMBER");
      expect(await readCounters(membershipId)).toEqual({ total: 2, used: 1 });
    });

    it("may come in together with a member when nobody is in the pool yet", async () => {
      const { membershipId, ids } = await seedHousehold();
      await grant(membershipId, { adults: 1, children: 0 }).expect(201);
      await checkIn(membershipId, [ids[1]!], { adults: 1, children: 0 }).expect(200);
      expect(await readCounters(membershipId)).toEqual({ total: 1, used: 1 });
    });

    it("cannot sign out a member by asking for guests", async () => {
      const { membershipId, ids } = await seedHousehold();
      await checkIn(membershipId, [ids[0]!]).expect(200);
      const { id } = await prisma.checkinEvent.findFirstOrThrow();
      await send("post", "/dashboard/signout/manual", staffToken, { scope: "guests", checkinEventId: id }).expect(404);
      await send("post", "/dashboard/signout/manual", staffToken, { scope: "guests" }).expect(400);
    });
  });

  it("refuses guests without a kind for a household with single passes", async () => {
    const { membershipId, ids } = await seedHousehold();
    await grant(membershipId, { adults: 2, children: 0 }).expect(201);
    const before = await readEverything();
    const refused = await send("post", "/dashboard/checkin/manual", staffToken, { personId: ids[0], numGuests: 1 }).expect(422);
    expect(refused.body.error.code).toBe("GUEST_KIND_REQUIRED");
    expect(await readEverything()).toEqual(before);
    await send("post", "/dashboard/checkin/manual", staffToken, { personId: ids[0] }).expect(200);
  });

  it("keeps a household from elsewhere on its own number of passes", async () => {
    const { membership, persons } = await seedMembership({
      clubId, guestPassesTotal: 5, guestPassesUsed: 1, persons: [{ firstName: "Wes", lastName: "Wood" }]
    });
    const before = await readEverything();
    expect((await grant(membership.id, { adults: 1, children: 0 }).expect(422)).body.error.code).toBe("SINGLE_PASSES_NOT_USED");
    expect((await checkIn(membership.id, [], { adults: 1, children: 0 }).expect(422)).body.error.code).toBe("SINGLE_PASSES_NOT_USED");
    expect(await readEverything()).toEqual(before);

    await send("post", "/dashboard/checkin/manual", staffToken, { personId: persons[0]!.id, numGuests: 2 }).expect(200);
    expect(await prisma.membership.findUniqueOrThrow({ where: { id: membership.id } })).toMatchObject({ guestPassesTotal: 5, guestPassesUsed: 3 });
    expect(await prisma.guestPass.count()).toBe(0);
  });
});

describe("Single guest passes in member details (integration)", () => {
  const app = createApp("full");

  it("lists them, and refuses the plain adjustment", async () => {
    await resetDb();
    const clubId = (await seedClub()).id;
    const token = loginToken(await seedStaff({ clubId, role: "ADMIN" }));
    const plain = await seedMembership({ clubId, guestPassesTotal: 2, persons: [{ firstName: "Wes", lastName: "Wood" }] });
    const single = await seedMembership({ clubId, persons: [{ firstName: "Ana", lastName: "Reyes" }] });
    await prisma.membership.update({ where: { id: single.membership.id }, data: { source: "ghl_registration" } });
    const authorize = (pending: request.Test) => pending.set("Authorization", `Bearer ${token}`);
    await authorize(request(app).post(`/api/v1/admin/memberships/${single.membership.id}/guest-passes`))
      .send({ adults: 1, children: 1, note: "Gift" })
      .expect(201);

    const readDetails = async (personId: string) =>
      (await authorize(request(app).get(`/api/v1/members/${personId}`)).expect(200)).body.member.membership;
    expect((await readDetails(plain.persons[0]!.id)).guestPasses).toBeNull();
    const { guestPasses } = await readDetails(single.persons[0]!.id);
    expect(guestPasses.map(({ ticketType, status, usedAt }: Record<string, unknown>) => [ticketType, status, usedAt]).sort()).toEqual([
      ["adult", "available", null],
      ["child", "available", null]
    ]);

    const adjust = (membershipId: string) =>
      authorize(request(app).post(`/api/v1/members/memberships/${membershipId}/passes/adjust`)).send({ quantity: 1, reason: "comp" });
    expect((await adjust(single.membership.id).expect(422)).body.error.code).toBe("SINGLE_PASSES_USED");
    expect((await prisma.membership.findUniqueOrThrow({ where: { id: single.membership.id } })).guestPassesTotal).toBe(2);
    await adjust(plain.membership.id).expect(200);
  });
});

describe("The guest passes migration (integration)", () => {
  it("turns earlier passes of registration households into adult passes, and leaves the others alone", async () => {
    await resetDb();
    const clubId = (await seedClub()).id;
    await seedPricing(clubId, 2026);
    const add = (source: string, guestPassesTotal: number, guestPassesUsed: number) =>
      prisma.membership.create({ data: { clubId, source, guestPassesTotal, guestPassesUsed } });
    const some = await add("ghl_registration", 5, 2);
    const overused = await add("ghl_registration", 1, 3);
    await add("ghl_registration", 0, 0);
    await add("ghl_signup", 10, 4);

    const statements = readFileSync(MIGRATION, "utf8").split(/;\s*$/m).filter((statement) => /^(INSERT|UPDATE) /m.test(statement));
    expect(statements).toHaveLength(2);
    for (const statement of statements) await prisma.$executeRawUnsafe(statement);

    const count = (membershipId: string, status: string) =>
      prisma.guestPass.count({
        where: { membershipId, status, ticketType: "adult", source: "granted", amountCents: 1_000, note: "Added before single passes", usedAt: null }
      });
    expect([await count(some.id, "used"), await count(some.id, "available")]).toEqual([2, 3]);
    expect([await count(overused.id, "used"), await count(overused.id, "available")]).toEqual([3, 0]);
    expect(await prisma.guestPass.count()).toBe(8);
    const counters = await prisma.membership.findMany({ orderBy: { guestPassesTotal: "asc" }, select: { guestPassesTotal: true, guestPassesUsed: true } });
    expect(counters.map(({ guestPassesTotal, guestPassesUsed }) => [guestPassesTotal, guestPassesUsed])).toEqual([[0, 0], [3, 3], [5, 2], [10, 4]]);
  });
});

afterAll(() => prisma.$disconnect());
