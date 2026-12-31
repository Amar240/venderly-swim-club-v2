import { logger } from "./logger";
import { prisma } from "./prisma";

/** One number for each job, so jobs due at the same minute do not stop each other. 720_301 is platformBootstrap's, 720_306 is platformTeam's. */
export const JOB_LOCKS = {
  paymentConfirmation: 720_302,
  autoSignout: 720_303,
  webhookCleanup: 720_304,
  emailDigest: 720_305
} as const;

const LOCK_LIMIT_MS = 8 * 60_000;
// A nightly job has no second chance until the next night, so wait longer than Prisma's 2 seconds for a connection.
const CONNECTION_WAIT_MS = 10_000;

/** Runs the job unless another server is running it now. In that case this server skips its run. */
export const runWithJobLock = async (
  job: keyof typeof JOB_LOCKS,
  label: string,
  run: () => Promise<unknown>
): Promise<void> => {
  await prisma.$transaction(
    async (tx) => {
      // Held until this transaction ends, or until the server stops.
      const [lock] = await tx.$queryRaw<{ taken: boolean }[]>`SELECT pg_try_advisory_xact_lock(${JOB_LOCKS[job]}::bigint) AS taken`;
      if (!lock?.taken) {
        logger.info(`${label} skipped: another run is still going`);
        return;
      }
      await run();
    },
    { maxWait: CONNECTION_WAIT_MS, timeout: LOCK_LIMIT_MS }
  );
};
