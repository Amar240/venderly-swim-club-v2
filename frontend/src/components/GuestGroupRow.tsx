import { formatDistanceToNow } from "date-fns";
import { LogOut, Ticket } from "lucide-react";
import type { ActiveGuestGroup } from "../lib/api";
import { Button } from "./ui/button";

/** Guests who came in on their own, after their household. They have no member to open. */
export const GuestGroupRow = ({
  group,
  isSigningOut,
  onSignOut
}: {
  group: ActiveGuestGroup;
  isSigningOut: boolean;
  onSignOut: () => void;
}) => (
  <div className="flex min-h-14 flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-background text-primary">
      <Ticket className="size-5" aria-hidden />
    </span>
    <span className="min-w-0 flex-1 basis-32">
      <span className="block break-words font-semibold">{group.name}</span>
      <span className="block text-sm text-muted-foreground">
        {group.numGuests === 1 ? "1 guest" : `${group.numGuests} guests`} ·{" "}
        {formatDistanceToNow(new Date(group.checkedInAt), { addSuffix: true })}
      </span>
    </span>
    <Button size="sm" variant="outline" disabled={isSigningOut} aria-label={`Sign out ${group.name}`} onClick={onSignOut} className="ml-auto shrink-0">
      <LogOut />
      Sign Out
    </Button>
  </div>
);
