import type { SessionClub, StaffSession } from "./auth";

export type NavItem = { label: string; to: string; count?: { value: number; unit: string } };
export type NavGroup = { label: string; items: NavItem[] };

export const CLUB_HOME = "/dashboard";
export const PLATFORM_HOME = "/platform/clubs";
export const PLATFORM_TEAM = "/platform/team";
export const PRICING_SETTINGS = "/settings/pricing";

type Role = Pick<StaffSession, "role" | "demoAdmin" | "platformAdmin">;

export const getHomePath = (staff: Role | null): string => (staff?.platformAdmin ? PLATFORM_HOME : CLUB_HOME);

type HomeClub = Pick<SessionClub, "isInternal">;

/**
 * False for Venderly admins who belong to Venderly's own club: it has no members to manage.
 * Only they can open the Venderly workspace, so sending anyone else there would loop.
 */
export const canOpenClubDashboard = (staff: Role | null, homeClub: HomeClub | null): boolean =>
  !(staff?.platformAdmin && homeClub?.isInternal);

/** Where to send someone who may not open a page, or null when they may. The server checks every request too. */
export const getRoleRedirect = (
  staff: Role | null,
  homeClub: HomeClub | null,
  { adminOnly = false, platformOnly = false }: { adminOnly?: boolean; platformOnly?: boolean }
): string | null => {
  if (!platformOnly && !canOpenClubDashboard(staff, homeClub)) return PLATFORM_HOME;
  if (adminOnly && staff?.role !== "ADMIN") return CLUB_HOME;
  if (platformOnly && !staff?.platformAdmin) return CLUB_HOME;
  return null;
};

export const getRoleLabel = (staff: Role): string => {
  if (staff.platformAdmin) return "Venderly admin";
  return staff.role === "ADMIN" ? "Club admin" : "Staff";
};

/** The line under the club's name. Undefined when the club has no pricing yet, so no line is shown. */
export const getSeasonLabel = (club: Pick<SessionClub, "seasonYear"> | null): string | undefined =>
  club?.seasonYear ? `${club.seasonYear} season` : undefined;

const countOf = (value: number | undefined, unit: string) => (value === undefined ? undefined : { value, unit });

/** The club dashboard's menu. Only pages that exist today, and never anything from the Venderly workspace. */
export const getClubNavGroups = (staff: Role | null, householdCount?: number): NavGroup[] => {
  const isAdmin = staff?.role === "ADMIN";
  const isClubAdmin = isAdmin && !staff.demoAdmin;

  const groups: NavGroup[] = [
    {
      label: "Pool",
      items: [
        { label: "Today", to: CLUB_HOME },
        { label: "Members", to: "/members", count: countOf(householdCount, "households") }
      ]
    },
    {
      label: "Club",
      items: [
        ...(isAdmin ? [{ label: "Reports", to: "/reports" }] : []),
        ...(isClubAdmin ? [{ label: "Staff", to: "/admin/staff" }] : []),
        ...(isAdmin ? [{ label: "Activity", to: "/admin/activity" }] : []),
        ...(isClubAdmin
          ? [
              { label: "Form submissions", to: "/admin/webhooks" },
              { label: "Settings", to: PRICING_SETTINGS }
            ]
          : [])
      ]
    }
  ];

  return groups.filter((group) => group.items.length > 0);
};

/** The Venderly workspace's menu. Empty for everyone except Venderly staff. */
export const getPlatformNavGroups = (staff: Role | null, clubCount?: number): NavGroup[] =>
  staff?.platformAdmin
    ? [
        {
          label: "Manage",
          items: [
            { label: "Clubs", to: PLATFORM_HOME, count: countOf(clubCount, "clubs") },
            { label: "Team", to: PLATFORM_TEAM }
          ]
        }
      ]
    : [];
