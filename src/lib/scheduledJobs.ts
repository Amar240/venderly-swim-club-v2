import { startAutoSignoutJob } from "./autoSignout";
import { startDemoCleanupJob } from "./demoCleanup";
import { startEmailDigestJob } from "./emailDigest";
import { startPaymentConfirmationJob } from "./paymentConfirmationJob";
import { startWebhookCleanupJob } from "./webhookCleanup";

/** Starts the jobs that belong to this mode. Each has its own DISABLE_ setting that switches it off. */
export const startScheduledJobs = (appMode: string): void => {
  if (appMode === "demo" || appMode === "pilot") startDemoCleanupJob();
  if (appMode === "demo") return;

  startPaymentConfirmationJob();
  startAutoSignoutJob();
  startWebhookCleanupJob();
  if (appMode !== "pilot") startEmailDigestJob();
};
