import type { GhlErrorName } from "./ghlClient";

/*
 * When a welcome email is still due, and how it is going. Each row of member_emails is one try. It is
 * written before the email is sent, so a try that a restart cut short still counts.
 */

export type MemberEmailKind = "welcome" | "link_requested";
export type MemberEmailVia = "ghl" | "ses";

/** Why a try failed. frontend/src/lib/welcomeEmail.ts puts each of these into words. */
export type MemberEmailError =
  | GhlErrorName
  | "not_connected"
  | "not_configured"
  | "link_unreadable"
  | "no_address"
  | "email_service_failed"
  | "not_finished"
  | "unknown";

export type MemberEmailTry = { status: string; error: string | null; createdAt: Date };

export type WelcomeEmail = {
  state: "not_sent" | "sending" | "sent" | "failed";
  sentAt: Date | null;
  error: string | null;
  willTryAgain: boolean;
};

export const MAX_WELCOME_TRIES = 3;
// A try takes under a minute at worst: see the waits and timeouts in ghlClient.ts.
const LONGEST_TRY_MS = 2 * 60_000;
// So the job does not use up two tries within the same run.
const PAUSE_BETWEEN_TRIES_MS = 5 * 60_000;

/** Anything but exactly "ses" means GoHighLevel. */
export const getMemberEmailVia = (): MemberEmailVia => (process.env.MEMBER_EMAIL_VIA === "ses" ? "ses" : "ghl");

export const isBeingSent = (tries: MemberEmailTry[], now: number): boolean =>
  tries.some(({ error, createdAt }) => error === "not_finished" && now - createdAt.getTime() < LONGEST_TRY_MS);

/** Pressing "Send welcome emails" gives every household its tries back, so only later ones count. */
const countFailedTries = (tries: MemberEmailTry[], startedAt: Date | null): number =>
  tries.filter(({ status, createdAt }) => status === "failed" && (!startedAt || createdAt >= startedAt)).length;

export const hasTriesLeft = (tries: MemberEmailTry[], startedAt: Date | null): boolean =>
  countFailedTries(tries, startedAt) < MAX_WELCOME_TRIES;

/**
 * Where an active household without a welcome email stands: "waiting" for a Venderly admin to press the
 * button, "due" for the timed job, or "stopped" after its last try.
 */
export const getWelcomeStanding = (tries: MemberEmailTry[], startedAt: Date | null): "waiting" | "due" | "stopped" => {
  if (!hasTriesLeft(tries, startedAt)) return "stopped";
  // A try was made, so this household became active after welcome emails existed.
  return startedAt || tries.length > 0 ? "due" : "waiting";
};

export const isReadyForNextTry = (tries: MemberEmailTry[], now: number): boolean =>
  tries.every(({ createdAt }) => now - createdAt.getTime() >= PAUSE_BETWEEN_TRIES_MS);

/** `tries` has the newest first. */
export const describeWelcomeEmail = (tries: MemberEmailTry[], startedAt: Date | null, now: number): WelcomeEmail => {
  const [latest] = tries;
  const sentAt = tries.find(({ status }) => status === "sent")?.createdAt ?? null;
  if (!latest) return { state: "not_sent", sentAt, error: null, willTryAgain: false };
  if (latest.status === "sent") return { state: "sent", sentAt, error: null, willTryAgain: false };
  if (isBeingSent(tries, now)) return { state: "sending", sentAt, error: null, willTryAgain: false };
  return {
    state: "failed",
    sentAt,
    error: latest.error,
    willTryAgain: sentAt === null && hasTriesLeft(tries, startedAt)
  };
};
