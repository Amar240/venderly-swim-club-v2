import { describe, expect, it } from "vitest";
import { findTransactions, isTestModeTransaction, readTransactions } from "../../src/lib/ghlTransactions";
import { payment, PRIVATE_DETAILS, sampleTransactions } from "../helpers/paymentSample";

describe("finding the transactions in GoHighLevel's answer", () => {
  it("finds the one list, whatever it is called", () => {
    const list = [{ _id: "1" }];
    expect(findTransactions({ data: list, totalCount: 1 })).toBe(list);
    expect(findTransactions({ transactions: list })).toBe(list);
    expect(findTransactions(list)).toBe(list);
    expect(findTransactions({ data: [], totalCount: 0 })).toEqual([]);
  });

  it.each([
    ["no list", { totalCount: 0 }],
    ["two lists", { data: [], live: [{ liveMode: true }] }],
    ["a list further down", { data: { items: [] } }],
    ["text", "data"],
    ["nothing", null]
  ])("is not sure with %s", (_case, body) => {
    expect(findTransactions(body)).toBeNull();
  });
});

describe("test mode", () => {
  it.each([[false], ["false"]])("accepts liveMode %j", (liveMode) => {
    expect(isTestModeTransaction({ liveMode })).toBe(true);
  });

  it.each([[true], ["true"], [undefined], [null], [0], [""], ["False"]])("treats liveMode %j as live", (liveMode) => {
    expect(isTestModeTransaction({ liveMode })).toBe(false);
  });

  it.each([[{}], [null], ["false"], [[]]])("treats %j as live", (transaction) => {
    expect(isTestModeTransaction(transaction)).toBe(false);
  });
});

describe("reading transactions", () => {
  const readOne = (item: unknown) => readTransactions([item]).transactions[0];

  it("reads the sample, and sets the failed payment apart because nothing was received", () => {
    const { transactions, notReady, unreadableCount, statuses } = readTransactions(sampleTransactions());

    expect(transactions.map(({ amountCents, status }) => [amountCents, status])).toEqual([
      [90_200, "succeeded"],
      [93_200, "succeeded"],
      [70_000, "succeeded"]
    ]);
    expect(notReady.map(({ amountCents, status }) => [amountCents, status])).toEqual([[70_000, "failed"]]);
    expect(unreadableCount).toBe(0);
    expect(statuses).toEqual(["failed", "succeeded"]);
  });

  it.each([
    ["pending, nothing received", { status: "pending", chargeSnapshot: { amount_received: 0 } }, "not ready"],
    ["pending, without Stripe's figure", { status: "pending", chargeSnapshot: undefined }, "not ready"],
    ["succeeded, nothing received", { chargeSnapshot: { amount_received: 0 } }, "unreadable"],
    ["pending, something else received", { status: "pending", chargeSnapshot: { amount_received: 5 } }, "unreadable"],
    ["refunded, without Stripe's figure", { status: "refunded", amountRefunded: 902, chargeSnapshot: undefined }, "readable"]
  ])("sorts a payment that is %s", (_case, changes, expected) => {
    const { transactions, notReady, unreadableCount } = readTransactions([{ ...payment(), ...changes }]);
    expect({ readable: transactions.length, "not ready": notReady.length, unreadable: unreadableCount }).toEqual({
      readable: 0,
      "not ready": 0,
      unreadable: 0,
      [expected]: 1
    });
  });

  it("names each status once, and only when it is a short plain word", () => {
    const withStatus = (status: unknown) => ({ ...payment(), status });
    const odd = ["pat@example.com", "Paid by Pat", "a".repeat(31), "", 7, undefined].map(withStatus);
    expect(readTransactions(odd).statuses).toEqual(["other"]);
    expect(readTransactions([null]).statuses).toEqual(["other"]);
    expect(readTransactions(["requires_capture", "pending", "pending"].map(withStatus)).statuses).toEqual([
      "pending",
      "requires_capture"
    ]);
  });

  it("keeps the listed fields and nothing else", () => {
    const { transactions } = readTransactions(sampleTransactions());

    expect(transactions[0]).toEqual({
      id: "SAMPLEtransaction0001",
      contactId: "SAMPLEcontactId00001",
      amountCents: 90_200,
      refundedCents: 0,
      currency: "usd",
      status: "succeeded",
      liveMode: false,
      sourceType: "form",
      sourceId: "5RxKuGMqCRGHU0AmU9pY",
      submissionId: "00000000-0000-4000-8000-000000000002",
      chargeId: "pi_SAMPLE0003",
      createdAt: new Date("2026-12-31T03:40:06.212Z")
    });
    for (const detail of PRIVATE_DETAILS) expect(JSON.stringify(transactions)).not.toContain(detail);
  });

  it.each([
    [902, 90_200],
    [49.99, 4_999],
    [0.1, 10],
    [1.15, 115],
    [0, 0]
  ])("reads $%d as %i cents", (amount, cents) => {
    expect(readOne(payment({ amount }))?.amountCents).toBe(cents);
    expect(readOne(payment({ amountRefunded: amount }))?.refundedCents).toBe(cents);
  });

  it("does not trust a payment whose cents disagree, but does without Stripe's figure", () => {
    expect(readOne({ ...payment(), chargeSnapshot: { amount_received: 90_199 } })).toBeUndefined();
    expect(readOne({ ...payment(), chargeSnapshot: undefined })?.amountCents).toBe(90_200);
  });

  it.each([
    ["no id", { _id: undefined }],
    ["an amount in text", { amount: "902" }],
    ["a negative amount", { amount: -1 }],
    ["no liveMode", { liveMode: undefined }],
    ["liveMode in text", { liveMode: "false" }],
    ["no refund figure", { amountRefunded: undefined }],
    ["an odd date", { createdAt: "yesterday" }]
  ])("skips and counts an item with %s", (_case, changes) => {
    const { transactions, unreadableCount } = readTransactions([{ ...payment(), ...changes }, null, payment()]);
    expect(transactions).toHaveLength(1);
    expect(unreadableCount).toBe(2);
  });
});
