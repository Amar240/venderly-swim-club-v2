import type { NextFunction, Request } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { staff: { findUnique: vi.fn() } }
}));

vi.mock("../../src/lib/prisma", () => ({ prisma: prismaMock }));

import { HttpError } from "../../src/middleware/errorHandler";
import { platformAuth } from "../../src/middleware/platformAuth";

const runPlatformAuth = async (claims: { platformAdmin?: boolean; demoAdmin?: boolean; amr?: string }) => {
  const next = vi.fn();
  const res = { locals: { staff: { id: "staff_1", role: "ADMIN", amr: "password+email_code", ...claims } } };

  await platformAuth({} as Request, res as never, next as NextFunction);

  expect(next).toHaveBeenCalledTimes(1);
  return next;
};

const expectPlatformAdminRequired = (next: ReturnType<typeof vi.fn>) => {
  const error = next.mock.calls[0]?.[0];
  expect(error).toBeInstanceOf(HttpError);
  expect(error).toMatchObject({
    statusCode: 403,
    code: "PLATFORM_ADMIN_REQUIRED",
    message: "Platform admin access required"
  });
};

describe("platformAuth", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    prismaMock.staff.findUnique.mockResolvedValue({ isActive: true, isPlatformAdmin: true, club: { isActive: true } });
  });

  it("allows an active platform admin and checks their own staff row", async () => {
    const next = await runPlatformAuth({ platformAdmin: true });

    expect(next).toHaveBeenCalledWith();
    expect(prismaMock.staff.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "staff_1" } })
    );
  });

  it("rejects a club admin without the claim before reading the database", async () => {
    expectPlatformAdminRequired(await runPlatformAuth({}));
    expect(prismaMock.staff.findUnique).not.toHaveBeenCalled();
  });

  it.each(["pin", "email_code"])("rejects a %s session even when the claim is present", async (amr) => {
    expectPlatformAdminRequired(await runPlatformAuth({ platformAdmin: true, amr }));
    expect(prismaMock.staff.findUnique).not.toHaveBeenCalled();
  });

  it("rejects a demo admin even when the claim is present", async () => {
    expectPlatformAdminRequired(await runPlatformAuth({ platformAdmin: true, demoAdmin: true }));
    expect(prismaMock.staff.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    { reason: "the flag was revoked", row: { isActive: true, isPlatformAdmin: false, club: { isActive: true } } },
    { reason: "the staff member is inactive", row: { isActive: false, isPlatformAdmin: true, club: { isActive: true } } },
    { reason: "their home club is closed", row: { isActive: true, isPlatformAdmin: true, club: { isActive: false } } },
    { reason: "the staff row no longer exists", row: null }
  ])("rejects a valid claim when $reason", async ({ row }) => {
    prismaMock.staff.findUnique.mockResolvedValue(row);

    expectPlatformAdminRequired(await runPlatformAuth({ platformAdmin: true }));
  });

  it("passes a database failure on as an error instead of allowing access", async () => {
    const databaseError = new Error("database unavailable");
    prismaMock.staff.findUnique.mockRejectedValue(databaseError);

    const next = await runPlatformAuth({ platformAdmin: true });

    expect(next).toHaveBeenCalledWith(databaseError);
  });
});
