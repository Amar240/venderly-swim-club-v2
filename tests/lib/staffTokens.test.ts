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

  it("includes platformAdmin when it is true", () => {
    const { token } = signStaffToken(staff, { platformAdmin: true });
    expect(jwt.verify(token, "test-secret")).toMatchObject({ platformAdmin: true });
  });

  it.each([{}, { platformAdmin: false }])("omits platformAdmin for options %j", (options) => {
    const { token } = signStaffToken(staff, options);
    expect(jwt.verify(token, "test-secret")).not.toHaveProperty("platformAdmin");
  });

  it("omits platformAdmin from a demo admin token", () => {
    const { token } = signStaffToken(staff, { demoAdmin: true, platformAdmin: true });
    const payload = jwt.verify(token, "test-secret");
    expect(payload).toMatchObject({ demoAdmin: true });
    expect(payload).not.toHaveProperty("platformAdmin");
  });
});
