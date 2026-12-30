import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, sendMailMock, loggerMock } = vi.hoisted(() => {
  const mock = {
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
    staff: { findFirst: vi.fn(), updateMany: vi.fn() },
    loginCode: { create: vi.fn(), deleteMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() }
  };
  return { prismaMock: mock, sendMailMock: vi.fn(), loggerMock: { error: vi.fn(), info: vi.fn() } };
});

vi.mock("../../src/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("../../src/lib/logger", () => ({ logger: loggerMock }));
vi.mock("../../src/lib/mailer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/mailer")>()),
  sendMail: sendMailMock
}));

import {
  accountPasswordMatches,
  assertLoginCodesConfigured,
  consumeLoginCode,
  generateLoginCode,
  hashAccountPassword,
  hashLoginCode,
  loginCodeMatches,
  newPasswordSchema,
  sendLoginCode,
  setFirstAccountPassword
} from "../../src/lib/loginCodes";

const staff = { id: "staff_1", email: "pat@example.com", isPlatformAdmin: false, accountPasswordHash: null };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("LOGIN_CODE_SECRET", "test-code-secret");
  prismaMock.$transaction.mockImplementation((run: (tx: typeof prismaMock) => unknown) => run(prismaMock));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("login code generation and hashing", () => {
  it("always makes 6 digits", () => {
    for (let index = 0; index < 500; index += 1) expect(generateLoginCode()).toMatch(/^\d{6}$/);
  });

  it("stores a keyed hash that changes with the secret and matches only the right code", () => {
    const hash = hashLoginCode("012345");

    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(loginCodeMatches("012345", hash)).toBe(true);
    expect(loginCodeMatches("012346", hash)).toBe(false);
    vi.stubEnv("LOGIN_CODE_SECRET", "another-secret");
    expect(hashLoginCode("012345")).not.toBe(hash);
  });

  it("refuses to run without a secret", () => {
    vi.stubEnv("LOGIN_CODE_SECRET", "");
    expect(assertLoginCodesConfigured).toThrow(expect.objectContaining({ code: "LOGIN_CODE_SECRET_NOT_CONFIGURED" }));
  });
});

describe("sendLoginCode", () => {
  const sentCode = () => /\d{6}/.exec(sendMailMock.mock.calls[0]?.[0].text)?.[0] ?? "";

  it("replaces unused codes, saves only a hash with a 10 minute expiry, and emails the code", async () => {
    prismaMock.staff.findFirst.mockResolvedValue({ id: "staff_1" });

    await sendLoginCode("pat@example.com");

    expect(prismaMock.loginCode.deleteMany).toHaveBeenCalledWith({ where: { staffId: "staff_1", consumedAt: null } });
    const { data } = prismaMock.loginCode.create.mock.calls[0]?.[0];
    expect(data.codeHash).toBe(hashLoginCode(sentCode()));
    expect(JSON.stringify(data)).not.toContain(`"${sentCode()}"`);
    expect(Math.abs(data.expiresAt.getTime() - Date.now() - 10 * 60 * 1000)).toBeLessThan(5_000);
    expect(sendMailMock.mock.calls[0]?.[0].to).toBe("pat@example.com");
  });

  it("does nothing for an email that cannot sign in", async () => {
    prismaMock.staff.findFirst.mockResolvedValue(null);

    await sendLoginCode("nobody@example.com");

    expect(prismaMock.loginCode.create).not.toHaveBeenCalled();
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("logs a failed send without the code or the email address", async () => {
    prismaMock.staff.findFirst.mockResolvedValue({ id: "staff_1" });
    sendMailMock.mockRejectedValue(new Error("not verified: pat@example.com"));

    await expect(sendLoginCode("pat@example.com")).resolves.toBeUndefined();

    const logged = JSON.stringify(loggerMock.error.mock.calls);
    expect(loggerMock.error).toHaveBeenCalledTimes(1);
    expect(logged).not.toContain("pat@example.com");
    expect(logged).not.toContain(sentCode());
  });

  it.each([
    { nodeEnv: "development", echo: "true", times: 1 },
    { nodeEnv: "development", echo: "false", times: 0 },
    { nodeEnv: "development", echo: "", times: 0 },
    { nodeEnv: "production", echo: "true", times: 0 }
  ])("prints the code $times times when NODE_ENV=$nodeEnv and echo=$echo", async ({ nodeEnv, echo, times }) => {
    vi.stubEnv("NODE_ENV", nodeEnv);
    vi.stubEnv("AUTH_DEV_ECHO_CODES", echo);
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => undefined);
    prismaMock.staff.findFirst.mockResolvedValue({ id: "staff_1" });

    await sendLoginCode("pat@example.com");

    expect(consoleLog.mock.calls.filter(([line]) => String(line).includes(sentCode()))).toHaveLength(times);
  });
});

describe("consumeLoginCode", () => {
  beforeEach(() => {
    prismaMock.loginCode.findFirst.mockResolvedValue({ id: "code_1", codeHash: hashLoginCode("123456"), staff });
    prismaMock.loginCode.updateMany.mockResolvedValue({ count: 1 });
  });

  it("looks only for the newest unused, unexpired code", async () => {
    prismaMock.loginCode.findFirst.mockResolvedValue(null);

    await expect(consumeLoginCode("pat@example.com", "123456")).resolves.toBeNull();

    const query = prismaMock.loginCode.findFirst.mock.calls[0]?.[0];
    expect(query).toMatchObject({ where: { consumedAt: null }, orderBy: { createdAt: "desc" } });
    expect(Math.abs(query.where.expiresAt.gt.getTime() - Date.now())).toBeLessThan(5_000);
    expect(prismaMock.loginCode.updateMany).not.toHaveBeenCalled();
  });

  it("counts a wrong attempt and does not use up the code", async () => {
    await expect(consumeLoginCode("pat@example.com", "000000")).resolves.toBeNull();

    expect(prismaMock.loginCode.updateMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.loginCode.updateMany).toHaveBeenCalledWith({
      where: { id: "code_1", consumedAt: null, attempts: { lt: 5 } },
      data: { attempts: { increment: 1 } }
    });
  });

  it("refuses the right code once the attempts are used up", async () => {
    prismaMock.loginCode.updateMany.mockResolvedValue({ count: 0 });

    await expect(consumeLoginCode("pat@example.com", "123456")).resolves.toBeNull();
    expect(prismaMock.loginCode.updateMany).toHaveBeenCalledTimes(1);
  });

  it("accepts the right code", async () => {
    await expect(consumeLoginCode("pat@example.com", "123456")).resolves.toEqual({ loginCodeId: "code_1", staff });
  });
});

describe("account passwords", () => {
  it.each([
    [14, false],
    [15, true],
    [128, true],
    [129, false]
  ])("a password of %i characters is allowed: %s", (length, isAllowed) => {
    expect(newPasswordSchema.safeParse("a".repeat(length)).success).toBe(isAllowed);
  });

  it("checks the whole password, beyond bcrypt's 72 byte limit", async () => {
    const start = "a".repeat(80);
    const hash = await hashAccountPassword(`${start}one`);

    expect(await accountPasswordMatches(`${start}one`, hash)).toBe(true);
    expect(await accountPasswordMatches(`${start}two`, hash)).toBe(false);
  });

  it("rejects a password equal to the email, ignoring case", async () => {
    prismaMock.staff.findFirst.mockResolvedValue({ ...staff, isPlatformAdmin: true });

    await expect(setFirstAccountPassword("staff_1", "PAT@example.com")).rejects.toMatchObject({
      statusCode: 400,
      code: "PASSWORD_MATCHES_EMAIL"
    });
    expect(prismaMock.staff.updateMany).not.toHaveBeenCalled();
  });
});
