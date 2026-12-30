import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { runDemoCleanupJob } from "../../src/lib/demoCleanup";
import { logger } from "../../src/lib/logger";
import { prisma } from "../../src/lib/prisma";
import { resetDb } from "../helpers/reset";
import { seedMembership, seedStaff } from "../helpers/seed";

const seedExpiredDemo = async (slug: string) => {
  const club = await prisma.club.create({ data: { name: slug, slug } });
  await prisma.prospect.create({
    data: {
      clubName: slug,
      contactName: "Owner",
      email: "owner@example.com",
      clubId: club.id,
      expiresAt: new Date(Date.now() - 1_000)
    }
  });
  const staff = await seedStaff({ clubId: club.id, role: "ADMIN" });
  return { club, staff };
};

const addMemberEdit = async (clubId: string, staffId: string) => {
  const { membership, persons } = await seedMembership({ clubId, persons: [{ firstName: "Test", lastName: "Member" }] });
  await prisma.memberEditLog.create({
    data: {
      clubId,
      staffId,
      personId: persons[0]?.id,
      membershipId: membership.id,
      targetType: "person",
      targetLabel: "Test Member",
      changes: {}
    }
  });
};

describe("Demo cleanup (integration)", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("deletes an expired demo whose visitor edited a member", async () => {
    const { club, staff } = await seedExpiredDemo("edited-demo");
    await addMemberEdit(club.id, staff.id);

    await runDemoCleanupJob();

    expect(await prisma.club.count()).toBe(0);
    expect(await prisma.memberEditLog.count()).toBe(0);
    expect(await prisma.person.count()).toBe(0);
    expect(await prisma.prospect.count()).toBe(0);
  });

  it("deletes the other demos when one cannot be deleted, and logs both counts", async () => {
    const stuck = await seedExpiredDemo("stuck-demo");
    await addMemberEdit(stuck.club.id, stuck.staff.id);
    // An audit row must never be deleted, so it blocks deleting this club.
    await prisma.platformAuditLog.create({
      data: { actorStaffId: stuck.staff.id, action: "test", targetType: "club", targetId: stuck.club.id }
    });
    await seedExpiredDemo("second-demo");
    await seedExpiredDemo("third-demo");
    const info = vi.spyOn(logger, "info");

    await runDemoCleanupJob();

    expect(await prisma.club.findMany({ select: { slug: true } })).toEqual([{ slug: "stuck-demo" }]);
    // Nothing of the failed demo is half deleted, so the next run can try it again.
    expect(await prisma.prospect.count()).toBe(1);
    expect(await prisma.memberEditLog.count()).toBe(1);
    expect(info).toHaveBeenCalledWith("Demo cleanup completed", { deleted: 2, failed: 1 });
  });

  it("leaves active demos and real clubs alone", async () => {
    await prisma.club.create({ data: { name: "Real", slug: "real" } });
    const { club } = await seedExpiredDemo("active-demo");
    await prisma.prospect.updateMany({ where: { clubId: club.id }, data: { expiresAt: new Date(Date.now() + 60_000) } });

    await runDemoCleanupJob();

    expect(await prisma.club.count()).toBe(2);
  });
});
