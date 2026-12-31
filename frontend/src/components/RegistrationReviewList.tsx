import type { UseQueryResult } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";
import { useSettleRegistration } from "../hooks/useRegistrationReview";
import type { RegistrationToReview } from "../lib/api";
import { describeSettleError } from "../lib/apiErrors";
import { formatDay } from "../lib/formatDay";
import { formatDollars, formatPaidDollars } from "../lib/pricingForm";
import { ASK_VENDERLY_ABOUT_PAYMENT, describePeople, describeReviewReason } from "../lib/registrationReview";
import { LoadError } from "./LoadError";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Field } from "./ui/field";
import { Skeleton } from "./ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

const COLUMNS = ["Household", "People", "Form total", "What to check", "Submitted"];
const SKELETON_ROWS = 3;

interface RegistrationReviewListProps {
  query: UseQueryResult<RegistrationToReview[]>;
  onOpenMember: (personId: string) => void;
}

/** Registrations that did not add up, oldest first, each with a way to settle it. */
export const RegistrationReviewList = ({ query, onOpenMember }: RegistrationReviewListProps) => {
  const [settling, setSettling] = useState<RegistrationToReview | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const openedFrom = useRef<HTMLButtonElement | null>(null);
  const registrations = query.data;

  const renderList = () => {
    if (!registrations) {
      return query.isError ? (
        <LoadError
          title="We couldn't load the registrations to review"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <ReviewTable isLoading>
          <SkeletonRows />
        </ReviewTable>
      );
    }
    if (registrations.length === 0) {
      return (
        <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
          <p className="font-display text-base font-semibold">Nothing needs review.</p>
          <p className="max-w-md text-sm text-muted-foreground">
            Registrations that do not add up will appear here, for you to check and settle.
          </p>
        </div>
      );
    }
    return (
      <ReviewTable>
        {registrations.map((registration) => (
          <ReviewRow
            key={registration.membershipId}
            registration={registration}
            onOpenMember={onOpenMember}
            onSettle={(button) => {
              openedFrom.current = button;
              setSettling(registration);
            }}
          />
        ))}
      </ReviewTable>
    );
  };

  return (
    <>
      <Card
        ref={cardRef}
        role="region"
        aria-label="Registrations that need review"
        tabIndex={-1}
        className="overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {renderList()}
      </Card>
      {settling ? (
        <SettleDialog
          registration={settling}
          onClose={() => setSettling(null)}
          // A settled row leaves the list with its button, so the focus goes to the list instead.
          returnFocus={(isSettled) => (isSettled || !openedFrom.current?.isConnected ? cardRef : openedFrom).current?.focus()}
        />
      ) : null}
    </>
  );
};

const ReviewTable = ({ children, isLoading = false }: { children: ReactNode; isLoading?: boolean }) => (
  <>
    {isLoading ? (
      <p role="status" className="sr-only">
        Loading registrations to review
      </p>
    ) : null}
    <Table aria-label="Registrations that need review" aria-busy={isLoading} className="min-w-[860px]">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {COLUMNS.map((column) => (
            <TableHead key={column}>{column}</TableHead>
          ))}
          <TableHead>
            <span className="sr-only">Action</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>{children}</TableBody>
    </Table>
  </>
);

const SkeletonRows = () =>
  Array.from({ length: SKELETON_ROWS }, (_, row) => (
    <TableRow key={row} className="hover:bg-transparent">
      {[...COLUMNS, "Action"].map((column) => (
        <TableCell key={column}>
          <Skeleton className="h-4 w-24" />
        </TableCell>
      ))}
    </TableRow>
  ));

interface ReviewRowProps {
  registration: RegistrationToReview;
  onOpenMember: (personId: string) => void;
  onSettle: (button: HTMLButtonElement) => void;
}

const ReviewRow = ({ registration, onOpenMember, onSettle }: ReviewRowProps) => {
  const { payerPersonId, payerName, membershipType, expectedCents, formTotalCents, reasons, submittedAt } = registration;

  return (
    <TableRow>
      <TableCell>
        {payerPersonId ? (
          <button
            type="button"
            onClick={() => onOpenMember(payerPersonId)}
            className="rounded-sm text-left font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {payerName}
          </button>
        ) : (
          <span className="font-medium">{payerName}</span>
        )}
        <p className="text-support text-muted-foreground">{membershipType}</p>
      </TableCell>
      <TableCell>{describePeople(registration) ?? "Not saved"}</TableCell>
      <TableCell className="whitespace-nowrap tabular-nums">
        {formTotalCents === null ? "Not saved" : formatDollars(formTotalCents)}
        {expectedCents === null ? null : (
          <p className="text-support text-muted-foreground">Your prices: {formatDollars(expectedCents)}</p>
        )}
      </TableCell>
      <TableCell>
        <ul className="space-y-1">
          {reasons.map((reason) => (
            <li key={reason}>{describeReviewReason(reason, registration)}</li>
          ))}
        </ul>
        {registration.needsPaymentHelp ? (
          <p className="mt-1 text-support text-muted-foreground">{ASK_VENDERLY_ABOUT_PAYMENT}</p>
        ) : null}
      </TableCell>
      <TableCell className="whitespace-nowrap text-muted-foreground">
        {submittedAt ? <time dateTime={submittedAt}>{formatDay(submittedAt)}</time> : "Not saved"}
      </TableCell>
      <TableCell className="text-right">
        <Button
          variant="outline"
          size="sm"
          aria-label={`Mark the registration of ${payerName} as settled`}
          onClick={(event) => onSettle(event.currentTarget)}
        >
          Mark as settled
        </Button>
      </TableCell>
    </TableRow>
  );
};

interface SettleDialogProps {
  registration: RegistrationToReview;
  onClose: () => void;
  returnFocus: (isSettled: boolean) => void;
}

const SettleDialog = ({ registration, onClose, returnFocus }: SettleDialogProps) => {
  const [note, setNote] = useState("");
  const [acceptPayment, setAcceptPayment] = useState(false);
  const [isNoteMissing, setIsNoteMissing] = useState(false);
  const noteRef = useRef<HTMLInputElement>(null);
  // A ref, because the dialog closes before it can render again as settled.
  const isSettled = useRef(false);
  const settle = useSettleRegistration();
  const acceptableCents = registration.canAcceptPayment ? registration.paidCents : null;

  const handleSettle = () => {
    if (!note.trim()) {
      setIsNoteMissing(true);
      noteRef.current?.focus();
      return;
    }
    settle.mutate(
      { membershipId: registration.membershipId, note: note.trim(), acceptPayment },
      {
        onSuccess: () => {
          isSettled.current = true;
          toast.success(acceptPayment ? "Payment accepted. This household is now active." : "Registration settled.");
          onClose();
        }
      }
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !settle.isPending && onClose()}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus(isSettled.current);
        }}
      >
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Settle the registration of {registration.payerName}</DialogTitle>
          <DialogDescription>
            It leaves this list. The household's people and the numbers from the form stay as they are.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            handleSettle();
          }}
        >
          <Field
            id="settle-note"
            inputRef={noteRef}
            label="Note"
            hint="Say what you checked or agreed with the family. It is kept in the activity log with your name."
            required
            maxLength={500}
            autoComplete="off"
            value={note}
            error={isNoteMissing ? "Write a note that says how you settled this." : null}
            onChange={(event) => {
              setNote(event.target.value);
              setIsNoteMissing(false);
            }}
          />
          {acceptableCents === null ? null : (
            <div>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={acceptPayment}
                  disabled={settle.isPending}
                  aria-describedby="accept-payment-hint"
                  onChange={(event) => {
                    setAcceptPayment(event.target.checked);
                    settle.reset();
                  }}
                  className="size-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                />
                Accept the {formatPaidDollars(acceptableCents)} payment and make this household active
              </label>
              <p id="accept-payment-hint" className="text-support text-muted-foreground">
                If you settle without this, the household stays inactive and you cannot accept the payment here later.
              </p>
            </div>
          )}
          {settle.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{describeSettleError(settle.error)}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button type="button" variant="outline" disabled={settle.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={settle.isPending}>
              {settle.isPending ? "Saving…" : "Mark as settled"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
