import { Router } from "express";
import {
  createStaff,
  deactivateStaff,
  listActivity,
  listEditActivity,
  listStaff,
  updateStaff
} from "../handlers/admin";
import {
  createGetWebhookEvent,
  createListWebhookEvents,
  replayWebhookEventHandler
} from "../handlers/adminWebhooks";
import { resendWelcomeEmail } from "../handlers/welcomeEmails";
import { getPricingSettings, savePricingSettings } from "../handlers/clubSettings";
import { grantPasses, voidPass } from "../handlers/guestPasses";
import { getSiteLink, replaceSiteLink } from "../handlers/householdLink";
import { listPasses, preparePassRoute, prepareSecretRoute, replacePersonPass } from "../handlers/passes";
import { checkRegistrationPayment, listRegistrationsToReview, settleRegistration } from "../handlers/registrationReview";
import { adminAuth } from "../middleware/adminAuth";
import { blockInternalClubStaffChanges } from "../middleware/internalClubGuard";
import { jwtAuth } from "../middleware/jwtAuth";
import { blockDemoFeature } from "../middleware/demoFeatureGuard";

const prepareSiteLinkRoute = prepareSecretRoute("member site links");

/**
 * The club admin routes for both full and pilot mode, so the two cannot drift apart.
 * `hostsManyClubs` is true for pilot. There, events that match no club stay hidden, because they may
 * belong to someone else's club, and replay is off, because it runs the gate handlers pilot does not have.
 */
export const createAdminRouter = ({ hostsManyClubs }: { hostsManyClubs: boolean }): Router => {
  const router = Router();

  router.use(jwtAuth);
  router.use(adminAuth);

  router.get("/activity", listActivity);
  router.get("/edits", listEditActivity);
  router.get("/registrations/review", listRegistrationsToReview);
  router.post("/registrations/:membershipId/resolve", settleRegistration);
  router.post("/registrations/:membershipId/check-payment", checkRegistrationPayment);
  router.get("/memberships/:membershipId/passes", preparePassRoute, listPasses);
  router.post("/persons/:personId/pass/replace", preparePassRoute, replacePersonPass);
  router.get("/memberships/:membershipId/site-link", prepareSiteLinkRoute, getSiteLink);
  router.post("/memberships/:membershipId/site-link/replace", prepareSiteLinkRoute, replaceSiteLink);
  router.post("/memberships/:membershipId/welcome-email", resendWelcomeEmail);
  router.post("/memberships/:membershipId/guest-passes", grantPasses);
  router.post("/guest-passes/:id/void", voidPass);

  router.use(["/staff", "/settings", "/webhooks"], blockDemoFeature);
  router.use("/staff", blockInternalClubStaffChanges);
  router.get("/staff", listStaff);
  router.post("/staff", createStaff);
  router.patch("/staff/:id", updateStaff);
  router.delete("/staff/:id", deactivateStaff);
  router.get("/settings/pricing", getPricingSettings);
  router.put("/settings/pricing", savePricingSettings);
  router.get("/webhooks", createListWebhookEvents({ hostsManyClubs }));
  router.get("/webhooks/:id", createGetWebhookEvent({ hostsManyClubs }));
  if (!hostsManyClubs) router.post("/webhooks/:id/replay", replayWebhookEventHandler);

  return router;
};
