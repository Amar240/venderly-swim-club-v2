import cors from "cors";
import express from "express";
import helmet from "helmet";
import path from "path";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { noStore } from "./middleware/memberAuth";
import { createRoutes } from "./routes";
import { createMemberSiteRouter } from "./routes/memberSite";

/** Where the two built sites are. Tests point these at folders of their own. */
const BUILT_SITES = {
  dashboard: path.join(__dirname, "../frontend/dist"),
  memberSite: path.join(__dirname, "../member-site/dist")
};

export const createApp = (appMode = process.env.APP_MODE, builtSites = BUILT_SITES): express.Express => {
  const app = express();
  app.set("trust proxy", 1);

  const corsOrigin = process.env.CORS_ORIGIN ?? "*";
  const frontendDistPath = builtSites.dashboard;
  const frontendIndexPath = path.join(frontendDistPath, "index.html");

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          fontSrc: ["'self'", "https:", "data:", "https://fonts.gstatic.com"],
          formAction: ["'self'"],
          frameAncestors: ["'self'"],
          imgSrc: ["'self'", "data:", "https://assets.cdn.filesafe.space"],
          objectSrc: ["'none'"],
          scriptSrc: ["'self'"],
          scriptSrcAttr: ["'none'"],
          styleSrc: ["'self'", "https:", "'unsafe-inline'", "https://fonts.googleapis.com"],
          upgradeInsecureRequests: []
        }
      }
    })
  );
  app.use(cors({ origin: corsOrigin === "*" ? true : corsOrigin }));
  // Before the body is read, so that even the answer to an unreadable one is not kept.
  app.use("/api/v1/member", noStore);
  app.use(express.json({ limit: "1mb" }));

  app.use(createRoutes(appMode));
  // Demo mode has no member API for the site to read.
  if (appMode !== "demo") app.use(createMemberSiteRouter(builtSites.memberSite));
  app.use(express.static(frontendDistPath));
  app.get("*", (req, res, next) => {
    const reservedPrefixes = ["/api", "/webhooks", "/auth"];

    if (reservedPrefixes.some((prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`))) {
      next();
      return;
    }

    res.sendFile(frontendIndexPath, (error) => {
      if (error) {
        next();
      }
    });
  });
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
