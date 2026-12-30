import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  loginCode: { deleteMany: vi.fn() },
  signInLimit: { deleteMany: vi.fn() },
  memberEditLog: { deleteMany: vi.fn() },
  prospect: { findMany: vi.fn(), delete: vi.fn() },
  ingestionJob: { deleteMany: vi.fn() },
  club: { deleteMany: vi.fn() },
  $transaction: vi.fn()
}));
const loggerMock = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }));
const scheduleMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("../../src/lib/logger", () => ({ logger: loggerMock }));
vi.mock("node-cron", () => ({ default: { schedule: scheduleMock } }));

import { cleanupExpiredDemos, runDemoCleanupJob, startDemoCleanupJob } from "../../src/lib/demoCleanup";

describe("cleanupExpiredDemos", () => {
  beforeEach(() => vi.clearAllMocks());

  it("deletes expired jobs, prospects, and demo clubs", async () => {
    prismaMock.prospect.findMany.mockResolvedValue([
      { id: "prospect-1", clubId: "club-1" },
      { id: "prospect-2", clubId: null }
    ]);
    prismaMock.$transaction.mockImplementation((run: (tx: typeof prismaMock) => unknown) => run(prismaMock));

    await expect(cleanupExpiredDemos()).resolves.toEqual({ deleted: 2, failed: 0 });
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(2);
    expect(prismaMock.ingestionJob.deleteMany).toHaveBeenCalledWith({ where: { clubId: "club-1" } });
    expect(prismaMock.prospect.delete).toHaveBeenCalledWith({ where: { id: "prospect-1" } });
    expect(prismaMock.prospect.delete).toHaveBeenCalledWith({ where: { id: "prospect-2" } });
    expect(prismaMock.club.deleteMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.club.deleteMany).toHaveBeenCalledWith({ where: { id: "club-1" } });
  });
});

describe("runDemoCleanupJob", () => {
  beforeEach(() => vi.clearAllMocks());

  it("logs errors instead of throwing from the scheduled job", async () => {
    prismaMock.prospect.findMany.mockRejectedValue(new Error("database unavailable"));

    await expect(runDemoCleanupJob()).resolves.toBeUndefined();
    expect(loggerMock.error).toHaveBeenCalledWith("Demo cleanup failed", { message: "database unavailable" });
  });

  it("clears old login codes even when the main cleanup fails", async () => {
    prismaMock.prospect.findMany.mockRejectedValue(new Error("database unavailable"));
    prismaMock.loginCode.deleteMany.mockResolvedValue({ count: 2 });
    prismaMock.signInLimit.deleteMany.mockResolvedValue({ count: 3 });

    await runDemoCleanupJob();

    expect(prismaMock.loginCode.deleteMany).toHaveBeenCalledWith({ where: { expiresAt: { lt: expect.any(Date) } } });
    expect(loggerMock.info).toHaveBeenCalledWith("Login code cleanup completed", { deleted: 2 });
    expect(loggerMock.info).toHaveBeenCalledWith("Sign-in limit cleanup completed", { deleted: 3 });
  });
});

describe("startDemoCleanupJob", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.DISABLE_DEMO_CLEANUP;
  });

  it("schedules cleanup in New York time", () => {
    startDemoCleanupJob();
    expect(scheduleMock).toHaveBeenCalledWith("30 3 * * *", expect.any(Function), {
      timezone: "America/New_York"
    });
  });
});
