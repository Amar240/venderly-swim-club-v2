import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const scheduleMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock("node-cron", () => ({ default: { schedule: scheduleMock } }));

import { startScheduledJobs } from "../../src/lib/scheduledJobs";

const JOBS: Record<string, string> = {
  "*/10 * * * *": "payment check",
  "59 23 * * *": "sign-out",
  "0 3 * * *": "webhook cleanup",
  "30 3 * * *": "demo cleanup",
  "0 8 * * 1": "weekly email"
};
const SWITCHES = [
  "DISABLE_PAYMENT_CONFIRMATION",
  "DISABLE_AUTO_SIGNOUT",
  "DISABLE_WEBHOOK_CLEANUP",
  "DISABLE_DEMO_CLEANUP",
  "DISABLE_EMAIL_DIGEST"
];

const listStartedJobs = (appMode: string): string[] => {
  startScheduledJobs(appMode);
  return scheduleMock.mock.calls.map(([schedule]) => JOBS[String(schedule)] ?? `unknown: ${String(schedule)}`).sort();
};

describe("startScheduledJobs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const name of SWITCHES) vi.stubEnv(name, "false");
  });

  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["full", ["payment check", "sign-out", "webhook cleanup", "weekly email"]],
    ["pilot", ["demo cleanup", "payment check", "sign-out", "webhook cleanup"]],
    ["demo", ["demo cleanup"]]
  ])("starts the right jobs in %s mode", (appMode, jobs) => {
    expect(listStartedJobs(appMode)).toEqual(jobs);
  });

  it.each([
    ["pilot", "DISABLE_AUTO_SIGNOUT", "sign-out"],
    ["full", "DISABLE_AUTO_SIGNOUT", "sign-out"],
    ["pilot", "DISABLE_WEBHOOK_CLEANUP", "webhook cleanup"],
    ["full", "DISABLE_WEBHOOK_CLEANUP", "webhook cleanup"]
  ])("in %s mode, %s=true switches off only the %s", (appMode, name, job) => {
    vi.stubEnv(name, "true");
    const jobs = listStartedJobs(appMode);
    expect(jobs).not.toContain(job);
    expect(jobs).toHaveLength(3);
  });
});
