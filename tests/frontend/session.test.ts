import { afterEach, describe, expect, it, vi } from "vitest";
import { authStore, type SignedInSession } from "../../frontend/src/lib/auth";
import { getInitials } from "../../frontend/src/lib/initials";

const signedIn: SignedInSession = {
  token: "test-token",
  staff: { id: "staff-1", clubId: "club-1", email: "admin@example.com", name: "Test Admin", role: "ADMIN" },
  club: { id: "club-1", name: "Test Club", slug: "test-club", isInternal: false }
};

describe("stored session", () => {
  afterEach(() => authStore.clear());

  it("keeps the club from the sign-in response and tells listeners about it", () => {
    const listener = vi.fn();
    const unsubscribe = authStore.subscribe(listener);

    authStore.setSession(signedIn);

    expect(authStore.getSession()).toEqual({ ...signedIn, demoTempPin: null });
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ club: signedIn.club }));
    unsubscribe();
  });

  it("forgets the club on sign-out, so the next person never sees it", () => {
    authStore.setSession(signedIn);
    authStore.clear();

    expect(authStore.getSession()).toEqual({ token: null, staff: null, club: null, demoTempPin: null });
  });
});

describe("getInitials", () => {
  it.each([
    ["Graylyn Crest", "GC"],
    ["Wedgewood Swim Club", "WS"],
    ["Kevin P.", "KP"],
    ["  élan  ", "É"],
    ["Smith & Sons Pool", "SS"],
    ["", ""]
  ])("turns %j into %j", (name, initials) => {
    expect(getInitials(name)).toBe(initials);
  });
});
