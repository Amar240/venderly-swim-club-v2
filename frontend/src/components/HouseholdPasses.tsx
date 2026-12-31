import { Printer, X } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useAuth } from "../hooks/useAuth";
import { useHouseholdPasses, useReplacePass } from "../hooks/usePasses";
import type { PersonPass } from "../lib/api";
import { describePassError } from "../lib/apiErrors";
import { describeKind } from "../lib/household";
import { getSeasonLabel } from "../lib/workspaces";
import { QrCode } from "./QrCode";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./ui/sheet";
import { Skeleton } from "./ui/skeleton";

interface HouseholdPassesProps {
  membershipId: string;
  householdName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Every pass of a household, to show, print or replace. For club admins. */
export const HouseholdPasses = ({ membershipId, householdName, open, onOpenChange }: HouseholdPassesProps) => (
  <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
      <SheetClose asChild>
        <Button variant="outline" size="icon" aria-label="Close passes" title="Close" className="absolute right-4 top-4">
          <X />
        </Button>
      </SheetClose>
      <SheetHeader className="pr-14 text-left">
        <SheetTitle className="font-display">Passes for the {householdName}</SheetTitle>
        <SheetDescription>Staff scan a person's code at the gate to check them in.</SheetDescription>
      </SheetHeader>
      <PassList membershipId={membershipId} />
    </SheetContent>
  </Sheet>
);

const PassList = ({ membershipId }: { membershipId: string }) => {
  const [toReplace, setToReplace] = useState<PersonPass | null>(null);
  const passes = useHouseholdPasses(membershipId);

  if (passes.isPending) {
    return (
      <div className="mt-6 grid gap-5 sm:grid-cols-2" role="status" aria-label="Loading passes">
        <Skeleton className="h-80 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }
  if (!passes.data) {
    return (
      <div role="alert" className="mt-6 space-y-4">
        <p className="text-sm">{describePassError(passes.error)}</p>
        <Button variant="outline" onClick={() => void passes.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (passes.data.length === 0) {
    return <p className="mt-6 text-sm text-muted-foreground">Nobody is on this membership. Add a member to give them a pass.</p>;
  }

  return (
    <>
      <Button className="mt-6" onClick={() => window.print()}>
        <Printer />
        Print passes
      </Button>
      <ul className="mt-5 grid gap-5 sm:grid-cols-2">
        {passes.data.map((pass) => (
          <li key={pass.id} className="flex flex-col items-center gap-3 rounded-card border bg-card p-5 text-center">
            <div className="w-full min-w-0">
              <p className="break-words font-display text-base font-semibold">{pass.name}</p>
              <p className="text-sm text-muted-foreground">{describeKind(pass.kind)}</p>
            </div>
            <QrCode text={pass.code} label={`QR code of ${pass.name}'s pass`} className="w-full max-w-64" />
            <Button variant="outline" aria-label={`Replace ${pass.name}'s pass`} onClick={() => setToReplace(pass)}>
              Replace
            </Button>
          </li>
        ))}
      </ul>
      <PrintedPasses passes={passes.data} />
      {toReplace ? (
        <ReplacePassDialog membershipId={membershipId} pass={toReplace} onClose={() => setToReplace(null)} />
      ) : null}
    </>
  );
};

/** Beside the app in the page, because index.css prints this and hides everything else while it is there. */
const PrintedPasses = ({ passes }: { passes: PersonPass[] }) => {
  const { club } = useAuth();
  const season = getSeasonLabel(club);

  return createPortal(
    <div className="pass-print hidden grid-cols-2 gap-5 print:grid">
      {passes.map((pass) => (
        <div key={pass.id} className="break-inside-avoid rounded-card border border-border-strong p-5 text-center">
          <p className="font-display text-base font-semibold">{club?.name}</p>
          {season ? <p className="text-sm">{season}</p> : null}
          <p className="mt-3 break-words font-display text-lg font-semibold">{pass.name}</p>
          <QrCode text={pass.code} label={`QR code of ${pass.name}'s pass`} className="mx-auto w-full max-w-64" />
          {/* Staff can type this when a camera is not working. */}
          <p className="break-all font-mono text-xs">{pass.code}</p>
        </div>
      ))}
    </div>,
    document.body
  );
};

const ReplacePassDialog = ({
  membershipId,
  pass,
  onClose
}: {
  membershipId: string;
  pass: PersonPass;
  onClose: () => void;
}) => {
  const replace = useReplacePass(membershipId);

  return (
    <Dialog open onOpenChange={(open) => !open && !replace.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Replace {pass.name}'s pass?</DialogTitle>
          <DialogDescription>
            The old pass stops working at once, on paper too. Give {pass.name} the new one.
          </DialogDescription>
        </DialogHeader>
        {replace.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {describePassError(replace.error)}
          </p>
        ) : null}
        <DialogFooter className="gap-2 sm:gap-2 sm:space-x-0">
          <Button variant="outline" disabled={replace.isPending} onClick={onClose}>
            Keep the old pass
          </Button>
          <Button
            variant="destructive"
            disabled={replace.isPending}
            onClick={() =>
              replace.mutate(pass.id, {
                onSuccess: () => {
                  toast.success(`${pass.name} has a new pass.`);
                  onClose();
                }
              })
            }
          >
            {replace.isPending ? "Replacing…" : "Replace pass"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
