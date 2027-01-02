import { z } from "zod";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/**
 * The transactions in GoHighLevel's answer, or null when it is not clear where they are. They were in
 * "data" in the sample we took, but any name will do as long as there is only one list.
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

const dollarsToCents = (dollars: number): number => Math.round(dollars * 100);
const dollars = z.number().finite().nonnegative();
const optionalText = z.string().nullish();

/** Only these fields are read. zod drops the rest, such as card details and the payer's IP address. */
const transactionSchema = z.object({
  _id: z.string().min(1),
  contactId: z.string().min(1),
  amount: dollars,
  currency: z.string(),
  status: z.string(),
  liveMode: z.boolean(),
  entitySourceType: optionalText,
  entitySourceId: optionalText,
  entitySourceMeta: z.object({ submissionId: optionalText }).nullish(),
  chargeId: optionalText,
  createdAt: z.string().datetime({ offset: true }),
  amountRefunded: dollars,
  chargeSnapshot: z.object({ amount_received: z.number().nullish() }).nullish()
});

export type GhlTransaction = {
  id: string;
  contactId: string;
  amountCents: number;
  refundedCents: number;
  currency: string;
  status: string;
  liveMode: boolean;
  sourceType: string | null;
  sourceId: string | null;
  submissionId: string | null;
  chargeId: string | null;
  createdAt: Date;
};

type ReadResult = { kind: "readable" | "not_ready"; transaction: GhlTransaction } | { kind: "unreadable" };

const readTransaction = (item: unknown): ReadResult => {
  const parsed = transactionSchema.safeParse(item);
  if (!parsed.success) return { kind: "unreadable" };
  const { data } = parsed;
  const amountCents = dollarsToCents(data.amount);
  const transaction: GhlTransaction = {
    id: data._id,
    contactId: data.contactId,
    amountCents,
    refundedCents: dollarsToCents(data.amountRefunded),
    currency: data.currency,
    status: data.status,
    liveMode: data.liveMode,
    sourceType: data.entitySourceType ?? null,
    sourceId: data.entitySourceId ?? null,
    submissionId: data.entitySourceMeta?.submissionId ?? null,
    chargeId: data.chargeId ?? null,
    createdAt: new Date(data.createdAt)
  };

  // Stripe's own figure, in cents.
  const receivedCents = data.chargeSnapshot?.amount_received ?? null;
  if (data.status !== "succeeded" && !receivedCents && transaction.refundedCents === 0) {
    return { kind: "not_ready", transaction };
  }
  // When the two amounts disagree, neither can be trusted.
  if (receivedCents !== null && receivedCents !== amountCents) return { kind: "unreadable" };
  return { kind: "readable", transaction };
};

/** For the log, so only a short plain word gets through. */
const nameStatus = (item: unknown): string => {
  const status = isRecord(item) ? item.status : null;
  return typeof status === "string" && /^[a-z]+(_[a-z]+)*$/.test(status) && status.length <= 30 ? status : "other";
};

export type ReadTransactions = {
  transactions: GhlTransaction[];
  /** No money has arrived: still being paid, or failed for good. */
  notReady: GhlTransaction[];
  unreadableCount: number;
  /** Each status once, of every item, in alphabetical order. */
  statuses: string[];
};

/** Keeps what confirming a payment needs, and counts the items that could not be read. */
export const readTransactions = (items: unknown[]): ReadTransactions => {
  const results = items.map(readTransaction);
  const pick = (kind: "readable" | "not_ready") =>
    results.flatMap((result) => (result.kind === kind ? [result.transaction] : []));
  return {
    transactions: pick("readable"),
    notReady: pick("not_ready"),
    unreadableCount: results.filter(({ kind }) => kind === "unreadable").length,
    statuses: [...new Set(items.map(nameStatus))].sort()
  };
};
