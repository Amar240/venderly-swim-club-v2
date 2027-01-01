import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { logger } from "./logger";

const BASE_URL = "https://services.leadconnectorhq.com";
// HighLevel released v4 on 2026-12-23. 2021-07-28 is still supported but no longer maintained.
const API_VERSION = "2021-07-28";
const TIMEOUT_MS = 10_000;
const MAX_TRIES = 3;
const FIRST_BACKOFF_MS = 500;
/** Someone is waiting for the answer, so a longer Retry-After ends the call instead. */
const MAX_WAIT_MS = 10_000;

export type GhlErrorName = "unauthorized" | "missing_scope" | "rate_limited" | "unavailable" | "bad_response";

export class GhlError extends Error {
  public readonly name: GhlErrorName;

  public constructor(name: GhlErrorName) {
    super(`GoHighLevel request failed: ${name}`);
    this.name = name;
  }
}

type GhlClientOptions = {
  token: string;
  fetch: typeof globalThis.fetch;
  wait?: (ms: number) => Promise<unknown>;
};

export type GhlClient = {
  /** Resolves when the token can read the location's payments, and throws a GhlError when it cannot. */
  checkTransactions: (locationId: string) => Promise<void>;
  /** The same for form submissions. */
  checkFormSubmissions: (locationId: string) => Promise<void>;
  /** One contact's newest payments, as GoHighLevel sent them. They can be live and can hold personal details. */
  listTransactionsForContact: (locationId: string, contactId: string) => Promise<unknown>;
  /** Emails a contact from the club's own address. Resolves once GoHighLevel accepts it, with its message id if it gave one. */
  sendEmailToContact: (contactId: string, subject: string, html: string) => Promise<string | null>;
};

type GhlRequest = {
  query?: Record<string, string>;
  /** Sent as JSON. Such a request is a POST. */
  body?: Record<string, string>;
  retriedErrors?: GhlErrorName[];
};

const sentMessageSchema = z.object({ messageId: z.string().min(1).max(200) });

const nameError = (status: number): GhlErrorName => {
  if (status === 401) return "unauthorized";
  if (status === 403) return "missing_scope";
  if (status === 429) return "rate_limited";
  return status >= 500 ? "unavailable" : "bad_response";
};

/** Retry-After is a number of seconds or a date. */
const readRetryAfterMs = (response: Response): number | null => {
  const value = response.headers.get("Retry-After")?.trim();
  if (!value) return null;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isNaN(ms) ? null : Math.max(0, ms);
};

const discardBody = async (response: Response): Promise<void> => {
  await response.body?.cancel().catch(() => undefined);
};

/** The only place that calls GoHighLevel. Logs never hold the token, the query or anything GoHighLevel sent. */
export const createGhlClient = ({ token, fetch, wait = sleep }: GhlClientOptions): GhlClient => {
  const fail = (name: GhlErrorName, path: string, status: number | null): GhlError => {
    logger.warn("GoHighLevel request failed", { error: name, path, status });
    return new GhlError(name);
  };

  /** Resolves with a successful answer, its body still unread. */
  const send = async (
    path: string,
    { query, body, retriedErrors = ["rate_limited", "unavailable"] }: GhlRequest
  ): Promise<Response> => {
    const url = `${BASE_URL}${path}${query ? `?${new URLSearchParams(query).toString()}` : ""}`;

    for (let attempt = 1; ; attempt += 1) {
      let response: Response;
      try {
        response = await fetch(url, {
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${token}`,
            Version: API_VERSION,
            ...(body ? { "Content-Type": "application/json" } : {})
          },
          ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
          redirect: "manual",
          signal: AbortSignal.timeout(TIMEOUT_MS)
        });
      } catch {
        throw fail("unavailable", path, null);
      }
      if (response.ok) return response;
      await discardBody(response);

      const error = nameError(response.status);
      const waitMs = readRetryAfterMs(response) ?? FIRST_BACKOFF_MS * 2 ** (attempt - 1);
      if (!retriedErrors.includes(error) || attempt === MAX_TRIES || waitMs > MAX_WAIT_MS) throw fail(error, path, response.status);
      await wait(waitMs);
    }
  };

  /** Reads the status only. The body can hold families' details, so it is thrown away unread. */
  const check = async (path: string, query: Record<string, string>): Promise<void> => {
    await discardBody(await send(path, { query }));
  };

  const read = async (path: string, query: Record<string, string>): Promise<unknown> => {
    const response = await send(path, { query });
    try {
      return await response.json();
    } catch (error) {
      // Not JSON, or the connection ended early. The error can quote the body, so only its kind is used.
      throw fail(error instanceof SyntaxError ? "bad_response" : "unavailable", path, response.status);
    }
  };

  return {
    checkTransactions: (locationId) =>
      check("/payments/transactions", { altId: locationId, altType: "location", limit: "1" }),
    checkFormSubmissions: (locationId) => check("/forms/submissions", { locationId, limit: "1" }),
    listTransactionsForContact: (locationId, contactId) =>
      read("/payments/transactions", { altId: locationId, altType: "location", contactId, limit: "50" }),
    sendEmailToContact: async (contactId, subject, html) => {
      const response = await send("/conversations/messages", {
        body: { type: "Email", contactId, subject, html },
        // After any other failure the email may have gone out already, so the caller decides when to try again.
        retriedErrors: ["rate_limited"]
      });
      // GoHighLevel accepted the email, so an answer that cannot be read must not count as a failure.
      const answer: unknown = await response.json().catch(() => null);
      return sentMessageSchema.safeParse(answer).data?.messageId ?? null;
    }
  };
};
