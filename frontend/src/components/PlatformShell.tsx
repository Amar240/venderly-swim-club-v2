import { ArrowRightLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { usePlatformClubs } from "../hooks/usePlatformClubs";
import { canOpenClubDashboard, CLUB_HOME, getPlatformNavGroups } from "../lib/workspaces";
import { AccountMenu } from "./AccountMenu";
import { DropdownMenuItem } from "./ui/dropdown-menu";
import { WorkspaceFrame } from "./WorkspaceFrame";

/** The Venderly workspace. It sits above every club, so its frame never carries a club's name. */
export const PlatformShell = ({ children }: { children: ReactNode }) => {
  const { staff } = useAuth();
  // Same query as the Clubs page, so the two share one request.
  const clubCount = usePlatformClubs().data?.length;
  useDocumentTitle("Venderly admin");

  return (
    <WorkspaceFrame
      tile="V"
      title="Venderly"
      subtitle="Splash Manager admin"
      navGroups={getPlatformNavGroups(staff, clubCount)}
      UserMenu={PlatformUserMenu}
    >
      {children}
    </WorkspaceFrame>
  );
};

const PlatformUserMenu = ({ children }: { children: ReactNode }) => {
  const { club, staff } = useAuth();

  return (
    <AccountMenu
      trigger={children}
      signOutTitle="Sign out of Venderly admin?"
      signOutHint="You will need an email code and your password to sign back in."
    >
      {canOpenClubDashboard(staff, club) ? (
        <DropdownMenuItem asChild className="min-h-11">
          <Link to={CLUB_HOME}>
            <ArrowRightLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">Go to {club?.name ?? "club"} dashboard</span>
          </Link>
        </DropdownMenuItem>
      ) : null}
    </AccountMenu>
  );
};
