import { describe, expect, it } from "vitest";
import { createWebhookSecret, hashWebhookSecret, webhookSecretMatches } from "../../src/lib/webhookSecret";

describe("webhook secrets", () => {
  it("makes a different 32-byte base64url secret each time", () => {
    const secret = createWebhookSecret();

    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(secret, "base64url")).toHaveLength(32);
    expect(createWebhookSecret()).not.toBe(secret);
  });

  it("stores a SHA-256 hash, not the secret", () => {
    // The published SHA-256 test value for "abc".
    expect(hashWebhookSecret("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("accepts only the secret the hash was made from", () => {
    const secret = createWebhookSecret();
    const hash = hashWebhookSecret(secret);

    expect(webhookSecretMatches(secret, hash)).toBe(true);
    expect(webhookSecretMatches(`${secret}x`, hash)).toBe(false);
    expect(webhookSecretMatches(secret.slice(0, -1), hash)).toBe(false);
    expect(webhookSecretMatches(createWebhookSecret(), hash)).toBe(false);
    expect(webhookSecretMatches(hash, hash)).toBe(false);
  });

  it.each([
    ["no secret sent", undefined, hashWebhookSecret("abc")],
    ["an empty secret", "", hashWebhookSecret("")],
    ["no hash saved", "abc", null],
    ["an empty hash", "abc", ""],
    ["a damaged hash", "abc", "not-hex"]
  ])("refuses %s without throwing", (_case, secret, hash) => {
    expect(webhookSecretMatches(secret, hash)).toBe(false);
  });
});
