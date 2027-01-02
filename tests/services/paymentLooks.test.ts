import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const checkPayment = vi.hoisted(() => vi.fn());
vi.mock("../../src/services/paymentConfirmation", () => ({ confirmPaymentInBackground: checkPayment }));

import { lookForPaymentInBackground } from "../../src/services/paymentLooks";

describe("looking for a new household's payment", () => {
  let lookedAt: number[];
  const SAVED_AT = Date.parse("2027-01-02T12:00:00Z");
  /** One answer for each look. The last one goes on. */
  const answer = (...outcomes: unknown[]) =>
    checkPayment.mockImplementation(async () => {
      lookedAt.push((Date.now() - SAVED_AT) / 1000);
      return outcomes.length > 1 ? outcomes.shift() : outcomes[0];
    });

  beforeEach(() => {
    vi.useFakeTimers({ now: SAVED_AT });
    lookedAt = [];
    checkPayment.mockReset();
  });
  afterEach(() => void vi.useRealTimers());

  it("looks at once and at 15, 45, 90, 180 and 300 seconds, and then leaves it to the timed job", async () => {
    answer("not_found");
    await lookForPaymentInBackground("household-1");
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(lookedAt).toEqual([0, 15, 45, 90, 180, 300]);
    expect(checkPayment).toHaveBeenCalledWith("household-1");
  });

  it.each(["confirmed", "already_confirmed", "amount_differs", "several_payments", "refunded"])(
    "stops after %s",
    async (outcome) => {
      answer("not_found", outcome);
      await lookForPaymentInBackground("household-1");
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(lookedAt).toEqual([0, 15]);
      expect(vi.getTimerCount()).toBe(0);
    }
  );

  it.each(["ghl_unavailable", "ghl_unauthorized", "not_connected", null])("goes on after %s", async (outcome) => {
    answer(outcome, outcome, "confirmed");
    await lookForPaymentInBackground("household-1");
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(lookedAt).toEqual([0, 15, 45]);
  });

  it("waits for a slow look to end before the next one", async () => {
    let finish: (outcome: string) => void = () => undefined;
    checkPayment.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const firstLook = lookForPaymentInBackground("household-1");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(checkPayment).toHaveBeenCalledTimes(1);

    answer("confirmed");
    finish("not_found");
    await firstLook;
    await vi.advanceTimersByTimeAsync(0);
    expect(lookedAt).toEqual([20]);
  });

  it("does not keep the server alive", async () => {
    const setTimer = vi.spyOn(globalThis, "setTimeout");
    answer("not_found");
    await lookForPaymentInBackground("household-1");
    expect(setTimer.mock.results[0]?.value.hasRef()).toBe(false);
  });
});
