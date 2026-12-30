import { Menu, Search, Settings, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useMemberships } from "../hooks/useMembers";
import type { StaffSession } from "../lib/auth";
import { getInitials } from "../lib/initials";
import { cn } from "../lib/utils";
import { ConnectionNotice } from "./ConnectionNotice";
import { DemoSessionBanner } from "./DemoSessionBanner";
import { SettingsMenu } from "./SettingsMenu";
import { Button } from "./ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "./ui/sheet";

const SIDEBAR_QUERY = "(min-width: 900px)"; // Same width as the `shell` screen in tailwind.config.ts.

type NavItem = { label: string; to: string; count?: number };
type NavGroup = { label: string; items: NavItem[] };

/** Only pages that exist today. The server still checks every role; this just hides dead ends. */
const getNavGroups = (staff: StaffSession | null, householdCount?: number): NavGroup[] => {
  const isAdmin = staff?.role === "ADMIN";
  const isClubAdmin = isAdmin && !staff.demoAdmin;

  const groups: NavGroup[] = [
    {
      label: "Pool",
      items: [
        { label: "Today", to: "/dashboard" },
        { label: "Members", to: "/members", count: householdCount }
      ]
    },
    {
      label: "Club",
      items: [
        ...(isAdmin ? [{ label: "Reports", to: "/reports" }] : []),
        ...(isClubAdmin ? [{ label: "Staff", to: "/admin/staff" }] : []),
        ...(isAdmin ? [{ label: "Activity", to: "/admin/activity" }] : []),
        ...(isClubAdmin ? [{ label: "Form submissions", to: "/admin/webhooks" }] : [])
      ]
    },
    {
      label: "Venderly",
      items: staff?.platformAdmin ? [{ label: "Clubs", to: "/platform/clubs" }] : []
    }
  ];

  return groups.filter((group) => group.items.length > 0);
};

const getRoleLabel = (staff: StaffSession): string => {
  if (staff.platformAdmin) return "Platform admin";
  return staff.role === "ADMIN" ? "Club admin" : "Staff";
};

export const AppShell = ({ children }: { children: ReactNode }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const { club } = useAuth();
  const clubName = club?.name ?? "Splash Manager";

  useEffect(() => {
    const wideScreen = window.matchMedia(SIDEBAR_QUERY);
    const closeMenu = () => setMenuOpen(false);
    wideScreen.addEventListener("change", closeMenu);
    return () => wideScreen.removeEventListener("change", closeMenu);
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground shell:flex">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r shell:block">
        <Sidebar clubName={clubName} />
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b bg-card px-4 shell:hidden">
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" className="-ml-3 px-3">
                <Menu aria-hidden="true" />
                Menu
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              aria-describedby={undefined}
              className="w-72 p-0 data-[state=closed]:duration-150 data-[state=open]:duration-200"
            >
              <SheetTitle className="sr-only">Main menu</SheetTitle>
              <Sidebar
                clubName={clubName}
                onNavigate={() => setMenuOpen(false)}
                closeButton={
                  <SheetClose asChild>
                    <Button variant="ghost" size="icon" aria-label="Close menu" title="Close menu">
                      <X aria-hidden="true" />
                    </Button>
                  </SheetClose>
                }
              />
            </SheetContent>
          </Sheet>
          <span className="min-w-0 truncate text-sm font-semibold">{clubName}</span>
        </header>
        <ConnectionNotice />
        <DemoSessionBanner />
        {children}
      </div>
    </div>
  );
};

const Sidebar = ({
  clubName,
  onNavigate,
  closeButton
}: {
  clubName: string;
  onNavigate?: () => void;
  closeButton?: ReactNode;
}) => {
  const { staff } = useAuth();
  // Same query as the Members page with no filters, so the two share one request.
  const householdCount = useMemberships({ q: "", tier: "All" }).data?.memberships.length;

  return (
    <div className="flex h-full flex-col px-3 py-4">
      <div className="flex min-h-12 items-center gap-2.5 p-2">
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary font-display text-support font-semibold text-primary-foreground"
          aria-hidden="true"
        >
          {getInitials(clubName)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold" title={clubName}>
            {clubName}
          </p>
          <p className="text-xs tabular-nums text-muted-foreground">{new Date().getFullYear()} season</p>
        </div>
        {closeButton}
      </div>

      {/* A picture of the search field until the command palette is built, so it is hidden from keyboards and readers. */}
      <div
        className="mb-1 mt-3 flex h-10 shrink-0 items-center gap-2 rounded-lg border bg-card px-3 text-sm text-muted-foreground"
        aria-hidden="true"
      >
        <Search className="h-4 w-4 shrink-0" />
        <span className="flex-1">Search</span>
        <span className="rounded-sm border px-1 text-xs">⌘K</span>
      </div>

      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto pb-4">
        {getNavGroups(staff, householdCount).map((group) => (
          <section key={group.label} aria-label={group.label}>
            <p className="px-3 pb-1.5 pt-4 text-xs text-muted-foreground" aria-hidden="true">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.to}>
                  <SidebarLink item={item} onNavigate={onNavigate} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>

      {staff ? (
        <div className="border-t pt-2">
          <SettingsMenu>
            <button
              type="button"
              aria-label={`${staff.name}, ${getRoleLabel(staff)}. Open settings`}
              className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left transition-colors hover:bg-hairline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-border text-support font-semibold text-ink-2"
                aria-hidden="true"
              >
                {getInitials(staff.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{staff.name}</span>
                <span className="block text-xs text-muted-foreground">{getRoleLabel(staff)}</span>
              </span>
              <Settings className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          </SettingsMenu>
        </div>
      ) : null}
    </div>
  );
};

const SidebarLink = ({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) => (
  <NavLink
    to={item.to}
    onClick={onNavigate}
    className={({ isActive }) =>
      cn(
        "flex min-h-11 items-center justify-between rounded-lg px-3 text-sm transition-colors shell:min-h-10",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        isActive
          ? "bg-accent-soft font-semibold text-accent-hover"
          : "text-ink-2 hover:bg-hairline hover:text-foreground"
      )
    }
  >
    {item.label}
    {item.count === undefined ? null : (
      <span className="text-xs font-normal tabular-nums text-muted-foreground">
        {item.count}
        <span className="sr-only"> households</span>
      </span>
    )}
  </NavLink>
);
