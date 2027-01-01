import { afterEach, describe, expect, it, vi } from "vitest";
import {
  describeWelcomeEmail,
  getMemberEmailVia,
  getWelcomeStanding,
  isBeingSent,
  isReadyForNextTry,
  type MemberEmailTry
} from "../../src/lib/memberEmailRules";

const NOW = Date.parse("2027-01-02T12:00:00Z");
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000);
const sent = (minutes: number): MemberEmailTry => ({ status: "sent", error: null, createdAt: minutesAgo(minutes) });
const failed = (minutes: number, error = "unavailable"): MemberEmailTry => ({
  status: "failed",
  error,
  createdAt: minutesAgo(minutes)
});

describe("member email rules", () => {
  afterEach(() => void vi.unstubAllEnvs());

  it.each([
    ["ses", "ses"],
    ["ghl", "ghl"],
    ["SES", "ghl"],
    [undefined, "ghl"]
  ])("with MEMBER_EMAIL_VIA %s sends through %s", (setting, via) => {
    vi.stubEnv("MEMBER_EMAIL_VIA", setting);
    expect(getMemberEmailVia()).toBe(via);
  });

  it("keeps a household that was never tried waiting until the button is pressed", () => {
    expect(getWelcomeStanding([], null)).toBe("waiting");
    expect(getWelcomeStanding([], minutesAgo(1))).toBe("due");
  });

  it("tries again until the third failure, and gives the tries back when the button is pressed", () => {
    const tries = [failed(10), failed(20), failed(30)];
    expect(getWelcomeStanding(tries.slice(1), null)).toBe("due");
    expect(getWelcomeStanding(tries, null)).toBe("stopped");
    expect(getWelcomeStanding(tries, minutesAgo(40))).toBe("stopped");
    expect(getWelcomeStanding(tries, minutesAgo(5))).toBe("due");
  });

  it("waits 5 minutes between two tries", () => {
    expect(isReadyForNextTry([failed(4)], NOW)).toBe(false);
    expect(isReadyForNextTry([failed(5), failed(30)], NOW)).toBe(true);
  });

  it("treats an unfinished try as being sent for 2 minutes, then as failed", () => {
    expect(isBeingSent([failed(1, "not_finished")], NOW)).toBe(true);
    expect(isBeingSent([failed(2, "not_finished")], NOW)).toBe(false);
    expect(isBeingSent([failed(1)], NOW)).toBe(false);
  });

  it("describes how the welcome email is going", () => {
    const describeTries = (...tries: MemberEmailTry[]) => describeWelcomeEmail(tries, null, NOW);
    expect(describeTries()).toEqual({ state: "not_sent", sentAt: null, error: null, willTryAgain: false });
    expect(describeTries(failed(1, "not_finished"))).toMatchObject({ state: "sending" });
    expect(describeTries(sent(1), failed(9))).toMatchObject({ state: "sent", sentAt: minutesAgo(1), error: null });
    expect(describeTries(failed(1))).toMatchObject({ state: "failed", error: "unavailable", willTryAgain: true });
    expect(describeTries(failed(1), failed(11), failed(21))).toMatchObject({ state: "failed", willTryAgain: false });
    expect(describeTries(failed(1), sent(9))).toMatchObject({ state: "failed", sentAt: minutesAgo(9), willTryAgain: false });
  });
});
