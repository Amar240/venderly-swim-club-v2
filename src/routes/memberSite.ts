import express, { Router } from "express";
import helmet from "helmet";
import path from "path";
import { HttpError, notFoundHandler } from "../middleware/errorHandler";
import { noStore } from "../middleware/memberAuth";

/** Replaces the dashboard's policy on these pages. */
const contentSecurityPolicy = helmet.contentSecurityPolicy({
  useDefaults: false,
  directives: {
    defaultSrc: ["'none'"],
    baseUri: ["'none'"],
    // The forecast is read straight from the National Weather Service.
    connectSrc: ["'self'", "https://api.weather.gov"],
    formAction: ["'none'"],
    frameAncestors: ["'none'"],
    // data: is for the QR codes, which are drawn in the browser.
    imgSrc: ["'self'", "data:"],
    scriptSrc: ["'self'"],
    // Inline, because the dialogs add a style element while they are open.
    styleSrc: ["'self'", "'unsafe-inline'"],
    upgradeInsecureRequests: []
  }
});

/**
 * My Graylyn, the site families open with their private link. Its files are under /member-site, which
 * member-site/vite.config.ts also names, so they cannot be mistaken for the dashboard's.
 */
export const createMemberSiteRouter = (distPath: string): Router => {
  const router = Router();

  router.use(
    "/member-site/assets",
    // Safe to keep for a year: a changed file gets a new name.
    express.static(path.join(distPath, "assets"), { immutable: true, index: false, maxAge: "1y", redirect: false })
  );
  // A missing file is a 404. Without this the dashboard's page would answer for it.
  router.use("/member-site", noStore, notFoundHandler);

  router.get(
    ["/my-graylyn", "/my-graylyn/*"],
    noStore,
    contentSecurityPolicy,
    helmet.frameguard({ action: "deny" }),
    // The household's token is in the address of these pages.
    helmet.referrerPolicy({ policy: "no-referrer" }),
    (_req, res, next) => {
      res.sendFile(path.join(distPath, "index.html"), (error) => {
        if (error && !res.headersSent) next(new HttpError(503, "MEMBER_SITE_UNAVAILABLE", "My Graylyn is not available right now. Try again later."));
      });
    }
  );

  return router;
};
