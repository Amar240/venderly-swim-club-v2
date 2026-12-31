import { describe, expect, it } from "vitest";
import {
  canRetryAdminError,
  describeAdminError,
  describeCheckinError,
  describePricingError,
  describeStaffError
} from "../../frontend/src/lib/apiErrors";
import { pollOnceLoaded } from "../../frontend/src/lib/queryClient";

const failure = (status: number, code = "") => ({
  isAxiosError: true,
  response: { status, data: { error: { code, message: "" } } }
});
const offline = { isAxiosError: true };

describe("an admin page that did not load", () => {
  it.each([
    ["a missing page", failure(404, "NOT_FOUND"), /not available for your club yet/, false],
    ["pool staff", failure(403, "ADMIN_REQUIRED"), /Only a club admin/, false],
    ["a demo session", failure(403, "DEMO_FEATURE_UNAVAILABLE"), /not part of the demo/, false],
    ["a server problem", failure(500), /Something went wrong on our side/, true],
    ["a lost connection", offline, /couldn't reach Splash Manager/, true]
  ])("says so for %s, and offers Retry only when it can help", (_what, error, sentence, canRetry) => {
    expect(describeAdminError(error)).toMatch(sentence);
    expect(canRetryAdminError(error)).toBe(canRetry);
  });

  it("uses the same words on the pricing page", () => {
    expect(describePricingError(failure(404))).toBe(describeAdminError(failure(404)));
  });

  it("stops refreshing until the page has loaded once", () => {
    const query = (data: unknown) => ({ state: { data } }) as Parameters<typeof pollOnceLoaded>[0];
    expect(pollOnceLoaded(query(undefined))).toBe(false);
    expect(pollOnceLoaded(query({ events: [] }))).toBe(10_000);
  });
});

describe("a staff change that was refused", () => {
  it("tells a missing person apart from a missing page", () => {
    expect(describeStaffError(failure(404, "STAFF_NOT_FOUND"))).toMatch(/find that staff member/);
    expect(describeStaffError(failure(404, "NOT_FOUND"))).toMatch(/not available for your club/);
  });

  it.each([
    [failure(409, "PIN_TAKEN"), /PIN is already assigned/],
    [failure(400, "VALIDATION_ERROR"), /Check the name, email and PIN/],
    [failure(403, "ADMIN_REQUIRED"), /Only a club admin/]
  ])("explains %o", (error, sentence) => {
    expect(describeStaffError(error)).toMatch(sentence);
  });
});

describe("a check-in that was refused", () => {
  it("says guests need a member with them", () => {
    expect(describeCheckinError(failure(422, "GUESTS_NEED_MEMBER"))).toBe(
      "Guests come in with a member. Check a family member in first."
    );
  });
});
