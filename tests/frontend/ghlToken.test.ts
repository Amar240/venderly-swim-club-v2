import { describe, expect, it } from "vitest";
import { describePlatformError } from "../../frontend/src/lib/apiErrors";
import { describeGhlCheck, findTokenProblem } from "../../frontend/src/lib/ghlToken";

describe("GoHighLevel token form", () => {
  it("accepts a token of 20 to 300 characters", () => {
    expect(findTokenProblem("a".repeat(20))).toBeNull();
    expect(findTokenProblem("a".repeat(300))).toBeNull();
  });

  it.each([
    ["nothing", "", "Paste the token."],
    ["a short token", "a".repeat(19), "too short"],
    ["a long token", "a".repeat(301), "too long"],
    ["a token with a space", `${"a".repeat(20)} b`, "spaces"]
  ])("says how to fix %s", (_case, token, message) => {
    expect(findTokenProblem(token)).toContain(message);
  });
});

describe("GoHighLevel connection test results", () => {
  it("names the scope to add when it is missing", () => {
    expect(describeGhlCheck("ok", "forms.readonly")).toEqual({ label: "Yes", fix: null });
    expect(describeGhlCheck("missing_scope", "forms.readonly")).toMatchObject({
      label: "No",
      fix: expect.stringContaining("Add the scope forms.readonly")
    });
    expect(describeGhlCheck("unauthorized", "forms.readonly").fix).toContain("refused the token");
    expect(describeGhlCheck("unavailable", "forms.readonly").label).toBe("Not checked");
  });

  it("explains a server without an encryption key", () => {
    const error = {
      isAxiosError: true,
      response: { status: 503, data: { error: { code: "INTEGRATIONS_NOT_CONFIGURED" } } }
    };
    expect(describePlatformError(error)).toContain("not set up to store API tokens");
  });
});
