import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";

// Small stand-ins, because the unit tests run before either site is built.
const DASHBOARD = "<p>the dashboard</p>";
const MEMBER_SITE = "<p>the member site</p>";
let folder: string;
let sites: { dashboard: string; memberSite: string };

beforeAll(() => {
  folder = mkdtempSync(path.join(tmpdir(), "built-sites-"));
  sites = { dashboard: path.join(folder, "dashboard"), memberSite: path.join(folder, "member-site") };
  for (const [site, page] of [[sites.dashboard, DASHBOARD], [sites.memberSite, MEMBER_SITE]] as const) {
    mkdirSync(path.join(site, "assets"), { recursive: true });
    writeFileSync(path.join(site, "index.html"), page);
  }
  writeFileSync(path.join(sites.dashboard, "assets/index-aaa.js"), "dashboardScript()");
  writeFileSync(path.join(sites.memberSite, "assets/index-bbb.js"), "memberScript()");
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

const directivesOf = (policy: string | undefined) =>
  Object.fromEntries((policy ?? "").split(";").map((part) => part.trim().split(/\s+(.*)/).slice(0, 2)));

describe.each(["full", "pilot"])("The member site in %s mode", (mode) => {
  const get = (address: string) => request(createApp(mode, sites)).get(address);

  it.each(["/my-graylyn", "/my-graylyn/", "/my-graylyn/payments", "/my-graylyn/a/deep/path"])("answers %s with the member site", async (address) => {
    const response = await get(address).expect(200);

    expect(response.text).toBe(MEMBER_SITE);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["referrer-policy"]).toBe("no-referrer");
    expect(response.headers["x-frame-options"]).toBe("DENY");
  });

  it("allows those pages only what the site needs", async () => {
    const { headers } = await get("/my-graylyn").expect(200);

    expect(directivesOf(headers["content-security-policy"])).toEqual({
      "default-src": "'none'",
      "base-uri": "'none'",
      "connect-src": "'self' https://api.weather.gov",
      "form-action": "'none'",
      "frame-ancestors": "'none'",
      "img-src": "'self' data:",
      "script-src": "'self'",
      "style-src": "'self' 'unsafe-inline'",
      "upgrade-insecure-requests": undefined
    });
  });

  it.each(["/", "/login", "/dashboard", "/members/1", "/platform/clubs", "/my-graylyn-else"])("answers %s with the dashboard", async (address) => {
    const response = await get(address).expect(200);

    expect(response.text).toBe(DASHBOARD);
    expect(response.headers["content-security-policy"]).toContain("https://assets.cdn.filesafe.space");
    expect(response.headers["content-security-policy"]).not.toContain("api.weather.gov");
  });

  it("keeps the two sites' files apart, and only the member site's for a year", async () => {
    const member = await get("/member-site/assets/index-bbb.js").expect(200);
    expect(member.text).toBe("memberScript()");
    expect(member.headers["cache-control"]).toBe("public, max-age=31536000, immutable");

    const dashboard = await get("/assets/index-aaa.js").expect(200);
    expect(dashboard.text).toBe("dashboardScript()");
    expect(dashboard.headers["cache-control"]).toBe("public, max-age=0");
  });

  it.each(["/member-site/assets/index-old.js", "/member-site/index.html", "/member-site"])("answers 404 for %s, not a page", async (address) => {
    const response = await get(address).expect(404);

    expect(response.body.error.code).toBe("NOT_FOUND");
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("leaves the API and the health check alone", async () => {
    const unknown = await get("/api/v1/no-such-route");
    expect(unknown.type).toBe("application/json");
    expect(unknown.body.status).toBe("error");
    expect((await get("/health").expect(200)).body.data.service).toBe("venderly-swim-club-v2");
  });

  it("says so when the member site was not built, and never shows the dashboard instead", async () => {
    const app = createApp(mode, { ...sites, memberSite: path.join(folder, "missing") });
    const response = await request(app).get("/my-graylyn").expect(503);

    expect(response.body.error.code).toBe("MEMBER_SITE_UNAVAILABLE");
  });
});

it("does not serve the member site in demo mode, which has no member API", async () => {
  const response = await request(createApp("demo", sites)).get("/my-graylyn").expect(200);

  expect(response.text).toBe(DASHBOARD);
});
