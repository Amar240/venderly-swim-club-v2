import { describe, expect, it } from "vitest";
import { describePlatformError } from "../../frontend/src/lib/apiErrors";
import { describeGhlCheck, findContactIdProblem, findTokenProblem } from "../../frontend/src/lib/ghlToken";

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

describe("fetching test payments", () => {
  it("accepts a contact ID of 10 to 40 letters and digits", () => {
    expect(findContactIdProblem("a1".repeat(5))).toBeNull();
    expect(findContactIdProblem("a1".repeat(20))).toBeNull();
  });

  it.each(["", "a".repeat(9), "a".repeat(41), "contact-123", "contact 1234"])("refuses %j", (contactId) => {
    expect(findContactIdProblem(contactId)).toContain("contact ID");
  });

  it("shows the server's words when the contact has live payments", () => {
    const error = { isAxiosError: true, response: { status: 409, data: { error: { code: "LIVE_PAYMENTS_PRESENT" } } } };
    expect(describePlatformError(error)).toBe(
      "This contact has live payments. Samples can only be taken from a test contact."
    );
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
