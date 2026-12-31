import cron from "node-cron";
import { confirmPaymentInBackground } from "../services/paymentConfirmation";
import { GHL_PROVIDER } from "./ghlToken";
import { logger } from "./logger";
import { PAYMENT_REVIEW_REASONS } from "./paymentReview";
import { prisma } from "./prisma";

const CONFIRMATION_CRON = "*/10 * * * *"; // Every 10 minutes
const CONFIRMATION_TIME_ZONE = "America/New_York";
const MAX_PER_RUN = 25;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
// Any fixed number works, as long as nothing else in this database locks the same one.
const JOB_LOCK = 720_302;
// No new household is started after 5 minutes. One takes under a minute at worst, so the work
// ends well before the lock's transaction does.
const START_LIMIT_MS = 5 * 60_000;
const LOCK_LIMIT_MS = 8 * 60_000;

const listWaitingMemberships = (now: number) =>
  prisma.membership.findMany({
    where: {
      source: "ghl_registration",
      paymentStatus: { in: ["awaiting_payment", "needs_review"] },
      payments: { none: {} },
      submittedAt: { gte: new Date(now - MAX_AGE_MS) },
      // Clubs that cannot be checked must not take up the places of those that can.
      club: { isActive: true, ghlLocationId: { not: null }, integrations: { some: { provider: GHL_PROVIDER } } },
      // Awaiting payment with one of these reasons means that a person settled it. That stands.
      NOT: {
        paymentStatus: "awaiting_payment",
        OR: PAYMENT_REVIEW_REASONS.map((reason) => ({ paymentData: { path: ["reviewReasons"], array_contains: [reason] } }))
      }
    },
    orderBy: { submittedAt: "asc" },
    take: MAX_PER_RUN,
    select: { id: true }
  });

const confirmWaitingPayments = async (): Promise<void> => {
  const startedAt = Date.now();
  const memberships = await listWaitingMemberships(startedAt);
  let checked = 0;
  for (const { id } of memberships) {
    if (Date.now() - startedAt > START_LIMIT_MS) break;
    await confirmPaymentInBackground(id);
    checked += 1;
  }
  logger.info("Payment confirmation completed", { checked, waiting: memberships.length });
};

export const runPaymentConfirmationJob = async (): Promise<void> => {
  try {
    await prisma.$transaction(
      async (tx) => {
        // Held until this transaction ends, or until the server stops. A second server skips its run.
        const [lock] = await tx.$queryRaw<{ taken: boolean }[]>`SELECT pg_try_advisory_xact_lock(${JOB_LOCK}::bigint) AS taken`;
        if (!lock?.taken) {
          logger.info("Payment confirmation skipped: another run is still going");
          return;
        }
        await confirmWaitingPayments();
      },
      { timeout: LOCK_LIMIT_MS }
    );
  } catch (error) {
    // Only the kind of error: a database message can repeat the family's details.
    logger.error("Payment confirmation failed", { cause: error instanceof Error ? error.name : "Unknown" });
  }
};

export const startPaymentConfirmationJob = (): void => {
  if (process.env.DISABLE_PAYMENT_CONFIRMATION === "true") {
    logger.info("Payment confirmation scheduling disabled");
    return;
  }

  cron.schedule(CONFIRMATION_CRON, () => void runPaymentConfirmationJob(), { timezone: CONFIRMATION_TIME_ZONE });
  logger.info("Payment confirmation scheduled", { schedule: CONFIRMATION_CRON, timezone: CONFIRMATION_TIME_ZONE });
};
