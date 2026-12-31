import { describe, expect, it } from "vitest";
import { describeRegistrationFailure } from "../../frontend/src/lib/registrationFailures";

describe("describeRegistrationFailure", () => {
  it("names the field that could not be read", () => {
    expect(describeRegistrationFailure("unreadable_registration: Child Count")).toContain('The field "Child Count" is missing');
  });

  it.each(["pricing_not_set", "contact_already_in_club", "processing_error"])("puts %s in plain words", (reason) => {
    expect(describeRegistrationFailure(reason)).not.toContain("_");
  });

  it("shows a reason it does not know as it is, and nothing when there is none", () => {
    expect(describeRegistrationFailure("something new")).toBe("something new");
    expect(describeRegistrationFailure(null)).toBe("");
  });
});
