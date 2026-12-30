import jwt from "jsonwebtoken";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signStaffToken } from "../../src/lib/staffTokens";

const staff = { id: "staff_1", clubId: "club_1", email: "staff@example.com", role: "ADMIN" as const };

describe("signStaffToken", () => {
  beforeEach(() => {
    vi.stubEnv("JWT_SECRET", "test-secret");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("includes platformAdmin after a password and an emailed code", () => {
    const { token } = signStaffToken(staff, { platformAdmin: true, amr: "password+email_code" });
    expect(jwt.verify(token, "test-secret")).toMatchObject({ platformAdmin: true, amr: "password+email_code" });
  });

  it("records a PIN sign-in by default", () => {
    expect(jwt.verify(signStaffToken(staff).token, "test-secret")).toMatchObject({ amr: "pin" });
  });

  it.each([
    {},
    { platformAdmin: false, amr: "password+email_code" as const },
    { platformAdmin: true },
    { platformAdmin: true, amr: "pin" as const },
    { platformAdmin: true, amr: "email_code" as const }
  ])("omits platformAdmin for options %j", (options) => {
    const { token } = signStaffToken(staff, options);
    expect(jwt.verify(token, "test-secret")).not.toHaveProperty("platformAdmin");
  });

  it("omits platformAdmin from a demo admin token", () => {
    const { token } = signStaffToken(staff, { demoAdmin: true, platformAdmin: true, amr: "password+email_code" });
    const payload = jwt.verify(token, "test-secret");
    expect(payload).toMatchObject({ demoAdmin: true });
    expect(payload).not.toHaveProperty("platformAdmin");
  });
});
