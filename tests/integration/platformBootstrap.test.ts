import bcrypt from "bcrypt";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sendMailMock } = vi.hoisted(() => ({ sendMailMock: vi.fn() }));

vi.mock("../../src/lib/mailer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/mailer")>()),
  sendMail: sendMailMock
}));

import { logger } from "../../src/lib/logger";
import { bootstrapPlatformAdmin } from "../../src/lib/platformBootstrap";
import { prisma } from "../../src/lib/prisma";
import { getTestApp } from "../helpers/app";
import { resetDb } from "../helpers/reset";
import { seedClub, seedStaff } from "../helpers/seed";
import { waitFor } from "../helpers/waitFor";

const EMAIL = "first@example.com";

describe("creating the first Venderly admin at server start (integration)", () => {
  const info = vi.spyOn(logger, "info");
  const warn = vi.spyOn(logger, "warn");
  const error = vi.spyOn(logger, "error");
  const logged = () => [info, warn, error].flatMap((spy) => spy.mock.calls);

  const countRows = async () => ({
    clubs: await prisma.club.count(),
    staff: await prisma.staff.count(),
    auditRows: await prisma.platformAuditLog.count()
  });

  const expectNothingCreated = async (run: () => Promise<void>) => {
    const before = await countRows();
    await run();
    expect(await countRows()).toEqual(before);
  };

  beforeEach(async () => {
    await resetDb();
    vi.clearAllMocks();
    vi.stubEnv("PLATFORM_BOOTSTRAP_EMAIL", EMAIL);
    vi.stubEnv("PLATFORM_BOOTSTRAP_NAME", "Sam Host");
  });

  afterEach(() => {
    // Holds for every case, including the failures.
    expect(JSON.stringify(logged()).toLowerCase()).not.toContain(EMAIL);
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.$disconnect();
  });

  it("creates the internal club, the admin and an audit row, and logs one line", async () => {
    vi.stubEnv("PLATFORM_BOOTSTRAP_EMAIL", "  First@Example.com ");

    await bootstrapPlatformAdmin("pilot");

    const admin = await prisma.staff.findUniqueOrThrow({ where: { email: EMAIL }, include: { club: true } });
    expect(admin).toMatchObject({
      name: "Sam Host",
      role: "ADMIN",
      isActive: true,
      isPlatformAdmin: true,
      accountPasswordHash: null,
      club: { name: "Venderly", slug: "venderly", isInternal: true, isActive: true }
    });
    expect(bcrypt.getRounds(admin.passwordHash)).toBe(10);
    expect(await prisma.platformAuditLog.findMany()).toEqual([
      expect.objectContaining({
        actorStaffId: admin.id,
        action: "platform.bootstrap",
        targetType: "staff",
        targetId: admin.id
      })
    ]);
    expect(logged()).toEqual([["Platform bootstrap created the first Venderly admin"]]);
  });

  it("lets that person sign in with an emailed code and asks for a password", async () => {
    await bootstrapPlatformAdmin("pilot");
    const app = await getTestApp();

    await request(app).post("/api/v1/auth/email/request").send({ email: EMAIL }).expect(200);
    await waitFor(async () => expect(sendMailMock).toHaveBeenCalledOnce());
    const code = /\d{6}/.exec(sendMailMock.mock.calls[0]?.[0].text)?.[0];
    const verified = await request(app).post("/api/v1/auth/email/verify").send({ email: EMAIL, code });
    expect(verified.body.data.passwordSetupRequired).toBe(true);

    const signedIn = await request(app)
      .post("/api/v1/auth/password/setup")
      .send({ setupToken: verified.body.data.setupToken, newPassword: "four unrelated plain words" });
    expect(signedIn.body.data).toMatchObject({ staff: { platformAdmin: true }, club: { isInternal: true } });
  });

  it("uses an internal club that is already there, and a plain name when none is set", async () => {
    vi.stubEnv("PLATFORM_BOOTSTRAP_NAME", "");
    const club = await prisma.club.create({ data: { name: "Venderly", slug: "venderly", isInternal: true } });

    await bootstrapPlatformAdmin("full");

    expect(await prisma.staff.findMany()).toEqual([
      expect.objectContaining({ clubId: club.id, name: "Venderly admin", isPlatformAdmin: true })
    ]);
    expect(await prisma.club.count()).toBe(1);
  });

  it.each([undefined, "", "  "])("does nothing and says nothing when the email is %j", async (email) => {
    vi.stubEnv("PLATFORM_BOOTSTRAP_EMAIL", email);

    await expectNothingCreated(() => bootstrapPlatformAdmin("full"));
    expect(logged()).toEqual([]);
  });

  it("does nothing in demo mode", async () => {
    await expectNothingCreated(() => bootstrapPlatformAdmin("demo"));
    expect(logged()).toEqual([]);
  });

  it.each([
    ["PLATFORM_BOOTSTRAP_EMAIL", "not-an-email"],
    ["PLATFORM_BOOTSTRAP_NAME", "Two\nlines"]
  ])("warns and does nothing when %s is not valid", async (setting, value) => {
    vi.stubEnv(setting, value);

    await expectNothingCreated(() => bootstrapPlatformAdmin("full"));
    expect(warn.mock.calls).toEqual([[`Platform bootstrap skipped: ${setting} is not valid`]]);
  });

  it.each([true, false])("does nothing when a Venderly admin exists (active: %s)", async (isActive) => {
    const staff = await seedStaff({ clubId: (await seedClub()).id, role: "ADMIN", isActive });
    await prisma.staff.update({ where: { id: staff.id }, data: { isPlatformAdmin: true } });

    await expectNothingCreated(() => bootstrapPlatformAdmin("full"));
    expect(logged()).toEqual([["Platform bootstrap skipped: a Venderly admin already exists"]]);
  });

  it.each([EMAIL, "First@Example.com"])("never promotes an existing account saved as %s", async (email) => {
    const staff = await seedStaff({ clubId: (await seedClub()).id, email, role: "ADMIN" });

    await expectNothingCreated(() => bootstrapPlatformAdmin("full"));
    expect(await prisma.staff.findUniqueOrThrow({ where: { id: staff.id } })).toEqual(staff);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("is not stopped by a different address that only looks alike", async () => {
    vi.stubEnv("PLATFORM_BOOTSTRAP_EMAIL", "sam_host@example.com");
    await seedStaff({ clubId: (await seedClub()).id, email: "samxhost@example.com" });

    await bootstrapPlatformAdmin("full");

    expect(await prisma.staff.count({ where: { email: "sam_host@example.com", isPlatformAdmin: true } })).toBe(1);
  });

  it.each([
    ["a customer club", { isInternal: false }],
    ["a closed club", { isInternal: true, isActive: false }]
  ])("warns and does nothing when the venderly slug belongs to %s", async (_what, club) => {
    const saved = await prisma.club.create({ data: { name: "Venderly", slug: "venderly", ...club } });

    await expectNothingCreated(() => bootstrapPlatformAdmin("full"));
    expect(await prisma.club.findUniqueOrThrow({ where: { id: saved.id } })).toEqual(saved);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("creates one admin when several servers start together, even with different emails", async () => {
    const starts = [0, 1, 2, 3, 4].map((server) => {
      vi.stubEnv("PLATFORM_BOOTSTRAP_EMAIL", `server-${server}@example.com`);
      return bootstrapPlatformAdmin("full");
    });
    await Promise.all(starts);

    expect(await countRows()).toEqual({ clubs: 1, staff: 1, auditRows: 1 });
    expect(error).not.toHaveBeenCalled();
  });

  it("logs a database failure without the email, and does not throw", async () => {
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error(`could not save ${EMAIL}`));

    await expectNothingCreated(() => bootstrapPlatformAdmin("full"));
    expect(error).toHaveBeenCalledOnce();
  });
});
