import { describe, expect, it } from "vitest";
import { isLinkRefused, memberErrorMessage } from "../../member-site/src/lib/memberApi";
import { isScheduledPaymentPaid } from "../../member-site/src/lib/scheduledPayments";

const failure = (status: number, message = "From the server") => ({
  response: { status, data: { status: "error", error: { code: "CODE", message } } }
});
const offline = new Error("Network Error");

describe("Errors from the member API", () => {
  it("takes only a 401 to mean the link does not work", () => {
    expect(isLinkRefused(failure(401))).toBe(true);
    for (const error of [failure(429), failure(503), failure(500), offline, undefined]) expect(isLinkRefused(error)).toBe(false);
  });

  it.each([400, 404, 409, 429, 503])("shows the message of a %i", (status) => {
    expect(memberErrorMessage(failure(status), "Fallback")).toBe("From the server");
  });

  it("uses its own words when the answer has none a family can use", () => {
    const page = { response: { status: 502, data: "<html>" } };
    for (const error of [failure(401), failure(500), failure(503, ""), page, offline, null]) {
      expect(memberErrorMessage(error, "Fallback")).toBe("Fallback");
    }
  });
});

describe("The payments of a plan", () => {
  it("shows the first as paid only once a payment is confirmed", () => {
    expect(isScheduledPaymentPaid(0, 0)).toBe(false);
    expect(isScheduledPaymentPaid(0, 15_000)).toBe(true);
  });

  it("keeps later payments scheduled", () => {
    expect(isScheduledPaymentPaid(1, 15_000)).toBe(false);
  });
});
