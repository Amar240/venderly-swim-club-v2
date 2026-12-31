const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/**
 * The transactions in GoHighLevel's answer, or null when it is not clear where they are. The
 * documentation says they are in "data", but no real answer has been seen yet, so any name will do
 * as long as there is only one list.
 */
export const findTransactions = (body: unknown): unknown[] | null => {
  if (Array.isArray(body)) return body;
  if (!isRecord(body)) return null;
  const lists = Object.values(body).filter((value): value is unknown[] => Array.isArray(value));
  return lists.length === 1 ? (lists[0] ?? null) : null;
};

/** True only when GoHighLevel says so. A missing or unexpected liveMode counts as a live payment. */
export const isTestModeTransaction = (transaction: unknown): boolean =>
  isRecord(transaction) && (transaction.liveMode === false || transaction.liveMode === "false");
