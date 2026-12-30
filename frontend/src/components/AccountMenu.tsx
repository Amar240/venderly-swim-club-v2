import { LogOut } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useLogout } from "../hooks/useAuth";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "./ui/dropdown-menu";

interface AccountMenuProps {
  /** The one button that opens the menu. */
  trigger: ReactNode;
  /** The workspace's own menu items, shown above Sign out. May be empty. */
  children: ReactNode;
  signOutTitle: string;
  signOutHint: string;
}

/** The menu behind the user block in both workspaces. Sign out is always last. */
export const AccountMenu = ({ trigger, children, signOutTitle, signOutHint }: AccountMenuProps) => {
  const logout = useLogout();
  const [signOutDialogOpen, setSignOutDialogOpen] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-56">
          {children ? (
            <>
              {children}
              <DropdownMenuSeparator />
            </>
          ) : null}
          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault();
              setSignOutDialogOpen(true);
            }}
            className="min-h-11 text-brand-danger focus:text-brand-danger"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={signOutDialogOpen} onOpenChange={setSignOutDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{signOutTitle}</DialogTitle>
            <DialogDescription>{signOutHint}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setSignOutDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={logout} className="bg-brand-danger text-white hover:bg-brand-danger/90">
              <LogOut className="h-4 w-4" />
              Sign out
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
