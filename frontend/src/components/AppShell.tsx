import { Search } from "lucide-react";
import type { ReactNode } from "react";
import { useAuth } from "../hooks/useAuth";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useMemberships } from "../hooks/useMembers";
import { getInitials } from "../lib/initials";
import { getClubNavGroups, getSeasonLabel } from "../lib/workspaces";
import { ConnectionNotice } from "./ConnectionNotice";
import { DemoSessionBanner } from "./DemoSessionBanner";
import { SettingsMenu } from "./SettingsMenu";
import { WorkspaceFrame } from "./WorkspaceFrame";

/** The club dashboard: everything here belongs to one club, and carries its name. */
export const AppShell = ({ children }: { children: ReactNode }) => {
  const { club, staff } = useAuth();
  const clubName = club?.name ?? "Splash Manager";
  // Same query as the Members page with no filters, so the two share one request.
  const householdCount = useMemberships({ q: "", tier: "All" }).data?.memberships.length;
  useDocumentTitle(clubName);

  return (
    <WorkspaceFrame
      tile={getInitials(clubName)}
      title={clubName}
      subtitle={getSeasonLabel(club)}
      navGroups={getClubNavGroups(staff, householdCount)}
      UserMenu={SettingsMenu}
      search={<SearchPlaceholder />}
      notices={
        <>
          <ConnectionNotice />
          <DemoSessionBanner />
        </>
      }
    >
      {children}
    </WorkspaceFrame>
  );
};

/** A picture of the search field until the command palette is built, so it is hidden from keyboards and readers. */
const SearchPlaceholder = () => (
  <div
    className="mb-1 mt-3 flex h-10 shrink-0 items-center gap-2 rounded-lg border bg-card px-3 text-sm text-muted-foreground"
    aria-hidden="true"
  >
    <Search className="h-4 w-4 shrink-0" />
    <span className="flex-1">Search</span>
    <span className="rounded-sm border px-1 text-xs">⌘K</span>
  </div>
);
