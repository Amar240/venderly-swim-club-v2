import cron from "node-cron";
import { logger } from "./logger";
import { runLoginCodeCleanup } from "./loginCodeCleanup";
import { prisma } from "./prisma";
import { runSignInLimitCleanup } from "./signInLimits";
import { runRegistrationEventCleanup } from "./webhookCleanup";

const CLEANUP_CRON = "30 3 * * *";
const CLEANUP_TIME_ZONE = "America/New_York";

const deleteDemo = async (prospect: { id: string; clubId: string | null }): Promise<void> => {
  await prisma.$transaction(async (tx) => {
    const { clubId } = prospect;
    if (clubId) {
      await tx.ingestionJob.deleteMany({ where: { clubId } });
      // Edit logs do not go with the club, and they block deleting its staff.
      await tx.memberEditLog.deleteMany({ where: { OR: [{ clubId }, { staff: { clubId } }] } });
    }
    await tx.prospect.delete({ where: { id: prospect.id } });
    if (clubId) await tx.club.deleteMany({ where: { id: clubId } });
  });
};

/** Deletes each expired demo on its own, so one that cannot be deleted does not keep the others. */
export const cleanupExpiredDemos = async (): Promise<{ deleted: number; failed: number }> => {
  const expired = await prisma.prospect.findMany({
    where: { expiresAt: { lte: new Date() } },
    select: { id: true, clubId: true }
  });
  let failed = 0;

  for (const prospect of expired) {
    try {
      await deleteDemo(prospect);
    } catch (error) {
      failed += 1;
      logger.error("Expired demo could not be deleted", {
        clubId: prospect.clubId,
        reason: error instanceof Error ? error.name : "Unknown error"
      });
    }
  }

  const counts = { deleted: expired.length - failed, failed };
  logger.info("Demo cleanup completed", counts);
  return counts;
};

export const runDemoCleanupJob = async (): Promise<void> => {
  try {
    await cleanupExpiredDemos();
  } catch (error) {
    logger.error("Demo cleanup failed", {
      message: error instanceof Error ? error.message : "Unknown demo cleanup error"
    });
  }

  // Demo mode does not run the webhook cleanup job, and in pilot mode it can be switched off.
  await runRegistrationEventCleanup();
  await runLoginCodeCleanup();
  await runSignInLimitCleanup();
};

export const startDemoCleanupJob = (): void => {
  if (process.env.DISABLE_DEMO_CLEANUP === "true") {
    logger.info("Demo cleanup scheduling disabled");
    return;
  }

  cron.schedule(CLEANUP_CRON, () => void runDemoCleanupJob(), { timezone: CLEANUP_TIME_ZONE });
  logger.info("Demo cleanup scheduled", { schedule: CLEANUP_CRON, timezone: CLEANUP_TIME_ZONE });
};
