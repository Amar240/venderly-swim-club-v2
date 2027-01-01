import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLinkAddress, createLinkToken, hashLinkToken, readLinkToken } from "../../src/lib/householdLinks";

afterEach(() => vi.unstubAllEnvs());

describe("createLinkToken", () => {
  it("makes SMH1. followed by 32 random bytes in base64url", () => {
    const token = createLinkToken();
    expect(token).toMatch(/^SMH1\.[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token.slice(5), "base64url")).toHaveLength(32);
  });

  it("never makes the same token twice", () => {
    expect(new Set(Array.from({ length: 500 }, createLinkToken)).size).toBe(500);
  });
});

describe("hashLinkToken", () => {
  it("is the SHA-256 of the whole token", () => {
    const token = createLinkToken();
    expect(hashLinkToken(token)).toBe(createHash("sha256").update(token).digest("hex"));
  });
});

describe("readLinkToken", () => {
  const token = createLinkToken();

  it("reads the token from a bearer header", () => {
    expect(readLinkToken(`Bearer ${token}`)).toBe(token);
  });

  it.each([undefined, "", "Bearer ", token, `Basic ${token}`, `Bearer ${token}x`, `Bearer ${token} x`, `Bearer SM1.${token.slice(5)}`])(
    "refuses a header that holds no link token",
    (header) => {
      expect(readLinkToken(header)).toBeNull();
    }
  );
});

describe("buildLinkAddress", () => {
  const withSites = (memberSite: string, dashboard: string) => {
    vi.stubEnv("MEMBER_SITE_URL", memberSite);
    vi.stubEnv("DASHBOARD_URL", dashboard);
    return buildLinkAddress("TOKEN");
  };

  it("puts the token after the # of the member site's address", () => {
    expect(withSites("https://members.example.com", "https://office.example.com")).toBe(
      "https://members.example.com/my-graylyn#TOKEN"
    );
    expect(withSites("https://members.example.com/", "")).toBe("https://members.example.com/my-graylyn#TOKEN");
  });

  it("uses the dashboard's address when the member site has none", () => {
    expect(withSites("", "https://office.example.com")).toBe("https://office.example.com/my-graylyn#TOKEN");
  });

  it("gives no address when neither is set or the address is not one", () => {
    expect(withSites("", "")).toBeNull();
    expect(withSites("members", "")).toBeNull();
  });
});
