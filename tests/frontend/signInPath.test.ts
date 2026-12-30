import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPinClub, getClubSignInPath, getSignInPath, rememberPinClub } from "../../frontend/src/lib/signInPath";

describe("where to send someone who needs to sign in", () => {
  beforeEach(() => {
    const saved = new Map<string, string>();
    vi.stubGlobal("window", {
      sessionStorage: {
        getItem: (key: string) => saved.get(key) ?? null,
        setItem: (key: string, value: string) => saved.set(key, value),
        removeItem: (key: string) => saved.delete(key)
      }
    });
    return () => vi.unstubAllGlobals();
  });

  it("is the admin sign-in page by default", () => {
    expect(getSignInPath()).toBe("/login");
  });

  it("is the club's own page after a PIN sign-in, so a refresh or sign-out keeps the keypad", () => {
    rememberPinClub("test-club");
    expect(getSignInPath()).toBe("/login/test-club");
  });

  it("is the admin sign-in page again after an admin signs in", () => {
    rememberPinClub("test-club");
    forgetPinClub();
    expect(getSignInPath()).toBe("/login");
  });

  it("builds a safe path from any slug", () => {
    expect(getClubSignInPath("a/b?c")).toBe("/login/a%2Fb%3Fc");
  });
});
