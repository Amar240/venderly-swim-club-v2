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

  it("reads the sample, except the failed payment whose two amounts disagree", () => {
    const { transactions, unreadableCount } = readTransactions(sampleTransactions());

    expect(transactions.map(({ amountCents, status }) => [amountCents, status])).toEqual([
      [90_200, "succeeded"],
      [93_200, "succeeded"],
      [70_000, "succeeded"]
    ]);
    expect(unreadableCount).toBe(1);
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
