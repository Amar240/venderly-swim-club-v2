import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendEmail = vi.hoisted(() => vi.fn());
vi.mock("@aws-sdk/client-sesv2", () => ({
  SESv2Client: class {
    public send = sendEmail;
  },
  SendEmailCommand: class {}
}));

import { createApp } from "../../src/app";
import { runAutoSignoutJob } from "../../src/lib/autoSignout";
import { runEmailDigestJob } from "../../src/lib/emailDigest";
import { JOB_LOCKS } from "../../src/lib/jobLock";
import { prisma } from "../../src/lib/prisma";
import { runWebhookCleanupJob } from "../../src/lib/webhookCleanup";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedMembership, seedStaff } from "../helpers/seed";

const DAY_MS = 24 * 60 * 60 * 1000;

type JobName = keyof typeof JOB_LOCKS;

/** Acts as another server that is in the middle of these jobs. */
const whileAnotherServerRuns = (jobs: JobName[], run: () => Promise<void>) =>
  prisma.$transaction(async (tx) => {
    for (const job of jobs) await tx.$executeRaw`SELECT pg_advisory_xact_lock(${JOB_LOCKS[job]}::bigint)`;
    await run();
  });

describe("Scheduled jobs on two servers (integration)", () => {
  let clubId: string;
  let personId: string;
  let logged: string[];

  const countInPool = () => prisma.checkinEvent.count({ where: { isActive: true } });
  const jobs: { job: JobName; label: string; run: () => Promise<void>; isDone: () => Promise<boolean> }[] = [
    { job: "autoSignout", label: "Auto sign-out", run: runAutoSignoutJob, isDone: async () => (await countInPool()) === 0 },
    {
      job: "webhookCleanup",
      label: "Webhook cleanup",
      run: runWebhookCleanupJob,
      isDone: async () => (await prisma.webhookEvent.count()) === 0
    },
    { job: "emailDigest", label: "Email digest", run: runEmailDigestJob, isDone: async () => sendEmail.mock.calls.length === 1 }
  ];

  beforeEach(async () => {
    vi.stubEnv("RYAN_EMAIL", "owner@example.com");
    vi.stubEnv("SES_FROM_ADDRESS", "noreply@example.com");
    logged = [];
    for (const method of ["log", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((line: unknown) => void logged.push(String(line)));
    }
    sendEmail.mockReset().mockResolvedValue({});
    await resetDb();
    await prisma.webhookEvent.deleteMany();
    clubId = (await seedClub()).id;
    const { membership, persons } = await seedMembership({ clubId, persons: [{ firstName: "Donna", lastName: "Phillips" }] });
    personId = persons[0]!.id;
    await prisma.checkinEvent.create({
      data: { clubId, personId, membershipId: membership.id, source: "test_seed", checkedInAt: new Date(Date.now() - DAY_MS) }
    });
    await prisma.webhookEvent.create({
      data: { clubId, endpoint: "registration", status: "RECEIVED", rawPayload: {}, receivedAt: new Date(Date.now() - 91 * DAY_MS) }
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  afterAll(() => prisma.$disconnect());

  it.each(jobs)("$label skips its run while another server holds the lock, and runs again after that", async ({ job, label, run, isDone }) => {
    await whileAnotherServerRuns([job], run);
    expect(await isDone()).toBe(false);
    expect(logged.join("\n")).toContain(`${label} skipped: another run is still going`);

    await run();
    expect(await isDone()).toBe(true);
  });

  it.each(jobs)("$label is not held up by the other jobs", async ({ job, run, isDone }) => {
    const others = (Object.keys(JOB_LOCKS) as JobName[]).filter((name) => name !== job);
    await whileAnotherServerRuns(others, run);
    expect(await isDone()).toBe(true);
  });

  it("lets a pilot member who was not signed out be checked in the next day", async () => {
    const token = loginToken(await seedStaff({ clubId }));
    const app = createApp("pilot");
    const checkIn = () =>
      request(app).post("/api/v1/dashboard/checkin/manual").set("Authorization", `Bearer ${token}`).send({ personId });

    expect((await checkIn()).status).toBe(409);
    await runAutoSignoutJob();
    expect((await checkIn()).status).toBe(200);
  });
});
