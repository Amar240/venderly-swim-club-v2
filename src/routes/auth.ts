import { setTimeout as delay } from "node:timers/promises";
import { Router, type Request } from "express";
import bcrypt from "bcrypt";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { createDemoRateLimit } from "../middleware/demoRateLimit";
import { HttpError } from "../middleware/errorHandler";
import { isDemoStaffEmail } from "./demoAdminSession";
import {
  assertLoginCodesConfigured,
  consumeLoginCode,
  consumePasswordChallenge,
  MAX_PASSWORD_LENGTH,
  newPasswordSchema,
  sendLoginCode,
  setFirstAccountPassword,
  type SignInStaff
} from "../lib/loginCodes";
import { readChallengeToken, readSetupToken, signChallengeToken, signSetupToken } from "../lib/signInTokens";
import { sessionClubSelect, signStaffToken } from "../lib/staffTokens";

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOGIN_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

const loginAttempts = new Map<string, { count: number; resetAt: number }>();

const loginSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, "PIN must be exactly 4 digits")
});

const getLoginAttemptKey = (req: Request): string => req.ip || req.socket.remoteAddress || "unknown";

const isRateLimited = (key: string, now: number): boolean => {
  const attempts = loginAttempts.get(key);

  if (!attempts) {
    return false;
  }

  if (attempts.resetAt <= now) {
    loginAttempts.delete(key);
    return false;
  }

  return attempts.count >= MAX_FAILED_LOGIN_ATTEMPTS;
};

const recordFailedLogin = (key: string, now: number): void => {
  const attempts = loginAttempts.get(key);

  if (!attempts || attempts.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_ATTEMPT_WINDOW_MS });
    return;
  }

  loginAttempts.set(key, { count: attempts.count + 1, resetAt: attempts.resetAt });
};

export const authRouter = Router();

authRouter.post("/login", async (req, res, next) => {
  try {
    const { pin } = loginSchema.parse(req.body);
    const attemptKey = getLoginAttemptKey(req);
    const now = Date.now();

    if (isRateLimited(attemptKey, now)) {
      throw new HttpError(429, "TOO_MANY_ATTEMPTS", "Too many failed PIN attempts. Please try again later.");
    }

    // PIN login scans active staff of all active clubs (multi-club ready);
    // the issued JWT carries the matched staff member's own clubId.
    const activeStaff = await prisma.staff.findMany({
      where: {
        isActive: true,
        club: { isActive: true }
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        clubId: true,
        email: true,
        passwordHash: true,
        name: true,
        role: true,
        club: { select: sessionClubSelect }
      }
    });

    let staff = null;

    for (const candidate of activeStaff) {
      if (await bcrypt.compare(pin, candidate.passwordHash)) {
        staff = candidate;
        break;
      }
    }

    if (!staff) {
      recordFailedLogin(attemptKey, now);
      throw new HttpError(401, "INVALID_PIN", "Invalid PIN");
    }

    loginAttempts.delete(attemptKey);

    const demoProspect = isDemoStaffEmail(staff.email)
      ? await prisma.prospect.findFirst({
          where: { clubId: staff.clubId, expiresAt: { gt: new Date() } },
          select: { expiresAt: true }
        })
      : null;
    const demoAdmin = Boolean(demoProspect);
    const signed = signStaffToken(staff, {
      amr: "pin",
      demoAdmin,
      expiresAt: demoProspect?.expiresAt,
      maxLifetimeSeconds: 8 * 60 * 60
    });

    res.json({
      status: "ok",
      data: {
        token: signed.token,
        staff: {
          id: staff.id,
          clubId: staff.clubId,
          email: staff.email,
          name: staff.name,
          role: staff.role,
          ...(demoAdmin ? { demoAdmin: true } : {})
        },
        club: staff.club
      }
    });
  } catch (error) {
    next(error);
  }
});

const CODE_REQUEST_WINDOW_MS = 15 * 60 * 1000;
const CODE_REQUEST_RESPONSE_MS = 1_000;

const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address");
const requestCodeSchema = z.object({ email: emailSchema });
const verifyCodeSchema = z.object({
  email: emailSchema,
  code: z.string().trim().regex(/^\d{6}$/, "The code must be 6 digits")
});
const verifyPasswordSchema = z.object({
  challengeToken: z.string().min(1),
  password: z.string().min(1, "Enter your password").max(MAX_PASSWORD_LENGTH, "Password is too long")
});
const setupPasswordSchema = z.object({ setupToken: z.string().min(1), newPassword: newPasswordSchema });

const tooManyCodeRequests = (): HttpError =>
  new HttpError(429, "TOO_MANY_CODE_REQUESTS", "Too many codes were requested. Please wait 15 minutes and try again.");

const codeRequestsPerIp = createDemoRateLimit({
  max: 10,
  windowMs: CODE_REQUEST_WINDOW_MS,
  createError: tooManyCodeRequests
});
const codeRequestsPerEmail = createDemoRateLimit({
  max: 3,
  windowMs: CODE_REQUEST_WINDOW_MS,
  getKey: (req) => requestCodeSchema.parse(req.body).email,
  createError: tooManyCodeRequests
});

// One error for every failed step, so callers cannot tell which check failed.
const signInFailed = (): HttpError =>
  new HttpError(401, "SIGN_IN_FAILED", "Sign-in failed. Check what you entered, or start again with a new code.");

const createEmailSession = (staff: SignInStaff, amr: "email_code" | "password+email_code") => {
  const platformAdmin = amr === "password+email_code" && staff.isPlatformAdmin;
  return {
    token: signStaffToken(staff, { amr, platformAdmin }).token,
    staff: {
      id: staff.id,
      clubId: staff.clubId,
      email: staff.email,
      name: staff.name,
      role: staff.role,
      ...(platformAdmin ? { platformAdmin: true } : {})
    },
    club: staff.club
  };
};

authRouter.post("/email/request", codeRequestsPerIp, codeRequestsPerEmail, async (req, res, next) => {
  try {
    const { email } = requestCodeSchema.parse(req.body);
    assertLoginCodesConfigured();

    // Answer after a fixed wait, not when the work ends: a slower reply would reveal a real account.
    if (!isDemoStaffEmail(email)) void sendLoginCode(email);
    await delay(CODE_REQUEST_RESPONSE_MS);

    res.json({ status: "ok", data: { codeRequested: true } });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/email/verify", async (req, res, next) => {
  try {
    const { email, code } = verifyCodeSchema.parse(req.body);
    const accepted = await consumeLoginCode(email, code);
    if (!accepted) throw signInFailed();

    const { staff, loginCodeId } = accepted;
    if (!staff.isPlatformAdmin) {
      res.json({ status: "ok", data: createEmailSession(staff, "email_code") });
      return;
    }

    res.json({
      status: "ok",
      data: staff.accountPasswordHash
        ? { passwordRequired: true, challengeToken: signChallengeToken(staff.id, loginCodeId) }
        : { passwordSetupRequired: true, setupToken: signSetupToken(staff.id) }
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/password/verify", async (req, res, next) => {
  try {
    const { challengeToken, password } = verifyPasswordSchema.parse(req.body);
    const challenge = readChallengeToken(challengeToken);
    const staff = challenge && (await consumePasswordChallenge(challenge, password));
    if (!staff) throw signInFailed();

    res.json({ status: "ok", data: createEmailSession(staff, "password+email_code") });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/password/setup", async (req, res, next) => {
  try {
    const { setupToken, newPassword } = setupPasswordSchema.parse(req.body);
    const setup = readSetupToken(setupToken);
    const staff = setup && (await setFirstAccountPassword(setup.staffId, newPassword));
    if (!staff) throw signInFailed();

    res.json({ status: "ok", data: createEmailSession(staff, "password+email_code") });
  } catch (error) {
    next(error);
  }
});
