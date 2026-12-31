import { setTimeout as sleep } from "node:timers/promises";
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
};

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

/** The only place that calls GoHighLevel. Logs never hold the token, the query or anything GoHighLevel sent. */
export const createGhlClient = ({ token, fetch, wait = sleep }: GhlClientOptions): GhlClient => {
  const fail = (name: GhlErrorName, path: string, status: number | null): GhlError => {
    logger.warn("GoHighLevel request failed", { error: name, path, status });
    return new GhlError(name);
  };

  /** Reads the status only. The body can hold families' details, so it is thrown away unread. */
  const check = async (path: string, query: Record<string, string>): Promise<void> => {
    const url = `${BASE_URL}${path}?${new URLSearchParams(query).toString()}`;

    for (let attempt = 1; ; attempt += 1) {
      let response: Response;
      try {
        response = await fetch(url, {
          headers: { Accept: "application/json", Authorization: `Bearer ${token}`, Version: API_VERSION },
          redirect: "manual",
          signal: AbortSignal.timeout(TIMEOUT_MS)
        });
      } catch {
        throw fail("unavailable", path, null);
      }
      await response.body?.cancel().catch(() => undefined);
      if (response.ok) return;

      const error = nameError(response.status);
      const waitMs = readRetryAfterMs(response) ?? FIRST_BACKOFF_MS * 2 ** (attempt - 1);
      const canRetry = error === "rate_limited" || error === "unavailable";
      if (!canRetry || attempt === MAX_TRIES || waitMs > MAX_WAIT_MS) throw fail(error, path, response.status);
      await wait(waitMs);
    }
  };

  return {
    checkTransactions: (locationId) =>
      check("/payments/transactions", { altId: locationId, altType: "location", limit: "1" }),
    checkFormSubmissions: (locationId) => check("/forms/submissions", { locationId, limit: "1" })
  };
};
