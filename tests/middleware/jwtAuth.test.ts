import type { NextFunction, Request } from "express";
import jwt from "jsonwebtoken";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { findStaff } = vi.hoisted(() => ({ findStaff: vi.fn() }));
vi.mock("../../src/lib/prisma", () => ({ prisma: { staff: { findUnique: findStaff } } }));

import { HttpError } from "../../src/middleware/errorHandler";
import { jwtAuth } from "../../src/middleware/jwtAuth";

const makeReq = (authorization?: string): Request =>
  ({
    header: vi.fn((name: string) => (name === "Authorization" ? authorization : undefined))
  }) as unknown as Request;

const makeRes = () =>
  ({
    locals: {}
  });

describe("jwtAuth", () => {
  const originalJwtSecret = process.env.JWT_SECRET;

  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret";
  });

  afterEach(() => {
    process.env.JWT_SECRET = originalJwtSecret;
    vi.restoreAllMocks();
  });

  it("populates staff locals for a valid token and calls next", () => {
    const token = jwt.sign(
      { sub: "staff_1", clubId: "club_1", email: "staff@example.com", role: "STAFF" },
      "test-secret"
    );
    const req = makeReq(`Bearer ${token}`);
    const res = makeRes();
    const next: NextFunction = vi.fn();

    jwtAuth(req, res as never, next);

    expect(res.locals.staff).toEqual({
      id: "staff_1",
      clubId: "club_1",
      email: "staff@example.com",
      role: "STAFF",
      amr: "pin"
    });
    expect(next).toHaveBeenCalledWith();
  });

  const activeVenderlyAdmin = { isActive: true, isPlatformAdmin: true, accountPasswordHash: "hash", club: { isActive: true } };

  it("reads the database for a Venderly admin only", async () => {
    findStaff.mockReset().mockResolvedValue(activeVenderlyAdmin);
    const claims = { sub: "staff_1", clubId: "club_1", email: "staff@example.com", role: "ADMIN" };
    const run = async (extra: object) => {
      const next = vi.fn();
      jwtAuth(makeReq(`Bearer ${jwt.sign({ ...claims, ...extra }, "test-secret")}`), makeRes() as never, next);
      await vi.waitFor(() => expect(next).toHaveBeenCalledTimes(1));
    };
    await run({});
    expect(findStaff).not.toHaveBeenCalled();
    await run({ platformAdmin: true });
    expect(findStaff).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["removed", { ...activeVenderlyAdmin, isActive: false }],
    ["without the flag", { ...activeVenderlyAdmin, isPlatformAdmin: false }],
    ["invited again and without a password yet", { ...activeVenderlyAdmin, accountPasswordHash: null }],
    ["in a closed club", { ...activeVenderlyAdmin, club: { isActive: false } }],
    ["deleted", null]
  ])("ends the session of a Venderly admin who is %s", async (_state, row) => {
    findStaff.mockResolvedValue(row);
    const token = jwt.sign(
      { sub: "staff_1", clubId: "club_1", email: "staff@example.com", role: "ADMIN", platformAdmin: true },
      "test-secret"
    );
    const next = vi.fn();
    jwtAuth(makeReq(`Bearer ${token}`), makeRes() as never, next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledTimes(1));
    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 401, code: "INVALID_AUTH_TOKEN" });
  });

  it("exposes platformAdmin when the token carries the claim", async () => {
    findStaff.mockResolvedValue(activeVenderlyAdmin);
    const token = jwt.sign(
      { sub: "staff_1", clubId: "club_1", email: "staff@example.com", role: "ADMIN", platformAdmin: true },
      "test-secret"
    );
    const res = makeRes();
    const next: NextFunction = vi.fn();

    jwtAuth(makeReq(`Bearer ${token}`), res as never, next);

    expect(res.locals).toMatchObject({ staff: { id: "staff_1", role: "ADMIN", platformAdmin: true } });
    await vi.waitFor(() => expect(next).toHaveBeenCalledWith());
  });

  it("leaves platformAdmin unset for an admin token without the claim", () => {
    const token = jwt.sign(
      { sub: "staff_1", clubId: "club_1", email: "staff@example.com", role: "ADMIN" },
      "test-secret"
    );
    const res = makeRes();
    const next: NextFunction = vi.fn();

    jwtAuth(makeReq(`Bearer ${token}`), res as never, next);

    expect(res.locals).toEqual({
      staff: { id: "staff_1", clubId: "club_1", email: "staff@example.com", role: "ADMIN", amr: "pin" }
    });
    expect(next).toHaveBeenCalledWith();
  });

  it.each([false, "true", 1, null])("rejects a token whose platformAdmin claim is %j", (platformAdmin) => {
    const token = jwt.sign(
      { sub: "staff_1", clubId: "club_1", email: "staff@example.com", role: "ADMIN", platformAdmin },
      "test-secret"
    );
    const res = makeRes();
    const next: NextFunction = vi.fn();

    jwtAuth(makeReq(`Bearer ${token}`), res as never, next);

    expect(vi.mocked(next).mock.calls[0]?.[0]).toMatchObject({ statusCode: 401, code: "INVALID_AUTH_TOKEN" });
    expect(res.locals).toEqual({});
  });

  it.each(["pin", "email_code", "password+email_code"])("exposes how the person signed in: %s", (amr) => {
    const token = jwt.sign(
      { sub: "staff_1", clubId: "club_1", email: "staff@example.com", role: "ADMIN", amr },
      "test-secret"
    );
    const res = makeRes();

    jwtAuth(makeReq(`Bearer ${token}`), res as never, vi.fn());

    expect(res.locals).toMatchObject({ staff: { amr } });
  });

  it.each([{ amr: "magic" }, { purpose: "password_setup" }, { purpose: "password_challenge" }])(
    "rejects a token with %j, even when every session claim is present",
    (extraClaims) => {
      const token = jwt.sign(
        { sub: "staff_1", clubId: "club_1", email: "staff@example.com", role: "ADMIN", ...extraClaims },
        "test-secret"
      );
      const next: NextFunction = vi.fn();

      jwtAuth(makeReq(`Bearer ${token}`), makeRes() as never, next);

      expect(vi.mocked(next).mock.calls[0]?.[0]).toMatchObject({ statusCode: 401, code: "INVALID_AUTH_TOKEN" });
    }
  );

  it("returns a 401 when the Authorization header is missing", () => {
    const next: NextFunction = vi.fn();

    jwtAuth(makeReq(), makeRes() as never, next);

    const error = vi.mocked(next).mock.calls[0]?.[0];
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ statusCode: 401, code: "MISSING_AUTH_TOKEN" });
  });

  it("returns a 401 for malformed tokens", () => {
    const next: NextFunction = vi.fn();

    jwtAuth(makeReq("Bearer not-a-token"), makeRes() as never, next);

    const error = vi.mocked(next).mock.calls[0]?.[0];
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ statusCode: 401 });
  });

  it("returns a 401 for tokens signed with a different secret", () => {
    const token = jwt.sign(
      { sub: "staff_1", clubId: "club_1", email: "staff@example.com", role: "STAFF" },
      "other-secret"
    );
    const next: NextFunction = vi.fn();

    jwtAuth(makeReq(`Bearer ${token}`), makeRes() as never, next);

    const error = vi.mocked(next).mock.calls[0]?.[0];
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ statusCode: 401 });
  });

  it("returns a 500 when JWT_SECRET is missing", () => {
    delete process.env.JWT_SECRET;
    const next: NextFunction = vi.fn();

    jwtAuth(makeReq("Bearer token"), makeRes() as never, next);

    const error = vi.mocked(next).mock.calls[0]?.[0];
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ statusCode: 500, code: "JWT_SECRET_NOT_CONFIGURED" });
  });
});
