import dotenv from "dotenv";

dotenv.config({ path: ".env.local", override: true });
dotenv.config();

import { createApp } from "./app";
import { bootstrapPlatformAdmin } from "./lib/platformBootstrap";
import { logger } from "./lib/logger";
import { startScheduledJobs } from "./lib/scheduledJobs";
import { warnIfIntegrationKeyIsNotUsable } from "./lib/secretBox";

const app = createApp();
const port = Number.parseInt(process.env.PORT ?? "3000", 10);

app.listen(port, () => {
  const appMode = process.env.APP_MODE ?? "full";
  logger.info("Swim club API listening", { port, appMode });
  warnIfIntegrationKeyIsNotUsable();
  void bootstrapPlatformAdmin(appMode);
  startScheduledJobs(appMode);
});
