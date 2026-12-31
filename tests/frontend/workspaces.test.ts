import { describe, expect, it } from "vitest";
import {
  canOpenClubDashboard,
  getClubNavGroups,
  getHomePath,
  getPlatformNavGroups,
  getRoleLabel,
  getRoleRedirect
} from "../../frontend/src/lib/workspaces";

const clubAdmin = { role: "ADMIN" } as const;
const poolStaff = { role: "STAFF" } as const;
const demoAdmin = { role: "ADMIN", demoAdmin: true } as const;
const platformAdmin = { role: "ADMIN", platformAdmin: true } as const;

const realClub = { isInternal: false };
const internalClub = { isInternal: true };

const labels = (groups: ReturnType<typeof getClubNavGroups>) =>
  groups.map(({ label, items }) => [label, items.map((item) => item.label)]);

describe("club dashboard menu", () => {
  const fullMenu = [
    ["Pool", ["Today", "Members"]],
    ["Club", ["Reports", "Staff", "Activity", "Form submissions", "Settings"]]
  ];

  it.each([
    ["a club admin", clubAdmin, fullMenu],
    ["pool staff", poolStaff, [["Pool", ["Today", "Members"]]]],
    ["a demo admin", demoAdmin, [["Pool", ["Today", "Members"]], ["Club", ["Reports", "Activity"]]]],
    ["a platform admin", platformAdmin, fullMenu]
  ])("shows %s the right pages", (_who, staff, expected) => {
    expect(labels(getClubNavGroups(staff))).toEqual(expected);
  });

  it.each([clubAdmin, poolStaff, demoAdmin, platformAdmin])("has no trace of Venderly for %o", (staff) => {
    expect(JSON.stringify(getClubNavGroups(staff, 340))).not.toMatch(/venderly|platform/i);
  });

  it("counts households once they are known, including zero", () => {
    const membersItem = (count?: number) => getClubNavGroups(clubAdmin, count)[0]?.items[1];

    expect(membersItem()?.count).toBeUndefined();
    expect(membersItem(0)?.count).toEqual({ value: 0, unit: "households" });
  });
});

describe("Venderly menu", () => {
  it("has Clubs, with its count, and Team under it", () => {
    expect(getPlatformNavGroups(platformAdmin, 3)).toEqual([
      {
        label: "Manage",
        items: [
          { label: "Clubs", to: "/platform/clubs", count: { value: 3, unit: "clubs" } },
          { label: "Team", to: "/platform/team" }
        ]
      }
    ]);
  });

  it.each([clubAdmin, poolStaff, demoAdmin, null])("is empty for %o", (staff) => {
    expect(getPlatformNavGroups(staff, 3)).toEqual([]);
  });
});

describe("opening /platform pages", () => {
  it.each([clubAdmin, poolStaff, demoAdmin, null])("sends %o to the club dashboard", (staff) => {
    expect(getRoleRedirect(staff, realClub, { platformOnly: true })).toBe("/dashboard");
  });

  it("lets a platform admin in", () => {
    expect(getRoleRedirect(platformAdmin, realClub, { platformOnly: true })).toBeNull();
  });
});

describe("opening admin pages of a club", () => {
  it("turns away pool staff and lets admins in", () => {
    expect(getRoleRedirect(poolStaff, realClub, { adminOnly: true })).toBe("/dashboard");
    expect(getRoleRedirect(clubAdmin, realClub, { adminOnly: true })).toBeNull();
    expect(getRoleRedirect(poolStaff, realClub, {})).toBeNull();
  });
});

describe("after sign-in", () => {
  it.each([
    ["club admin", clubAdmin, "/dashboard", "Club admin"],
    ["pool staff", poolStaff, "/dashboard", "Staff"],
    ["demo admin", demoAdmin, "/dashboard", "Club admin"],
    ["platform admin", platformAdmin, "/platform/clubs", "Venderly admin"]
  ])("takes a %s to the right place with the right label", (_who, staff, path, label) => {
    expect(getHomePath(staff)).toBe(path);
    expect(getRoleLabel(staff)).toBe(label);
  });
});

describe("someone whose home club is Venderly's own", () => {
  it.each([{}, { adminOnly: true }])("sends a Venderly admin from club pages (%o) to the Venderly workspace", (page) => {
    expect(getRoleRedirect(platformAdmin, internalClub, page)).toBe("/platform/clubs");
    expect(canOpenClubDashboard(platformAdmin, internalClub)).toBe(false);
  });

  it("lets a Venderly admin stay in the Venderly workspace", () => {
    expect(getRoleRedirect(platformAdmin, internalClub, { platformOnly: true })).toBeNull();
  });

  it("keeps the club dashboard for a Venderly admin whose home club is a real club", () => {
    expect(getRoleRedirect(platformAdmin, realClub, { adminOnly: true })).toBeNull();
    expect(canOpenClubDashboard(platformAdmin, realClub)).toBe(true);
  });

  it("never sends anyone back and forth when they are not a Venderly admin", () => {
    expect(getRoleRedirect(clubAdmin, internalClub, { platformOnly: true })).toBe("/dashboard");
    expect(getRoleRedirect(clubAdmin, internalClub, {})).toBeNull();
  });
});
