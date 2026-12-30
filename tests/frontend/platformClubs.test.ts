import { afterEach, describe, expect, it } from "vitest";
import { authStore } from "../../frontend/src/lib/auth";
import { createClubSchema, getFieldConflict, suggestSlug } from "../../frontend/src/lib/clubForms";

describe("platform admin session", () => {
  afterEach(() => authStore.clear());

  it("keeps the platform admin flag from the sign-in response and drops it on sign-out", () => {
    authStore.setSession({
      token: "test-token",
      staff: {
        id: "staff-1",
        clubId: "club-1",
        email: "admin@example.com",
        name: "Test Admin",
        role: "ADMIN",
        platformAdmin: true
      },
      club: { id: "club-1", name: "Test Club", slug: "test-club", isInternal: false, seasonYear: null }
    });
    expect(authStore.getSession().staff?.platformAdmin).toBe(true);

    authStore.clear();
    expect(authStore.getSession().staff).toBeNull();
  });
});

describe("suggested slug", () => {
  it.each([
    ["Graylyn Crest", "graylyn-crest"],
    ["  St. José's Swim & Tennis  ", "st-joses-swim-tennis"],
    ["游泳", ""]
  ])("turns %j into %j", (name, slug) => {
    expect(suggestSlug(name)).toBe(slug);
  });

  it("never ends in a hyphen when a long name is cut", () => {
    const slug = suggestSlug(`${"a".repeat(49)} club`);
    expect(slug).toBe("a".repeat(49));
  });
});

describe("create club form", () => {
  const valid = { name: "Test Club", slug: "test-club", adminName: "Pat Lee", adminEmail: "pat@example.com" };

  it("tidies the email before sending it", () => {
    expect(createClubSchema.parse({ ...valid, adminEmail: " Pat@Example.com " }).adminEmail).toBe("pat@example.com");
  });

  it.each([
    ["slug", "Test Club"],
    ["slug", "ab"],
    ["name", " "],
    ["adminEmail", "pat@"]
  ])("rejects %s %j", (field, value) => {
    const result = createClubSchema.safeParse({ ...valid, [field]: value });
    expect(result.error?.issues[0]?.path).toEqual([field]);
  });

  it("puts each conflict beside the field that caused it", () => {
    expect(getFieldConflict("CLUB_SLUG_TAKEN")?.field).toBe("slug");
    expect(getFieldConflict("STAFF_EMAIL_TAKEN")?.field).toBe("adminEmail");
    expect(getFieldConflict("GHL_LOCATION_TAKEN")?.field).toBe("ghlLocationId");
    expect(getFieldConflict("INTERNAL_SERVER_ERROR")).toBeNull();
    expect(getFieldConflict(undefined)).toBeNull();
  });
});
