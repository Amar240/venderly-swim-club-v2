import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  IntegrationKeyError,
  isIntegrationKeyUsable,
  openSecret,
  sealSecret,
  warnIfIntegrationKeyIsNotUsable
} from "../../src/lib/secretBox";

const owner = { clubId: "club-1", provider: "ghl" };
const secret = "pit-example-token-for-tests";

const flipFirstByte = (encoded: string): string => {
  const bytes = Buffer.from(encoded, "base64");
  bytes[0] = (bytes[0] ?? 0) ^ 1;
  return bytes.toString("base64");
};

describe("secret box", () => {
  beforeEach(() => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("opens what it sealed, and never seals the same way twice", () => {
    const sealed = sealSecret(secret, owner);

    expect(openSecret(sealed, owner)).toBe(secret);
    expect(sealed.keyVersion).toBe(1);
    expect(JSON.stringify(sealed)).not.toContain(secret);
    const again = sealSecret(secret, owner);
    expect(again.iv).not.toBe(sealed.iv);
    expect(again.ciphertext).not.toBe(sealed.ciphertext);
  });

  it.each([
    ["another club", { ...owner, clubId: "club-2" }],
    ["another provider", { ...owner, provider: "stripe" }]
  ])("cannot be opened for %s", (_case, otherOwner) => {
    const sealed = sealSecret(secret, owner);
    expect(() => openSecret(sealed, otherOwner)).toThrow();
  });

  it.each(["ciphertext", "iv", "authTag"] as const)("refuses a changed %s", (part) => {
    const sealed = sealSecret(secret, owner);
    expect(() => openSecret({ ...sealed, [part]: flipFirstByte(sealed[part]) }, owner)).toThrow();
  });

  it("refuses a shortened auth tag", () => {
    const sealed = sealSecret(secret, owner);
    const authTag = Buffer.from(sealed.authTag, "base64").subarray(0, 4).toString("base64");
    expect(() => openSecret({ ...sealed, authTag }, owner)).toThrow();
  });

  it("refuses a secret sealed with another key or an unknown key version", () => {
    const sealed = sealSecret(secret, owner);
    expect(() => openSecret({ ...sealed, keyVersion: 2 }, owner)).toThrow();

    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    expect(() => openSecret(sealed, owner)).toThrow();
  });

  it.each([
    ["missing", ""],
    ["16 bytes", randomBytes(16).toString("base64")],
    ["33 bytes", randomBytes(33).toString("base64")],
    ["not base64", "replace-with-a-key!"],
    ["32 bytes with stray characters", `!${Buffer.alloc(32, 7).toString("base64")}`]
  ])("refuses a key that is %s, and warns once without showing it", (_case, key) => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", key);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    expect(isIntegrationKeyUsable()).toBe(false);
    expect(() => sealSecret(secret, owner)).toThrow(IntegrationKeyError);
    warnIfIntegrationKeyIsNotUsable();

    expect(warn).toHaveBeenCalledOnce();
    if (key) expect(String(warn.mock.calls[0]?.[0])).not.toContain(key);
  });

  it("does not warn when the key is usable", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    warnIfIntegrationKeyIsNotUsable();
    expect(warn).not.toHaveBeenCalled();
  });
});
