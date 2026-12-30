import { Prisma } from "@prisma/client";
import type { Request, Response } from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import { errorHandler } from "../../src/middleware/errorHandler";

describe("request bodies in errors and logs", () => {
  let logged: string[];

  beforeEach(() => {
    logged = [];
    for (const method of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(" ")));
    }
  });

  afterEach(() => vi.restoreAllMocks());

  it.each(["{\"pin\": x140719}", "{\"pin\":\"140719\",}", "140719x", "{\"password\":\"hunter2 hunter2"])(
    "answers 400 INVALID_JSON for %s and logs none of it",
    async (body) => {
      const response = await request(createApp("pilot"))
        .post("/api/v1/auth/login")
        .set("Content-Type", "application/json")
        .send(body);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_JSON");
      expect(response.text).not.toMatch(/140719|hunter2|token|position/i);
      expect(logged).toEqual([]);
    }
  );

  it("logs what kind of error happened, never its message, which can quote the request", () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as Response;
    const error = new Prisma.PrismaClientValidationError("data: { name: \"hunter2\" }", { clientVersion: "5" });

    errorHandler(error, {} as Request, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(500);
    expect(logged.join()).toContain("PrismaClientValidationError");
    expect(logged.join()).not.toContain("hunter2");
  });
});
