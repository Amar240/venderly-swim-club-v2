import { setTimeout as delay } from "node:timers/promises";
import { Router } from "express";
import bcrypt from "bcrypt";
import { z } from "zod";
import { getDemoStatus, isDemoStaffEmail } from "../lib/demoAccess";
import { prisma } from "../lib/prisma";
import { recordSignIn } from "../lib/recordSignIn";
import { getClientIp, limitFailures, type LimitKey, reserveAttempt } from "../lib/signInLimits";
import { createDemoRateLimit } from "../middleware/demoRateLimit";
import { HttpError } from "../middleware/errorHandler";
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
import { sessionClubSelect, signStaffToken, toSessionClub } from "../lib/staffTokens";

const clubSlugSchema = z.string().trim().toLowerCase().min(1).max(100);
const clubParamsSchema = z.object({ slug: clubSlugSchema });
const loginSchema = z.object({
  clubSlug: clubSlugSchema,
  pin: z.string().regex(/^\d{6}$/, "The PIN must be exactly 6 digits")
});

const tooManyPinAttempts = (): HttpError =>
  new HttpError(429, "TOO_MANY_ATTEMPTS", "Too many failed PIN attempts. Please wait 15 minutes and try again.");

const clubLookupLimit = createDemoRateLimit({
  max: 120,
  windowMs: 15 * 60 * 1000,
  createError: () => new HttpError(429, "TOO_MANY_REQUESTS", "Too many requests. Please wait 15 minutes and try again.")
});

/** The club, unless it is closed, is the Venderly team's own, or is a demo that has ended. */
const findOpenClub = async (slug: string) => {
  const club = await prisma.club.findFirst({
    where: { slug, isActive: true, isInternal: false },
    select: sessionClubSelect
  });
  if (!club) return null;

  const demo = await getDemoStatus(club.id);
  return demo.isDemo && !demo.expiresAt ? null : { club, demo };
};

const findStaffByPin = async (clubSlug: string, pin: string) => {
  const found = await findOpenClub(clubSlug);
  if (!found) return null;

  const activeStaff = await prisma.staff.findMany({
    where: { clubId: found.club.id, isActive: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, clubId: true, email: true, passwordHash: true, name: true, role: true }
  });

  for (const { passwordHash, ...staff } of activeStaff) {
    if (await bcrypt.compare(pin, passwordHash)) {
      // A demo account must never get a full session, even if its demo record is gone.
      return isDemoStaffEmail(staff.email) && !found.demo.isDemo ? null : { staff, ...found };
    }
  }
  return null;
};

export const authRouter = Router();

// Public: the sign-in page shows the club's name before anyone signs in.
authRouter.get("/clubs/:slug", clubLookupLimit, async (req, res, next) => {
  try {
    const { slug } = clubParamsSchema.parse(req.params);
    const found = await findOpenClub(slug);
    if (!found) throw new HttpError(404, "CLUB_NOT_FOUND", "Club was not found");

    res.json({ status: "ok", data: { club: { name: found.club.name, slug: found.club.slug } } });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/login", async (req, res, next) => {
  try {
    const { clubSlug, pin } = loginSchema.parse(req.body);
    const signedIn = await limitFailures(
      [
        { scope: "pin.ip", key: getClientIp(req) },
        { scope: "pin.club", key: clubSlug }
      ],
      tooManyPinAttempts,
      () => findStaffByPin(clubSlug, pin)
    );
    if (!signedIn) throw new HttpError(401, "INVALID_PIN", "Invalid PIN");

    const { staff, club, demo } = signedIn;
    if (!(await recordSignIn(staff.id))) throw new HttpError(401, "INVALID_PIN", "Invalid PIN");
    const signed = signStaffToken(staff, {
      amr: "pin",
      demoAdmin: demo.isDemo,
      expiresAt: (demo.isDemo && demo.expiresAt) || undefined,
      maxLifetimeSeconds: 8 * 60 * 60
    });

    res.json({
      status: "ok",
      data: {
        token: signed.token,
        staff: { ...staff, ...(demo.isDemo ? { demoAdmin: true } : {}) },
        club: toSessionClub(club)
      }
    });
  } catch (error) {
    next(error);
  }
});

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

const tooManySignInAttempts = (): HttpError =>
  new HttpError(429, "TOO_MANY_ATTEMPTS", "Too many failed attempts. Please wait 15 minutes and try again.");

// One error for every failed step, so callers cannot tell which check failed.
const signInFailed = (): HttpError =>
  new HttpError(401, "SIGN_IN_FAILED", "Sign-in failed. Check what you entered, or start again with a new code.");

const createEmailSession = async (staff: SignInStaff, amr: "email_code" | "password+email_code") => {
  if (!(await recordSignIn(staff.id))) throw signInFailed();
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
    club: toSessionClub(staff.club)
  };
};

authRouter.post("/email/request", async (req, res, next) => {
  try {
    const { email } = requestCodeSchema.parse(req.body);
    assertLoginCodesConfigured();
    // Counted one at a time, so requests refused for the email still count against the address.
    await reserveAttempt([{ scope: "code_request.ip", key: getClientIp(req) }], tooManyCodeRequests);
    await reserveAttempt([{ scope: "code_request.email", key: email }], tooManyCodeRequests);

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
    const accepted = await limitFailures(
      [{ scope: "code_verify.ip", key: getClientIp(req) }],
      tooManySignInAttempts,
      () => consumeLoginCode(email, code)
    );
    if (!accepted) throw signInFailed();

    const { staff, loginCodeId } = accepted;
    if (!staff.isPlatformAdmin) {
      res.json({ status: "ok", data: await createEmailSession(staff, "email_code") });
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
    const keys: LimitKey[] = [{ scope: "password_verify.ip", key: getClientIp(req) }];
    if (challenge) keys.push({ scope: "password_verify.account", key: challenge.staffId });

    const staff = await limitFailures(keys, tooManySignInAttempts, async () =>
      challenge ? consumePasswordChallenge(challenge, password) : null
    );
    if (!staff) throw signInFailed();

    res.json({ status: "ok", data: await createEmailSession(staff, "password+email_code") });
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

    res.json({ status: "ok", data: await createEmailSession(staff, "password+email_code") });
  } catch (error) {
    next(error);
  }
});
