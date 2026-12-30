import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import bcrypt from "bcrypt";
import { z } from "zod";
import { HttpError } from "../middleware/errorHandler";
import { logger } from "./logger";
import { MailerConfigError, sendMail } from "./mailer";
import { prisma } from "./prisma";
import { sessionClubSelect } from "./staffTokens";

const CODE_LIFETIME_MS = 10 * 60 * 1000;
export const MAX_LOGIN_ATTEMPTS = 5;
export const MIN_PASSWORD_LENGTH = 15;
export const MAX_PASSWORD_LENGTH = 128;

export const newPasswordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
  .max(MAX_PASSWORD_LENGTH, `Password must be at most ${MAX_PASSWORD_LENGTH} characters`);

/** Staff who may sign in by email: active admins and platform admins of active clubs. */
export const emailSignInStaff = {
  isActive: true,
  club: { isActive: true },
  OR: [{ role: "ADMIN" }, { isPlatformAdmin: true }]
} satisfies Prisma.StaffWhereInput;

export const signInStaffSelect = {
  id: true,
  clubId: true,
  email: true,
  name: true,
  role: true,
  isPlatformAdmin: true,
  accountPasswordHash: true,
  club: { select: sessionClubSelect }
} satisfies Prisma.StaffSelect;

export type SignInStaff = Prisma.StaffGetPayload<{ select: typeof signInStaffSelect }>;

const getCodeSecret = (): string => {
  const secret = process.env.LOGIN_CODE_SECRET;
  if (!secret) throw new HttpError(500, "LOGIN_CODE_SECRET_NOT_CONFIGURED", "Email sign-in is not configured");
  return secret;
};

/** Call before looking anyone up, so a missing setting fails the same way for every email. */
export const assertLoginCodesConfigured = (): void => {
  getCodeSecret();
};

export const generateLoginCode = (): string => randomInt(0, 1_000_000).toString().padStart(6, "0");

export const hashLoginCode = (code: string): string =>
  createHmac("sha256", getCodeSecret()).update(code).digest("hex");

export const loginCodeMatches = (code: string, codeHash: string): boolean => {
  const actual = Buffer.from(hashLoginCode(code), "hex");
  const expected = Buffer.from(codeHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
};

// bcrypt ignores everything after 72 bytes, so hash first to make the whole password count.
const passwordDigest = (password: string): string => createHash("sha256").update(password).digest("base64");

export const hashAccountPassword = (password: string): Promise<string> => bcrypt.hash(passwordDigest(password), 12);

export const accountPasswordMatches = (password: string, passwordHash: string): Promise<boolean> =>
  bcrypt.compare(passwordDigest(password), passwordHash);

/** Earlier codes keep working until they expire, so an email that arrives late is still useful. */
const createLoginCode = async (email: string): Promise<{ code: string; staffId: string } | null> => {
  const staff = await prisma.staff.findFirst({ where: { email, ...emailSignInStaff }, select: { id: true } });
  if (!staff) return null;

  const code = generateLoginCode();
  await prisma.loginCode.create({
    data: {
      staffId: staff.id,
      codeHash: hashLoginCode(code),
      expiresAt: new Date(Date.now() + CODE_LIFETIME_MS)
    }
  });
  return { code, staffId: staff.id };
};

const echoCodeForLocalTesting = (code: string): void => {
  if (process.env.NODE_ENV !== "production" && process.env.AUTH_DEV_ECHO_CODES === "true") {
    console.log(`[local testing] Sign-in code: ${code}`);
  }
};

/** Never throws: the caller must answer the same way whether or not a code was sent. */
export const sendLoginCode = async (email: string): Promise<void> => {
  let staffId: string | undefined;

  try {
    const created = await createLoginCode(email);
    if (!created) return;

    staffId = created.staffId;
    echoCodeForLocalTesting(created.code);
    await sendMail({
      to: email,
      subject: "Your Splash Manager sign-in code",
      text: [
        `Your sign-in code is ${created.code}`,
        "",
        "It works once and expires in 10 minutes.",
        "If you did not ask for this code, you can ignore this email."
      ].join("\n"),
      html: [
        `<p>Your sign-in code is <strong>${created.code}</strong></p>`,
        "<p>It works once and expires in 10 minutes.<br>If you did not ask for this code, you can ignore this email.</p>"
      ].join("\n")
    });
  } catch (error) {
    // Email and database error messages can contain personal data, so log only the error type.
    const reason =
      error instanceof MailerConfigError ? error.message : error instanceof Error ? error.name : "Unknown error";
    logger.error("Sign-in code could not be sent", { staffId, reason });
  }
};

/**
 * Accepts any unused, unexpired code for the account. Returns null for every failure.
 * Wrong attempts are added up across all of those codes, so asking for more codes buys no more guesses.
 */
export const consumeLoginCode = async (
  email: string,
  code: string
): Promise<{ loginCodeId: string; staff: SignInStaff } | null> => {
  const staff = await prisma.staff.findFirst({ where: { email, ...emailSignInStaff }, select: signInStaffSelect });
  if (!staff) return null;

  return prisma.$transaction(async (tx) => {
    // One guess at a time per account, so guesses sent together cannot all pass before any is counted.
    await tx.$queryRaw`SELECT id FROM staff WHERE id = ${staff.id} FOR UPDATE`;

    const codes = await tx.loginCode.findMany({
      where: { staffId: staff.id, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      select: { id: true, codeHash: true, attempts: true }
    });
    const attempts = codes.reduce((total, saved) => total + saved.attempts, 0);
    if (attempts >= MAX_LOGIN_ATTEMPTS) return null;

    const match = codes.find((saved) => loginCodeMatches(code, saved.codeHash));
    // Failures are kept on the newest code, because it lives longest.
    const newestOther = codes.find((saved) => saved !== match);

    if (!match) {
      if (newestOther) {
        await tx.loginCode.update({ where: { id: newestOther.id }, data: { attempts: { increment: 1 } } });
      }
      return null;
    }

    // attempts restarts at zero because the same row then counts password failures.
    await tx.loginCode.update({ where: { id: match.id }, data: { consumedAt: new Date(), attempts: 0 } });
    if (newestOther && match.attempts > 0) {
      await tx.loginCode.update({ where: { id: newestOther.id }, data: { attempts: { increment: match.attempts } } });
    }
    return { loginCodeId: match.id, staff };
  });
};

/** Checks the password for a code that was already accepted. Returns null for every failure. */
export const consumePasswordChallenge = async (
  challenge: { staffId: string; loginCodeId: string },
  password: string
): Promise<SignInStaff | null> => {
  const usedCode = { id: challenge.loginCodeId, staffId: challenge.staffId, consumedAt: { not: null } };
  // Counted before the password is compared, so parallel guesses cannot exceed the limit.
  const reserved = await prisma.loginCode.updateMany({
    where: { ...usedCode, attempts: { lt: MAX_LOGIN_ATTEMPTS } },
    data: { attempts: { increment: 1 } }
  });
  if (reserved.count !== 1) return null;

  const staff = await prisma.staff.findFirst({
    where: { id: challenge.staffId, ...emailSignInStaff, isPlatformAdmin: true },
    select: signInStaffSelect
  });
  if (!staff?.accountPasswordHash) return null;
  if (!(await accountPasswordMatches(password, staff.accountPasswordHash))) return null;

  // Deleting the row makes the challenge single use.
  const { count } = await prisma.loginCode.deleteMany({ where: usedCode });
  return count === 1 ? staff : null;
};

/** Saves a first password. Returns null if one exists already, so a setup token works only once. */
export const setFirstAccountPassword = async (staffId: string, password: string): Promise<SignInStaff | null> => {
  const canSetPassword = { id: staffId, ...emailSignInStaff, isPlatformAdmin: true, accountPasswordHash: null };
  const staff = await prisma.staff.findFirst({ where: canSetPassword, select: signInStaffSelect });
  if (!staff) return null;

  if (password.trim().toLowerCase() === staff.email.toLowerCase()) {
    throw new HttpError(400, "PASSWORD_MATCHES_EMAIL", "Your password cannot be your email address. Choose another one.");
  }

  const accountPasswordHash = await hashAccountPassword(password);
  return prisma.$transaction(async (tx) => {
    // Checks the account again: it may have changed since the setup token was issued.
    const { count } = await tx.staff.updateMany({ where: canSetPassword, data: { accountPasswordHash } });
    if (count !== 1) return null;

    await tx.platformAuditLog.create({
      data: { actorStaffId: staff.id, action: "staff.password_set", targetType: "staff", targetId: staff.id }
    });
    return staff;
  });
};
