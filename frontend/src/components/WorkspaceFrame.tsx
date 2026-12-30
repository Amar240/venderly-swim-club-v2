import { Menu, Settings, X } from "lucide-react";
import { type ComponentType, type ReactNode, useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { getInitials } from "../lib/initials";
import { cn } from "../lib/utils";
import { getRoleLabel, type NavGroup, type NavItem } from "../lib/workspaces";
import { Button } from "./ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "./ui/sheet";

const SIDEBAR_QUERY = "(min-width: 900px)"; // Same width as the `shell` screen in tailwind.config.ts.

interface SidebarContent {
  /** One or two letters in the square beside the title. */
  tile: string;
  title: string;
  subtitle?: string;
  navGroups: NavGroup[];
  /** Wraps the user block, which is the button that opens it. */
  UserMenu: ComponentType<{ children: ReactNode }>;
  /** Shown between the header and the menu. */
  search?: ReactNode;
}

interface WorkspaceFrameProps extends SidebarContent {
  /** Banners above the page, such as a lost connection. */
  notices?: ReactNode;
  children: ReactNode;
}

/** The frame both workspaces share: a sidebar from 900px up, and a menu button with a sheet below that. */
export const WorkspaceFrame = ({ notices, children, ...sidebar }: WorkspaceFrameProps) => {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const wideScreen = window.matchMedia(SIDEBAR_QUERY);
    const closeMenu = () => setMenuOpen(false);
    wideScreen.addEventListener("change", closeMenu);
    return () => wideScreen.removeEventListener("change", closeMenu);
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground shell:flex">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r shell:block">
        <Sidebar {...sidebar} />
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
                {...sidebar}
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
          <span className="min-w-0 truncate text-sm font-semibold">{sidebar.title}</span>
        </header>
        {notices}
        {children}
      </div>
    </div>
  );
};

const Sidebar = ({
  tile,
  title,
  subtitle,
  navGroups,
  UserMenu,
  search,
  onNavigate,
  closeButton
}: SidebarContent & { onNavigate?: () => void; closeButton?: ReactNode }) => {
  const { staff } = useAuth();

  return (
    <div className="flex h-full flex-col px-3 py-4">
      <div className="flex min-h-12 items-center gap-2.5 p-2">
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary font-display text-support font-semibold text-primary-foreground"
          aria-hidden="true"
        >
          {tile}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold" title={title}>
            {title}
          </p>
          {subtitle ? <p className="text-xs tabular-nums text-muted-foreground">{subtitle}</p> : null}
        </div>
        {closeButton}
      </div>

      {search}

      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto pb-4">
        {navGroups.map((group) => (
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
          <UserMenu>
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
          </UserMenu>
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
    {item.count ? (
      <span className="text-xs font-normal tabular-nums text-muted-foreground">
        {item.count.value}
        <span className="sr-only"> {item.count.unit}</span>
      </span>
    ) : null}
  </NavLink>
);
