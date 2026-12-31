import { format } from "date-fns";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { useGrantGuestPasses, useVoidGuestPass } from "../hooks/useGuestPasses";
import type { GuestPass } from "../lib/api";
import { describeGuestPassError } from "../lib/apiErrors";
import { countAvailablePasses, countGuests, describeGuestCounts } from "../lib/guestPasses";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Field } from "./ui/field";

const MAX_PER_GRANT = 20;
const MAX_NOTE_LENGTH = 300;
const KIND_LABELS = { adult: "Adult", child: "Child" } as const;

const describeUse = ({ usedAt }: GuestPass): string =>
  usedAt ? `Used ${format(new Date(usedAt), "MMM d, yyyy")}` : "Used, date not known";

const ErrorMessage = ({ children }: { children: string }) => (
  <p role="alert" className="text-sm text-destructive">
    {children}
  </p>
);

interface HouseholdGuestPassesProps {
  membershipId: string;
  householdName: string;
  passes: GuestPass[];
  canEdit: boolean;
}

/** The guest passes of a household that has adult and child passes. Admins add and void them here. */
export const HouseholdGuestPasses = ({ membershipId, householdName, passes, canEdit }: HouseholdGuestPassesProps) => {
  const [isAdding, setIsAdding] = useState(false);
  const [toVoid, setToVoid] = useState<GuestPass | null>(null);
  const available = countAvailablePasses(passes);
  // Those that can still be used come first, then the latest used.
  const listed = [
    ...passes.filter(({ status }) => status === "available").sort((first, second) => first.ticketType.localeCompare(second.ticketType)),
    ...passes.filter(({ status }) => status === "used").sort((first, second) => (second.usedAt ?? "").localeCompare(first.usedAt ?? ""))
  ];

  return (
    <section aria-label="Guest passes" className="rounded-card border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Guest passes</h3>
          <p className="text-sm text-muted-foreground">
            {countGuests(available) > 0 ? `${describeGuestCounts(available)} available` : "None available"}
          </p>
        </div>
        {canEdit ? (
          <Button variant="outline" onClick={() => setIsAdding(true)}>
            Add passes
          </Button>
        ) : null}
      </div>

      {listed.length > 0 ? (
        <ul className="mt-3 max-h-72 divide-y divide-hairline overflow-y-auto border-t border-hairline">
          {listed.map((pass) => (
            <li key={pass.id} className="flex min-h-14 items-center justify-between gap-3 py-1.5">
              <span className="text-sm font-medium">{KIND_LABELS[pass.ticketType]}</span>
              {pass.status === "used" ? (
                <span className="text-sm text-muted-foreground">{describeUse(pass)}</span>
              ) : (
                <span className="flex items-center gap-3">
                  <Badge variant="success">Available</Badge>
                  {canEdit ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Void this ${pass.ticketType} pass`}
                      onClick={() => setToVoid(pass)}
                    >
                      Void
                    </Button>
                  ) : null}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {isAdding ? (
        <AddPassesDialog membershipId={membershipId} householdName={householdName} onClose={() => setIsAdding(false)} />
      ) : null}
      {toVoid ? <VoidPassDialog pass={toVoid} onClose={() => setToVoid(null)} /> : null}
    </section>
  );
};

const readCount = (text: string): number | null => (/^\d{1,3}$/.test(text.trim()) ? Number(text) : text.trim() === "" ? 0 : null);

const AddPassesDialog = ({
  membershipId,
  householdName,
  onClose
}: {
  membershipId: string;
  householdName: string;
  onClose: () => void;
}) => {
  const [adults, setAdults] = useState("");
  const [children, setChildren] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const grant = useGrantGuestPasses(membershipId);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const counts = { adults: readCount(adults), children: readCount(children) };
    if (counts.adults === null || counts.children === null) {
      setProblem("Enter whole numbers for adults and children.");
      return;
    }
    const total = counts.adults + counts.children;
    if (total < 1 || total > MAX_PER_GRANT) {
      setProblem(`Add between 1 and ${MAX_PER_GRANT} passes at once.`);
      return;
    }
    if (!note.trim()) {
      setProblem("Enter a note that says why, such as a gift or paid in cash.");
      return;
    }
    setProblem(null);
    grant.mutate(
      { adults: counts.adults, children: counts.children, note: note.trim() },
      {
        onSuccess: () => {
          toast.success(total === 1 ? "1 guest pass added." : `${total} guest passes added.`);
          onClose();
        }
      }
    );
  };
  const message = problem ?? (grant.isError ? describeGuestPassError(grant.error) : null);

  return (
    <Dialog open onOpenChange={(open) => !open && !grant.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add guest passes</DialogTitle>
          <DialogDescription>For the {householdName}. Each pass lets one guest in once.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate>
          <div className="grid grid-cols-2 gap-4">
            <Field id="guest-pass-adults" label="Adults" inputMode="numeric" placeholder="0" value={adults} onChange={(event) => setAdults(event.target.value)} />
            <Field id="guest-pass-children" label="Children" inputMode="numeric" placeholder="0" value={children} onChange={(event) => setChildren(event.target.value)} />
          </div>
          <Field
            id="guest-pass-note"
            label="Note"
            hint="Say why, such as a gift or paid in cash at the office."
            maxLength={MAX_NOTE_LENGTH}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          {message ? <ErrorMessage>{message}</ErrorMessage> : null}
          <DialogFooter className="mt-4 gap-2 sm:gap-2 sm:space-x-0">
            <Button variant="outline" type="button" disabled={grant.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={grant.isPending}>
              {grant.isPending ? "Adding…" : "Add passes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const VoidPassDialog = ({ pass, onClose }: { pass: GuestPass; onClose: () => void }) => {
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const voidPass = useVoidGuestPass();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!note.trim()) {
      setProblem("Enter a note that says why.");
      return;
    }
    setProblem(null);
    voidPass.mutate(
      { id: pass.id, note: note.trim() },
      {
        onSuccess: () => {
          toast.success("Guest pass voided.");
          onClose();
        }
      }
    );
  };
  const message = problem ?? (voidPass.isError ? describeGuestPassError(voidPass.error) : null);

  return (
    <Dialog open onOpenChange={(open) => !open && !voidPass.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Void this {pass.ticketType} pass?</DialogTitle>
          <DialogDescription>It can no longer be used at the gate. This cannot be undone.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate>
          <Field
            id="void-pass-note"
            label="Note"
            hint="Say why, such as added by mistake."
            maxLength={MAX_NOTE_LENGTH}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          {message ? <ErrorMessage>{message}</ErrorMessage> : null}
          <DialogFooter className="mt-4 gap-2 sm:gap-2 sm:space-x-0">
            <Button variant="outline" type="button" disabled={voidPass.isPending} onClick={onClose}>
              Keep the pass
            </Button>
            <Button variant="destructive" type="submit" disabled={voidPass.isPending}>
              {voidPass.isPending ? "Voiding…" : "Void pass"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
