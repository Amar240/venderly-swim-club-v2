import { afterEach, describe, expect, it, vi } from "vitest";

const { savePricing } = vi.hoisted(() => ({ savePricing: vi.fn() }));
vi.mock("../../frontend/src/lib/api", () => ({ savePricing, fetchPricing: vi.fn() }));

import { savePricingAndSeason } from "../../frontend/src/hooks/usePricing";
import { authStore, type SignedInSession } from "../../frontend/src/lib/auth";
import { getInitials } from "../../frontend/src/lib/initials";
import { getSeasonLabel } from "../../frontend/src/lib/workspaces";

const signedIn: SignedInSession = {
  token: "test-token",
  staff: { id: "staff-1", clubId: "club-1", email: "admin@example.com", name: "Test Admin", role: "ADMIN" },
  club: { id: "club-1", name: "Test Club", slug: "test-club", isInternal: false, seasonYear: null }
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

describe("season under the club's name", () => {
  const input = {
    seasonYear: 2027,
    firstMemberCents: 61_200,
    additionalMemberCents: 3_000,
    maxAdults: 2,
    maxChildren: 6,
    childMaxAge: 20,
    membershipTypes: [
      { name: "New member, trial year", bondCents: 10_000, trial: true },
      { name: "Bond paid in full", bondCents: 0, trial: false }
    ],
    ownerNowCents: 10_000,
    adultAsChildFeeCents: 5_000,
    babysitterPriceCents: 10_000,
    babysitterLimit: 1,
    guestPassAdultCents: 1_000,
    guestPassChildCents: 500
  };
  const label = () => getSeasonLabel(authStore.getSession().club);

  afterEach(() => authStore.clear());

  it("shows no line for a club with no pricing, then the saved season without signing in again", async () => {
    authStore.setSession(signedIn);
    expect(label()).toBeUndefined();
    const listener = vi.fn();
    const unsubscribe = authStore.subscribe(listener);
    savePricing.mockResolvedValueOnce(input);

    await savePricingAndSeason(input);

    expect(label()).toBe("2027 season");
    expect(listener).toHaveBeenCalledOnce();
    expect(authStore.getSession()).toEqual({
      ...signedIn,
      club: { ...signedIn.club, seasonYear: 2027 },
      demoTempPin: null
    });
    unsubscribe();
  });

  it("keeps the old season when the save fails", async () => {
    authStore.setSession({ ...signedIn, club: { ...signedIn.club, seasonYear: 2026 } });
    savePricing.mockRejectedValueOnce(new Error("offline"));

    await expect(savePricingAndSeason(input)).rejects.toThrow("offline");
    expect(label()).toBe("2026 season");
  });

  it("stays signed out when a save finishes after sign-out", async () => {
    savePricing.mockResolvedValueOnce(input);

    await savePricingAndSeason(input);
    expect(authStore.getSession().club).toBeNull();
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
