import { describe, expect, it } from "vitest";
import { findTransactions, isTestModeTransaction } from "../../src/lib/ghlTransactions";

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
