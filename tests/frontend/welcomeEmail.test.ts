import { describe, expect, it } from "vitest";
import {
  describeLastFailure,
  describeStartAction,
  describeStarted,
  describeWelcomeEmail,
  describeWelcomeProgress
} from "../../frontend/src/lib/welcomeEmail";

const SENT_AT = new Date(new Date().getFullYear(), 0, 1, 12).toISOString();
const failed = { state: "failed" as const, sentAt: null, error: "missing_scope", willTryAgain: false };
const progress = { contactEmail: null, isStarted: true, waiting: 0, stopped: 0, due: 0, lastError: null, isTestMode: false };

describe("welcome email wording", () => {
  it("says when it was sent, or that it was not", () => {
    const quiet = { sentAt: null, error: null, willTryAgain: false };
    expect(describeWelcomeEmail({ ...quiet, state: "sent", sentAt: SENT_AT }).status).toBe("Welcome email: sent Jan 1");
    expect(describeWelcomeEmail({ ...quiet, state: "not_sent" }).status).toBe("Welcome email: not sent yet");
  });

  it("tells the office to send the link another way once the tries are used up", () => {
    const { status, detail } = describeWelcomeEmail(failed);
    expect(status).toBe("Welcome email could not be sent");
    expect(detail).toContain("copy the link");
    expect(describeWelcomeEmail({ ...failed, willTryAgain: true }).detail).toContain("try again in a few minutes");
  });

  it.each(["unauthorized", "missing_scope"])("names the permission to Venderly only when the error is %s", (error) => {
    expect(describeLastFailure({ ...progress, lastError: error })).toBe(
      "GoHighLevel refused to send. Check that the token is still valid and has the permission conversations/message.write."
    );
    expect(JSON.stringify(describeWelcomeEmail({ ...failed, error }))).not.toContain("message.write");
  });

  it("has words for a reason it does not know", () => {
    expect(describeWelcomeEmail({ ...failed, error: "brand_new" }).detail).toContain("Something went wrong on our side.");
    expect(describeLastFailure(progress)).toBeNull();
  });

  it("counts the households for the club panel", () => {
    expect(describeWelcomeProgress({ ...progress, waiting: 1, stopped: 2, due: 3 })).toEqual([
      "1 household became active before welcome emails existed and is waiting.",
      "The email to 2 households could not be sent after 3 tries.",
      "3 households will get the email by themselves soon."
    ]);
    expect(describeWelcomeProgress(progress)).toEqual([
      "No household is waiting. New households get the email when their payment is confirmed."
    ]);
  });

  it("offers to start a new club before any household is waiting, and nothing once that is done", () => {
    const newClub = { ...progress, isStarted: false };
    expect(describeStartAction(newClub)).toBe("Start welcome emails");
    expect(describeStartAction({ ...newClub, isTestMode: true })).toBe("Start welcome emails (test payment mode)");
    expect(describeWelcomeProgress(newClub)).toHaveLength(2);
    expect(describeStarted(progress)).toContain("Welcome emails started.");
    expect(describeStartAction(progress)).toBeNull();
  });

  it("offers to send when households are waiting or were given up on", () => {
    expect(describeStartAction({ ...progress, isStarted: false, waiting: 2 })).toBe("Send welcome emails");
    expect(describeStartAction({ ...progress, stopped: 1 })).toBe("Send welcome emails");
    expect(describeStarted({ ...progress, due: 2 })).toContain("within 10 minutes");
  });

  it("never claims that an email was delivered", () => {
    const states = (["not_sent", "sending", "sent", "failed"] as const).map((state) =>
      describeWelcomeEmail({ ...failed, state, sentAt: SENT_AT })
    );
    expect(JSON.stringify(states)).not.toMatch(/delivered/i);
  });
});
