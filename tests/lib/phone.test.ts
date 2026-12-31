import { describe, expect, it } from "vitest";
import { cleanPhoneNumber } from "../../src/lib/phone";

describe("cleanPhoneNumber", () => {
  it("normalizes US phone numbers", () => {
    expect(cleanPhoneNumber("+1 (302) 555-1234")).toBe("3025551234");
  });

  it("returns undefined when no digits are present", () => {
    expect(cleanPhoneNumber("abc")).toBeUndefined();
    expect(cleanPhoneNumber("")).toBeUndefined();
  });
});
