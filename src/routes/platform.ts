import { Router } from "express";
import { removeGhlToken, requireIntegrationKey, sampleTransactions, setGhlToken, testGhlToken } from "../handlers/ghlToken";
import {
  createClub,
  getRegistrationEvent,
  inviteClubAdmin,
  listClubAdmins,
  listClubs,
  listRegistrationEvents,
  processRegistrationEventAgain,
  removeAdmin,
  requireCustomerClub,
  resendAdminInvite,
  setWebhookSecret,
  updateClub
} from "../handlers/platform";
import { getTeam, inviteToTeam, removeFromTeam, resendInviteToTeam } from "../handlers/platformTeam";
import { getWelcomeEmails, setContactEmail, startWelcomeEmails } from "../handlers/welcomeEmails";
import { jwtAuth } from "../middleware/jwtAuth";
import { platformAuth } from "../middleware/platformAuth";

export const platformRouter = Router();

platformRouter.use(jwtAuth);
platformRouter.use(platformAuth);

platformRouter.get("/team", getTeam);
platformRouter.post("/team/invites", inviteToTeam);
platformRouter.post("/team/:staffId/resend-invite", resendInviteToTeam);
platformRouter.post("/team/:staffId/remove", removeFromTeam);
platformRouter.get("/clubs", listClubs);
platformRouter.post("/clubs", createClub);
platformRouter.use("/clubs/:id", requireCustomerClub);
platformRouter.patch("/clubs/:id", updateClub);
platformRouter.get("/clubs/:id/admins", listClubAdmins);
platformRouter.post("/clubs/:id/admins", inviteClubAdmin);
platformRouter.post("/clubs/:id/admins/:staffId/resend-invite", resendAdminInvite);
platformRouter.post("/clubs/:id/admins/:staffId/remove", removeAdmin);
platformRouter.post("/clubs/:id/webhook-secret", setWebhookSecret);
platformRouter.use("/clubs/:id/ghl-token", requireIntegrationKey);
platformRouter.put("/clubs/:id/ghl-token", setGhlToken);
platformRouter.delete("/clubs/:id/ghl-token", removeGhlToken);
platformRouter.post("/clubs/:id/ghl-token/test", testGhlToken);
platformRouter.post("/clubs/:id/ghl-token/sample-transactions", sampleTransactions);
platformRouter.put("/clubs/:id/contact-email", setContactEmail);
platformRouter.get("/clubs/:id/welcome-emails", getWelcomeEmails);
platformRouter.post("/clubs/:id/welcome-emails/start", startWelcomeEmails);
platformRouter.get("/clubs/:id/registration-events", listRegistrationEvents);
platformRouter.get("/clubs/:id/registration-events/:eventId", getRegistrationEvent);
platformRouter.post("/clubs/:id/registration-events/:eventId/process", processRegistrationEventAgain);
