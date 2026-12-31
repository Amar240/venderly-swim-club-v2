import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

interface ConfirmRemovalDialogProps {
  /** The person's name, so nobody removes the wrong one. */
  name: string;
  description: string;
  warning?: ReactNode;
  problem: string | null;
  isPending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** Asks before someone loses their access. */
export const ConfirmRemovalDialog = ({ name, description, warning, problem, isPending, onConfirm, onClose }: ConfirmRemovalDialogProps) => (
  <Dialog open onOpenChange={(open) => !open && !isPending && onClose()}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="break-words">Remove {name}?</DialogTitle>
        <DialogDescription className="break-words">{description}</DialogDescription>
      </DialogHeader>
      {warning ? (
        <Alert variant="destructive">
          <AlertDescription>{warning}</AlertDescription>
        </Alert>
      ) : null}
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      <DialogFooter className="gap-2 sm:gap-2 sm:space-x-0">
        <Button variant="outline" disabled={isPending} onClick={onClose}>
          Cancel
        </Button>
        <Button variant="destructive" className="h-auto min-h-11 whitespace-normal break-words" disabled={isPending} onClick={onConfirm}>
          {isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {isPending ? "Removing…" : `Remove ${name}`}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);
