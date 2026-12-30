import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";

describe("platform routes by app mode", () => {
  beforeEach(() => {
    vi.stubEnv("JWT_SECRET", "test-secret");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(["pilot", "full"])("requires a sign-in in %s mode", async (mode) => {
    const response = await request(createApp(mode)).get("/api/v1/platform/clubs");
    expect(response.status).toBe(401);
  });

  it("does not exist in demo mode", async () => {
    const response = await request(createApp("demo")).get("/api/v1/platform/clubs");
    expect(response.status).toBe(404);
  });
});
