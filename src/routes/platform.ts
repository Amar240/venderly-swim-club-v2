import { Router } from "express";
import {
  createClub,
  getRegistrationEvent,
  inviteClubAdmin,
  listClubAdmins,
  listClubs,
  listRegistrationEvents,
  processRegistrationEventAgain,
  requireCustomerClub,
  resendAdminInvite,
  setWebhookSecret,
  updateClub
} from "../handlers/platform";
import { jwtAuth } from "../middleware/jwtAuth";
import { platformAuth } from "../middleware/platformAuth";

export const platformRouter = Router();

platformRouter.use(jwtAuth);
platformRouter.use(platformAuth);

platformRouter.get("/clubs", listClubs);
platformRouter.post("/clubs", createClub);
platformRouter.use("/clubs/:id", requireCustomerClub);
platformRouter.patch("/clubs/:id", updateClub);
platformRouter.get("/clubs/:id/admins", listClubAdmins);
platformRouter.post("/clubs/:id/admins", inviteClubAdmin);
platformRouter.post("/clubs/:id/admins/:staffId/resend-invite", resendAdminInvite);
platformRouter.post("/clubs/:id/webhook-secret", setWebhookSecret);
platformRouter.get("/clubs/:id/registration-events", listRegistrationEvents);
platformRouter.get("/clubs/:id/registration-events/:eventId", getRegistrationEvent);
platformRouter.post("/clubs/:id/registration-events/:eventId/process", processRegistrationEventAgain);
