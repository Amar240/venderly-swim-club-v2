import { createHash } from "node:crypto";
import type { Request } from "express";
import { HttpError } from "../middleware/errorHandler";
import { logger } from "./logger";
import { prisma } from "./prisma";

const MINUTE_MS = 60 * 1000;
const WINDOW_MS = 15 * MINUTE_MS;

/**
 * How many attempts each address, club or account gets every 15 minutes, or in the window below.
 * Counts live in the database, so a restart or a second server cannot reset them.
 */
const MAX_ATTEMPTS = {
  "pin.ip": 5,
  // Higher than the address limit, so one person's mistakes cannot lock out a whole club.
  "pin.club": 20,
  "code_request.ip": 10,
  "code_request.email": 3,
  // Wrong codes per account are counted on the codes themselves: see consumeLoginCode.
  "code_verify.ip": 20,
  "password_verify.ip": 20,
  "password_verify.account": 10,
  // GoHighLevel sends every club's webhooks from the same addresses, so this counts address and location together.
  "webhook.ip_location": 30,
  // Per staff member, because every tablet at a club shares one address.
  "pass_lookup.staff": 60,
  "member_link.ip": 30,
  "member_recover.ip": 10,
  "member_recover.household": 3
} as const;

type LimitScope = keyof typeof MAX_ATTEMPTS;

const LONGER_WINDOWS_MS: Partial<Record<LimitScope, number>> = {
  "member_recover.ip": 60 * MINUTE_MS,
  "member_recover.household": 24 * 60 * MINUTE_MS
};

export type LimitKey = { scope: LimitScope; key: string };
type Reservation = { scope: LimitScope; keyHash: string; resetsAt: Date };

export const getClientIp = (req: Request): string => req.ip || req.socket.remoteAddress || "unknown";

// Hashed, so the table holds no email or IP address in plain text.
const hashKey = (key: string): string => createHash("sha256").update(key).digest("hex");

/** Counts one attempt, or returns null when none are left. One statement, so parallel guesses cannot slip past. */
const reserveOne = async ({ scope, key }: LimitKey): Promise<Reservation | null> => {
  const keyHash = hashKey(key);
  const now = new Date();
  const rows = await prisma.$queryRaw<{ resets_at: Date }[]>`
    INSERT INTO sign_in_limits AS saved (scope, key_hash, count, resets_at)
    VALUES (${scope}, ${keyHash}, 1, ${new Date(now.getTime() + (LONGER_WINDOWS_MS[scope] ?? WINDOW_MS))})
    ON CONFLICT (scope, key_hash) DO UPDATE SET
      count = CASE WHEN saved.resets_at <= ${now} THEN 1 ELSE saved.count + 1 END,
      resets_at = CASE WHEN saved.resets_at <= ${now} THEN EXCLUDED.resets_at ELSE saved.resets_at END
    WHERE saved.resets_at <= ${now} OR saved.count < ${MAX_ATTEMPTS[scope]}
    RETURNING resets_at`;
  return rows[0] ? { scope, keyHash, resetsAt: rows[0].resets_at } : null;
};

/** Gives back only this attempt. Failures already counted stay counted. */
const release = async (reservations: Reservation[]): Promise<void> => {
  for (const { scope, keyHash, resetsAt } of reservations) {
    await prisma.signInLimit.updateMany({
      where: { scope, keyHash, resetsAt, count: { gt: 0 } },
      data: { count: { decrement: 1 } }
    });
  }
};

/** Counts one attempt against every key, or throws when any of them has none left. */
export const reserveAttempt = async (keys: LimitKey[], tooMany: () => HttpError): Promise<Reservation[]> => {
  const reservations: Reservation[] = [];
  for (const key of keys) {
    const reservation = await reserveOne(key);
    if (!reservation) {
      await release(reservations);
      throw tooMany();
    }
    reservations.push(reservation);
  }
  return reservations;
};

/**
 * Runs one sign-in check and counts it only if it fails. The attempt is counted before the check
 * and given back afterwards, so guesses sent together cannot all pass before any is counted.
 * `check` returns null for a wrong guess.
 */
export const limitFailures = async <T>(
  keys: LimitKey[],
  tooMany: () => HttpError,
  check: () => Promise<T | null>
): Promise<T | null> => {
  const reservations = await reserveAttempt(keys, tooMany);
  const result = await check();
  if (result !== null) await release(reservations);
  return result;
};

export const runSignInLimitCleanup = async (): Promise<void> => {
  try {
    const { count } = await prisma.signInLimit.deleteMany({ where: { resetsAt: { lt: new Date() } } });
    logger.info("Sign-in limit cleanup completed", { deleted: count });
  } catch (error) {
    logger.error("Sign-in limit cleanup failed", { reason: error instanceof Error ? error.name : "Unknown error" });
  }
};
