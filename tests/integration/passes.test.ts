import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/lib/prisma";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedStaff } from "../helpers/seed";

type Pass = { id: string; name: string; kind: string; code: string };
type HouseholdState = { status?: "ACTIVE" | "INACTIVE" | "SUSPENDED"; paymentStatus?: string; maxMembers?: number };

const PEOPLE = [
  { firstName: "Ana", lastName: "Reyes", relationship: "self", isPrimary: true },
  { firstName: "Ben", lastName: "Reyes", relationship: "family_member", age: 12 },
  { firstName: "Cal", lastName: "Stone", relationship: "babysitter" }
];

describe.each(["full", "pilot"])("Passes at the gate in %s mode (integration)", (mode) => {
  const app = createApp(mode);
  let clubId: string;
  let adminToken: string;
  let staffToken: string;
  let otherStaffToken: string;
  let otherAdminToken: string;
  let otherClubId: string;
  /** Every log line. No test may put a pass code in it. */
  let logged: string[];

  const send = (method: "get" | "post", path: string, token: string | null, body?: object) => {
    const pending = request(app)[method](`/api/v1${path}`);
    if (token) pending.set("Authorization", `Bearer ${token}`);
    return pending.send(body);
  };
  const getPasses = (membershipId: string, token: string | null = adminToken) =>
    send("get", `/admin/memberships/${membershipId}/passes`, token);
  const replace = (personId: string, token: string | null = adminToken) =>
    send("post", `/admin/persons/${personId}/pass/replace`, token);
  const lookUp = (code: unknown, token: string | null = staffToken) => send("post", "/dashboard/pass/lookup", token, { code });
  const checkIn = (membershipId: string, personIds: string[], token: string | null = staffToken) =>
    send("post", "/dashboard/checkin/household", token, { membershipId, personIds });
  const checkInByHand = (personId: string) => send("post", "/dashboard/checkin/manual", staffToken, { personId });

  const seedHousehold = async (state: HouseholdState = {}, club = clubId) => {
    const membership = await prisma.membership.create({
      data: { clubId: club, source: "ghl_registration", maxMembers: 8, paymentStatus: "paid", ...state }
    });
    const ids: string[] = [];
    for (const person of PEOPLE) {
      ids.push((await prisma.person.create({ data: { ...person, clubId: club, membershipId: membership.id } })).id);
    }
    return { membershipId: membership.id, ids };
  };
  const readPasses = async (membershipId: string): Promise<Pass[]> => (await getPasses(membershipId).expect(200)).body.data;
  const countInPool = () => prisma.checkinEvent.count({ where: { isActive: true } });

  beforeEach(async () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    logged = [];
    for (const method of ["log", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((line: unknown) => void logged.push(String(line)));
    }
    await resetDb();
    clubId = (await seedClub()).id;
    adminToken = loginToken(await seedStaff({ clubId, role: "ADMIN" }));
    staffToken = loginToken(await seedStaff({ clubId }));
    otherClubId = (await prisma.club.create({ data: { name: "Other Club", slug: "other-club" } })).id;
    otherAdminToken = loginToken(await seedStaff({ clubId: otherClubId, role: "ADMIN" }));
    otherStaffToken = loginToken(await seedStaff({ clubId: otherClubId }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe("for club admins", () => {
    it("makes each person's pass once and shows the same one again", async () => {
      const { membershipId, ids } = await seedHousehold();
      const first = await getPasses(membershipId).expect(200);
      expect(first.headers["cache-control"]).toBe("no-store");
      const code = expect.stringMatching(/^SM1\.[A-Za-z0-9_-]{32}$/);
      expect(first.body.data).toEqual([
        { id: ids[0], name: "Ana Reyes", kind: "adult", code },
        { id: ids[1], name: "Ben Reyes", kind: "child", code },
        { id: ids[2], name: "Cal Stone", kind: "babysitter", code }
      ]);
      expect(await readPasses(membershipId)).toEqual(first.body.data);
      expect(await prisma.personPass.count()).toBe(3);
    });

    it("gives two admins who ask at the same moment the same passes", async () => {
      const { membershipId } = await seedHousehold();
      const answers = await Promise.all(Array.from({ length: 5 }, () => getPasses(membershipId)));
      for (const answer of answers) expect(answer.body).toEqual(answers[0]!.body);
      expect(await prisma.personPass.count()).toBe(3);
    });

    it("makes only the missing pass when someone joins, and leaves out people who left", async () => {
      const { membershipId, ids } = await seedHousehold();
      const before = await readPasses(membershipId);
      await prisma.person.update({ where: { id: ids[2] }, data: { status: "INACTIVE" } });
      await prisma.person.create({ data: { clubId, membershipId, firstName: "Dee", lastName: "Reyes", age: 5 } });
      const after = await readPasses(membershipId);
      expect(after.map(({ name }) => name)).toEqual(["Ana Reyes", "Ben Reyes", "Dee Reyes"]);
      expect(after.slice(0, 2)).toEqual(before.slice(0, 2));
      await lookUp(before[2]!.code).expect(404);
    });

    it("stops the old pass at once when it is replaced", async () => {
      const { membershipId, ids } = await seedHousehold();
      const [old, untouched] = await readPasses(membershipId);
      await lookUp(old!.code).expect(200);

      const replaced = await replace(ids[0]!).expect(200);
      expect(replaced.headers["cache-control"]).toBe("no-store");
      expect(replaced.body.data).toEqual({ ...old, code: expect.stringMatching(/^SM1\./) });
      expect(replaced.body.data.code).not.toBe(old!.code);

      await lookUp(old!.code).expect(404);
      await lookUp(replaced.body.data.code).expect(200);
      await lookUp(untouched!.code).expect(200);
      expect((await readPasses(membershipId))[0]).toEqual(replaced.body.data);
      expect(await prisma.personPass.count()).toBe(3);
      expect((await prisma.personPass.findUniqueOrThrow({ where: { personId: ids[0] } })).replacedAt).not.toBeNull();
    });

    it("never puts a code in a log line, an edit-log row or the passes table", async () => {
      const { membershipId, ids } = await seedHousehold();
      const [old] = await readPasses(membershipId);
      const { code } = (await replace(ids[0]!)).body.data as Pass;
      await lookUp(old!.code);
      await lookUp(code);

      const edits = await prisma.memberEditLog.findMany();
      expect(edits).toEqual([expect.objectContaining({ targetType: "pass_replace", personId: ids[0], membershipId, targetLabel: "Ana Reyes" })]);
      const kept = JSON.stringify([logged, edits, await prisma.personPass.findMany()]);
      for (const secret of [old!.code, code]) expect(kept).not.toContain(secret.slice(4));
    });

    it("refuses pool staff, and finds nothing in another club", async () => {
      const { membershipId, ids } = await seedHousehold();
      for (const response of [await getPasses(membershipId, staffToken), await replace(ids[0]!, staffToken)]) {
        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe("ADMIN_REQUIRED");
      }
      await getPasses(membershipId, null).expect(401);
      await getPasses(membershipId, otherAdminToken).expect(404);
      await replace(ids[0]!, otherAdminToken).expect(404);
      expect(await prisma.personPass.count()).toBe(0);
      expect(await prisma.memberEditLog.count()).toBe(0);
    });

    it("says so when the saved passes were sealed with another key", async () => {
      const { membershipId } = await seedHousehold();
      await readPasses(membershipId);
      vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
      expect((await getPasses(membershipId).expect(409)).body.error.code).toBe("PASS_UNREADABLE");
    });

    it.each(["", "not-a-key"])("answers 503 when the encryption key is %o", async (key) => {
      const { membershipId, ids } = await seedHousehold();
      const [pass] = await readPasses(membershipId);
      vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", key);
      for (const response of [await getPasses(membershipId), await replace(ids[0]!), await lookUp(pass!.code)]) {
        expect(response.status).toBe(503);
        expect(response.body.error).toEqual({
          code: "INTEGRATIONS_NOT_CONFIGURED",
          message: "This server is not set up for passes yet. Ask Venderly to set the encryption key."
        });
      }
    });
  });

  describe("looking up a pass", () => {
    it("shows an active household and who is in the pool, and nothing private", async () => {
      const { membershipId, ids } = await seedHousehold();
      const passes = await readPasses(membershipId);
      await checkInByHand(ids[0]!).expect(200);

      const found = await lookUp(`  ${passes[1]!.code}\n`).expect(200);
      expect(found.body.data).toEqual({
        membershipId,
        name: "Reyes Family",
        canEnter: true,
        refusal: null,
        personId: ids[1],
        guestPasses: { adults: 0, children: 0 },
        people: [
          { id: ids[0], firstName: "Ana", lastName: "Reyes", kind: "adult", isInPool: true },
          { id: ids[1], firstName: "Ben", lastName: "Reyes", kind: "child", isInPool: false },
          { id: ids[2], firstName: "Cal", lastName: "Stone", kind: "babysitter", isInPool: false }
        ]
      });
    });

    it.each([
      ["INACTIVE", "awaiting_payment", "Awaiting payment"],
      ["INACTIVE", "needs_review", "Needs review by the office"],
      ["SUSPENDED", "paid", "Membership not active"]
    ] as const)("says why a household that is %s with %s may not enter", async (status, paymentStatus, refusal) => {
      const { membershipId, ids } = await seedHousehold({ status, paymentStatus });
      const [pass] = await readPasses(membershipId);
      expect((await lookUp(pass!.code).expect(200)).body.data).toMatchObject({ canEnter: false, refusal });
      expect((await checkIn(membershipId, [ids[0]!]).expect(422)).body.error.code).toBe("MEMBERSHIP_NOT_ACTIVE");
      expect(await countInPool()).toBe(0);
    });

    it("answers unknown, replaced, other-club and misread codes in exactly the same way", async () => {
      const mine = await seedHousehold();
      const [replacedPass] = await readPasses(mine.membershipId);
      await replace(mine.ids[0]!).expect(200);
      const theirs = await seedHousehold({}, otherClubId);
      const [theirPass] = (await getPasses(theirs.membershipId, otherAdminToken).expect(200)).body.data as Pass[];
      await lookUp(theirPass!.code, otherStaffToken).expect(200);

      const unknown = `SM1.${randomBytes(24).toString("base64url")}`;
      for (const code of [unknown, replacedPass!.code, theirPass!.code, "hello"]) {
        const missed = await lookUp(code);
        expect(missed.status).toBe(404);
        expect(missed.body).toEqual({ status: "error", error: { code: "PASS_NOT_FOUND", message: "This pass was not found" } });
      }
    });

    it("counts only failed look-ups, for each staff member apart", async () => {
      const { membershipId } = await seedHousehold();
      const [pass] = await readPasses(membershipId);
      for (let count = 0; count < 3; count += 1) await lookUp(pass!.code).expect(200);

      const misses = await Promise.all(Array.from({ length: 60 }, () => lookUp("wrong")));
      expect(misses.every(({ status }) => status === 404)).toBe(true);
      expect((await lookUp("wrong").expect(429)).body.error.code).toBe("TOO_MANY_ATTEMPTS");
      await lookUp(pass!.code).expect(429);
      await lookUp(pass!.code, adminToken).expect(200);
    });

    it("needs a sign-in and a code", async () => {
      await lookUp("SM1.x", null).expect(401);
      for (const code of [undefined, "", 5, "x".repeat(501)]) await lookUp(code).expect(400);
    });
  });

  describe("checking a household in", () => {
    it("checks in everyone ticked, with no guests, as the staff member who scanned", async () => {
      const { membershipId, ids } = await seedHousehold();
      const done = await checkIn(membershipId, [ids[0]!, ids[1]!, ids[0]!]).expect(200);
      expect(done.body.data.checkedIn).toEqual([
        { personId: ids[0], name: "Ana Reyes" },
        { personId: ids[1], name: "Ben Reyes" }
      ]);
      const events = await prisma.checkinEvent.findMany();
      expect(events).toHaveLength(2);
      for (const event of events) {
        expect(event).toMatchObject({ clubId, membershipId, source: "gate_scan", numGuests: 0, isActive: true });
        expect(event.staffId).not.toBeNull();
      }
    });

    it("checks in nobody when one of them is already in the pool, and says who", async () => {
      const { membershipId, ids } = await seedHousehold();
      await checkInByHand(ids[1]!).expect(200);
      const refused = await checkIn(membershipId, ids).expect(409);
      expect(refused.body.error).toEqual({ code: "ALREADY_CHECKED_IN", message: "Ben Reyes is already checked in" });
      expect(await countInPool()).toBe(1);
      expect((await checkInByHand(ids[1]!).expect(409)).body.error.message).toBe("Member is already checked in");
    });

    it("checks in nobody when one of them belongs to another household", async () => {
      const { membershipId, ids } = await seedHousehold();
      const neighbors = await seedHousehold();
      const refused = await checkIn(membershipId, [ids[0]!, neighbors.ids[0]!]).expect(404);
      expect(refused.body.error.code).toBe("PERSON_NOT_FOUND");
      expect(await countInPool()).toBe(0);
    });

    it("checks in nobody when that would put the household over its size", async () => {
      const { membershipId, ids } = await seedHousehold({ maxMembers: 3 });
      // Someone who has since been removed from the household is still in the pool.
      await prisma.checkinEvent.create({ data: { clubId, membershipId, source: "test_seed" } });
      expect((await checkIn(membershipId, ids).expect(403)).body.error.code).toBe("MEMBERSHIP_AT_CAPACITY");
      expect(await countInPool()).toBe(1);
      await checkIn(membershipId, ids.slice(0, 2)).expect(200);
      expect((await checkInByHand(ids[2]!).expect(403)).body.error.code).toBe("MEMBERSHIP_AT_CAPACITY");
    });

    it("lets only one of two tablets check the same family in", async () => {
      const { membershipId, ids } = await seedHousehold();
      const statuses = (await Promise.all([checkIn(membershipId, ids), checkIn(membershipId, ids)])).map(({ status }) => status);
      expect(statuses.sort()).toEqual([200, 409]);
      expect(await countInPool()).toBe(3);
    });

    it("refuses staff of another club, no sign-in, and nobody ticked", async () => {
      const { membershipId, ids } = await seedHousehold();
      await checkIn(membershipId, [ids[0]!], otherStaffToken).expect(404);
      await checkIn(membershipId, [ids[0]!], null).expect(401);
      await checkIn(membershipId, []).expect(400);
      expect(await countInPool()).toBe(0);
    });
  });
});

afterAll(() => prisma.$disconnect());
