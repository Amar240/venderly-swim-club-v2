import type { Request } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, sendMailMock } = vi.hoisted(() => ({
  prismaMock: {
    $transaction: vi.fn(),
    club: { create: vi.fn(), findUnique: vi.fn() },
    staff: { create: vi.fn(), findUniqueOrThrow: vi.fn() },
    platformAuditLog: { create: vi.fn() }
  },
  sendMailMock: vi.fn()
}));

vi.mock("../../src/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("../../src/lib/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("../../src/lib/mailer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/mailer")>()),
  sendMail: sendMailMock
}));

import { createClub, createClubSchema, inviteAdminSchema, listClubAdmins } from "../../src/handlers/platform";

const validBody = {
  name: "Graylyn Crest",
  slug: "graylyn-crest",
  adminName: "Pat Lee",
  adminEmail: "pat@example.com"
};

describe("createClubSchema", () => {
  it("accepts a body with only the required fields", () => {
    expect(createClubSchema.parse(validBody)).toEqual(validBody);
  });

  it("trims names and normalises the admin email", () => {
    const parsed = createClubSchema.parse({ ...validBody, name: "  Graylyn  ", adminEmail: "  Pat@Example.COM " });
    expect(parsed).toMatchObject({ name: "Graylyn", adminEmail: "pat@example.com" });
  });

  it("drops fields a caller must not set", () => {
    expect(createClubSchema.parse({ ...validBody, isPlatformAdmin: true })).not.toHaveProperty("isPlatformAdmin");
  });

  it.each([
    ["name", "A"],
    ["name", "A".repeat(101)],
    ["name", "Two\nlines"],
    ["slug", "ab"],
    ["slug", "a".repeat(51)],
    ["slug", "Has-Capitals"],
    ["slug", "has space"],
    ["adminName", " P "],
    ["adminEmail", "not-an-email"],
    ["ghlLocationId", " "],
    ["maxCapacity", 0],
    ["maxCapacity", 5001],
    ["maxCapacity", 10.5],
    ["maxCapacity", "100"]
  ])("rejects %s = %j", (field, value) => {
    expect(createClubSchema.safeParse({ ...validBody, [field]: value }).success).toBe(false);
  });
});

describe("inviteAdminSchema", () => {
  it("requires a name and a valid email", () => {
    expect(inviteAdminSchema.safeParse({ adminName: "Pat Lee", adminEmail: "pat@example.com" }).success).toBe(true);
    expect(inviteAdminSchema.safeParse({ adminName: "Pat Lee" }).success).toBe(false);
    expect(inviteAdminSchema.safeParse({ adminEmail: "pat@example.com" }).success).toBe(false);
  });
});

describe("listClubAdmins", () => {
  const runListClubAdmins = async () => {
    const res = { json: vi.fn() };
    const next = vi.fn();
    await listClubAdmins({ params: { id: "club_1" } } as unknown as Request, res as never, next);
    return { res, next };
  };

  it("asks for ADMIN staff of the one club in the URL", async () => {
    prismaMock.club.findUnique.mockResolvedValue({ staff: [] });

    const { res } = await runListClubAdmins();

    expect(prismaMock.club.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "club_1" },
        select: { staff: expect.objectContaining({ where: { role: "ADMIN" } }) }
      })
    );
    expect(res.json).toHaveBeenCalledWith({ status: "ok", data: { admins: [] } });
  });

  it("passes on a 404 for an unknown club", async () => {
    prismaMock.club.findUnique.mockResolvedValue(null);

    const { res, next } = await runListClubAdmins();

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404, code: "CLUB_NOT_FOUND" }));
    expect(res.json).not.toHaveBeenCalled();
  });
});

describe("createClub", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("DASHBOARD_URL", "https://sandbox.example.com");
    prismaMock.$transaction.mockImplementation((run: (tx: typeof prismaMock) => unknown) => run(prismaMock));
    prismaMock.club.create.mockResolvedValue({ id: "club_1", name: validBody.name, slug: validBody.slug });
    prismaMock.staff.create.mockResolvedValue({ id: "staff_2", name: "Pat Lee", email: "pat@example.com" });
    prismaMock.staff.findUniqueOrThrow.mockResolvedValue({ name: "Sam Host" });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const runCreateClub = async () => {
    const res = { locals: { staff: { id: "staff_1" } }, status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    await createClub({ body: validBody } as Request, res as never, next);
    expect(next).not.toHaveBeenCalled();
    return res;
  };

  it("emails the new admin and responds 201 with inviteSent true", async () => {
    const res = await runCreateClub();

    expect(sendMailMock).toHaveBeenCalledTimes(1);
    expect(sendMailMock).toHaveBeenCalledWith(expect.objectContaining({ to: "pat@example.com" }));
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ status: "ok", data: expect.objectContaining({ inviteSent: true }) });
  });

  it("still responds 201, with inviteSent false, when the email fails", async () => {
    sendMailMock.mockRejectedValue(new Error("SES is down"));

    const res = await runCreateClub();

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ status: "ok", data: expect.objectContaining({ inviteSent: false }) });
  });
});
