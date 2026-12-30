import { logger } from "./logger";
import { prisma } from "./prisma";

// A used code still counts password attempts for up to 10 minutes, so leave recent ones alone.
const KEEP_AFTER_EXPIRY_MS = 60 * 60 * 1000;

/** Removes expired codes. Used codes go too, because every code expires within 10 minutes. */
export const runLoginCodeCleanup = async (): Promise<void> => {
  try {
    const { count } = await prisma.loginCode.deleteMany({
      where: { expiresAt: { lt: new Date(Date.now() - KEEP_AFTER_EXPIRY_MS) } }
    });
    logger.info("Login code cleanup completed", { deleted: count });
  } catch (error) {
    logger.error("Login code cleanup failed", {
      message: error instanceof Error ? error.message : "Unknown login code cleanup error"
    });
  }
};
