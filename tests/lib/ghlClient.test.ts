import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGhlClient } from "../../src/lib/ghlClient";

const token = "pit-secret-token-for-tests";
const familyDetails = "family@example.com";

describe("GoHighLevel client", () => {
  const fetchMock = vi.fn<typeof globalThis.fetch>();
  const wait = vi.fn<(ms: number) => Promise<void>>();
  let logLines: string[];

  const client = () => createGhlClient({ token, fetch: fetchMock, wait });
  const answer = (status: number, headers?: Record<string, string>) =>
    new Response(JSON.stringify({ email: familyDetails }), { status, headers });

  beforeEach(() => {
    fetchMock.mockReset();
    wait.mockReset().mockResolvedValue(undefined);
    logLines = [];
    for (const method of ["log", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((line: unknown) => void logLines.push(String(line)));
    }
  });

  afterEach(() => {
    // Whatever a test did, neither the token nor anything GoHighLevel sent may reach the log.
    const log = logLines.join("\n");
    vi.restoreAllMocks();
    vi.useRealTimers();
    expect(log).not.toContain(token);
    expect(log).not.toContain(familyDetails);
  });

  it("asks for one transaction with the documented parameters and headers", async () => {
    fetchMock.mockResolvedValue(answer(200));

    await expect(client().checkTransactions("loc 1")).resolves.toBeUndefined();

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(
      "https://services.leadconnectorhq.com/payments/transactions?altId=loc+1&altType=location&limit=1"
    );
    const headers = new Headers(init?.headers);
    expect(headers.get("Version")).toBe("2021-07-28");
    expect(headers.get("Authorization")).toBe(`Bearer ${token}`);
    expect(init?.redirect).toBe("manual");
  });

  it("asks for one form submission with the documented parameters", async () => {
    fetchMock.mockResolvedValue(answer(200));

    await client().checkFormSubmissions("loc-1");

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://services.leadconnectorhq.com/forms/submissions?locationId=loc-1&limit=1"
    );
  });

  it("asks for one contact's 10 newest transactions and returns the parsed body", async () => {
    fetchMock.mockResolvedValue(answer(200));

    await expect(client().listTransactionsForContact("loc-1", "contact123")).resolves.toEqual({ email: familyDetails });

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://services.leadconnectorhq.com/payments/transactions?altId=loc-1&altType=location&contactId=contact123&limit=50"
    );
  });

  it("reports an answer that is not JSON without repeating it", async () => {
    fetchMock.mockResolvedValue(new Response(`<p>${familyDetails}</p>`, { status: 200 }));

    await expect(client().listTransactionsForContact("loc-1", "contact123")).rejects.toMatchObject({
      name: "bad_response",
      message: expect.not.stringContaining(familyDetails)
    });
    expect(logLines).toHaveLength(1);
  });

  it("never reads the body of a refused request for transactions", async () => {
    const response = answer(403);
    const cancel = vi.spyOn(response.body!, "cancel");
    fetchMock.mockResolvedValue(response);

    await expect(client().listTransactionsForContact("loc-1", "contact123")).rejects.toMatchObject({
      name: "missing_scope"
    });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it.each([200, 401])("throws the body of a %i answer away without reading it", async (status) => {
    const response = answer(status);
    const cancel = vi.spyOn(response.body!, "cancel");
    const reads = (["json", "text", "arrayBuffer"] as const).map((method) => vi.spyOn(response, method));
    fetchMock.mockResolvedValue(response);

    await client().checkTransactions("loc-1").catch(() => undefined);

    expect(cancel).toHaveBeenCalledOnce();
    for (const read of reads) expect(read).not.toHaveBeenCalled();
  });

  it("gives up after 10 seconds", async () => {
    const timedOut = AbortSignal.abort(new DOMException("Timed out", "TimeoutError"));
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(timedOut);
    fetchMock.mockImplementation((_url, init) => Promise.reject(init?.signal?.reason));

    await expect(client().checkTransactions("loc-1")).rejects.toMatchObject({ name: "unavailable" });

    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not log a network error's own words", async () => {
    fetchMock.mockRejectedValue(new TypeError(`bad header Bearer ${token}`));

    await expect(client().checkTransactions("loc-1")).rejects.toMatchObject({
      name: "unavailable",
      message: expect.not.stringContaining(token)
    });
  });

  it("waits as long as Retry-After says, then tries again", async () => {
    fetchMock.mockResolvedValueOnce(answer(429, { "Retry-After": "2" })).mockResolvedValueOnce(answer(200));

    await client().checkTransactions("loc-1");

    expect(wait.mock.calls).toEqual([[2000]]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(logLines).toEqual([]);
  });

  it("understands a Retry-After date", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-31T12:00:00Z") });
    fetchMock
      .mockResolvedValueOnce(answer(503, { "Retry-After": "Thu, 31 Dec 2026 12:00:03 GMT" }))
      .mockResolvedValueOnce(answer(200));

    await client().checkTransactions("loc-1");

    expect(wait.mock.calls).toEqual([[3000]]);
  });

  it("stops at once when Retry-After is too long to wait for", async () => {
    fetchMock.mockResolvedValue(answer(429, { "Retry-After": "3600" }));

    await expect(client().checkTransactions("loc-1")).rejects.toMatchObject({ name: "rate_limited" });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(wait).not.toHaveBeenCalled();
  });

  it.each([
    [429, "rate_limited"],
    [500, "unavailable"],
    [503, "unavailable"]
  ])("tries a %i three times with a growing wait, then reports %s", async (status, name) => {
    fetchMock.mockImplementation(() => Promise.resolve(answer(status)));

    await expect(client().checkTransactions("loc-1")).rejects.toMatchObject({ name });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls).toEqual([[500], [1000]]);
  });

  describe("sending an email to a contact", () => {
    const html = '<a href="https://members.example.com/my-graylyn#SMH1.secret">Open</a>';
    const sendEmail = () => client().sendEmailToContact("contact123", "Welcome", html);

    afterEach(() => {
      const log = logLines.join("\n");
      for (const detail of ["contact123", "Welcome", "SMH1.secret", "message-1"]) expect(log).not.toContain(detail);
    });

    it("posts the documented fields without an address, and returns the message id", async () => {
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ conversationId: "conversation-1", messageId: "message-1" }), { status: 201 })
      );

      await expect(sendEmail()).resolves.toBe("message-1");

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(url).toBe("https://services.leadconnectorhq.com/conversations/messages");
      expect(init?.method).toBe("POST");
      expect(new Headers(init?.headers).get("Content-Type")).toBe("application/json");
      expect(new Headers(init?.headers).get("Version")).toBe("2021-07-28");
      expect(JSON.parse(String(init?.body))).toEqual({ type: "Email", contactId: "contact123", subject: "Welcome", html });
    });

    it.each(["not json", JSON.stringify({ messageId: 7 }), "null"])(
      "counts an accepted email as sent although the answer is %j",
      async (body) => {
        fetchMock.mockResolvedValue(new Response(body, { status: 201 }));
        await expect(sendEmail()).resolves.toBeNull();
      }
    );

    it("tries again at once only after a 429", async () => {
      fetchMock.mockResolvedValueOnce(answer(429)).mockResolvedValueOnce(answer(201));
      await expect(sendEmail()).resolves.toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it.each([
      [500, "unavailable"],
      [503, "unavailable"],
      [401, "unauthorized"],
      [403, "missing_scope"],
      [400, "bad_response"],
      [422, "bad_response"]
    ])("does not repeat a %i, because the email may have gone out", async (status, name) => {
      fetchMock.mockResolvedValue(answer(status));
      await expect(sendEmail()).rejects.toMatchObject({ name });
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it("does not repeat a timeout", async () => {
      fetchMock.mockRejectedValue(new DOMException("Timed out", "TimeoutError"));
      await expect(sendEmail()).rejects.toMatchObject({ name: "unavailable" });
      expect(fetchMock).toHaveBeenCalledOnce();
    });
  });

  it.each([
    [401, "unauthorized"],
    [403, "missing_scope"],
    [400, "bad_response"],
    [404, "bad_response"],
    [422, "bad_response"],
    [302, "bad_response"]
  ])("does not try a %i again, and logs only %s, the path and the status", async (status, name) => {
    fetchMock.mockResolvedValue(answer(status));

    await expect(client().checkFormSubmissions("loc-1")).rejects.toMatchObject({ name });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(logLines.map((line) => JSON.parse(line) as unknown)).toEqual([
      {
        level: "warn",
        message: "GoHighLevel request failed",
        timestamp: expect.any(String),
        error: name,
        path: "/forms/submissions",
        status
      }
    ]);
  });
});
