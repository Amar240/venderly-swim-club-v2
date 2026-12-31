import { Loader2 } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { useFetchTestPayments, useRemoveGhlToken, useSetGhlToken, useTestGhlToken } from "../hooks/usePlatformClubs";
import type { GhlCheckResult, PlatformClub } from "../lib/api";
import { describePlatformError } from "../lib/apiErrors";
import { formatDay, formatDayTime } from "../lib/formatDay";
import { describeGhlCheck, findContactIdProblem, findTokenProblem } from "../lib/ghlToken";
import { JsonDetails } from "./JsonDetails";
import { Alert, AlertDescription } from "./ui/alert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Field } from "./ui/field";

type TokenDialog = "set" | "remove" | "fetch";

/** The club's GoHighLevel API token: set, replace, test and remove it. The token itself is never shown. */
export const GhlToken = ({ club }: { club: PlatformClub }) => {
  const { isSet, tokenLast4, setAt, lastCheckedAt, lastCheckResult } = club.ghlToken;
  const [openDialog, setOpenDialog] = useState<TokenDialog | null>(null);
  const setButtonRef = useRef<HTMLButtonElement>(null);
  const removeButtonRef = useRef<HTMLButtonElement>(null);
  const fetchButtonRef = useRef<HTMLButtonElement>(null);
  const test = useTestGhlToken(club.id);

  const closeDialog = () => setOpenDialog(null);
  const open = (dialog: TokenDialog) => {
    test.reset(); // An old test error says nothing about the token that comes next.
    setOpenDialog(dialog);
  };

  return (
    <div className="mt-4 border-t border-hairline pt-2">
      <dl className="text-sm">
        <div className="flex justify-between gap-3 py-2">
          <dt className="text-muted-foreground">API token</dt>
          <dd className="text-right">{isSet && setAt ? `Set ${formatDay(setAt)} · ends in ${tokenLast4}` : "Not set"}</dd>
        </div>
      </dl>

      <div className="mt-2 space-y-3">
        <div role="status">
          {lastCheckResult && lastCheckedAt ? (
            <div className="space-y-2 rounded-lg border border-border-strong p-4 text-sm">
              <CheckLine label="Can read payments" result={lastCheckResult.payments} scope="payments/transactions.readonly" />
              <CheckLine label="Can read form submissions" result={lastCheckResult.forms} scope="forms.readonly" />
              <p className="text-xs text-muted-foreground">Tested {formatDayTime(lastCheckedAt)}</p>
            </div>
          ) : null}
        </div>

        {test.isError ? <TokenError error={test.error} /> : null}

        {isSet ? (
          <>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={test.isPending || !club.ghlLocationId}
              onClick={() => test.mutate()}
            >
              {test.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {test.isPending ? "Testing connection…" : "Test connection"}
            </Button>
            <Button
              ref={fetchButtonRef}
              type="button"
              variant="outline"
              className="w-full"
              disabled={test.isPending || !club.ghlLocationId}
              onClick={() => open("fetch")}
            >
              Fetch test payments
            </Button>
            {club.ghlLocationId ? null : (
              <p className="text-support text-muted-foreground">Set the location ID above to use these.</p>
            )}
          </>
        ) : null}

        <Button
          ref={setButtonRef}
          type="button"
          variant="outline"
          className="w-full"
          disabled={test.isPending}
          onClick={() => open("set")}
        >
          {isSet ? "Replace token" : "Set token"}
        </Button>
        {isSet ? (
          <Button
            ref={removeButtonRef}
            type="button"
            variant="outline"
            className="w-full"
            disabled={test.isPending}
            onClick={() => open("remove")}
          >
            Remove token
          </Button>
        ) : null}
      </div>

      {openDialog === "set" ? (
        <SetTokenDialog club={club} onClose={closeDialog} returnFocus={() => setButtonRef.current?.focus()} />
      ) : null}
      {openDialog === "fetch" ? (
        <FetchPaymentsDialog club={club} onClose={closeDialog} returnFocus={() => fetchButtonRef.current?.focus()} />
      ) : null}
      {openDialog === "remove" ? (
        <RemoveTokenDialog
          club={club}
          onClose={closeDialog}
          // The remove button is gone once the token is.
          returnFocus={() => (removeButtonRef.current ?? setButtonRef.current)?.focus()}
        />
      ) : null}
    </div>
  );
};

const CheckLine = ({ label, result, scope }: { label: string; result: GhlCheckResult; scope: string }) => {
  const { label: answer, fix } = describeGhlCheck(result, scope);
  const variant = result === "ok" ? "success" : result === "unavailable" ? "warning" : "danger";
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span>{label}</span>
        <Badge variant={variant}>{answer}</Badge>
      </div>
      {fix ? <p className="mt-1 break-words text-support text-muted-foreground">{fix}</p> : null}
    </div>
  );
};

type TokenDialogProps = { club: PlatformClub; onClose: () => void; returnFocus: () => void };

const SetTokenDialog = ({ club, onClose, returnFocus }: TokenDialogProps) => {
  const [token, setToken] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const save = useSetGhlToken(club.id);
  const isReplacing = club.ghlToken.isSet;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const pasted = token.trim();
    const found = findTokenProblem(pasted);
    if (found) {
      setProblem(found);
      inputRef.current?.focus();
      return;
    }
    save.mutate(pasted, { onSuccess: onClose });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent
        // Without this, Escape would also reach the club panel behind the dialog and close it.
        onKeyDown={(event) => event.stopPropagation()}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {isReplacing ? "Replace" : "Set"} the API token for {club.name}
          </DialogTitle>
          <DialogDescription>
            Create a Private Integration in the club's GoHighLevel sub-account and paste its token here. It is stored
            encrypted and never shown again.
          </DialogDescription>
        </DialogHeader>
        <form noValidate className="space-y-2" onSubmit={submit}>
          <Field
            id="ghl-api-token"
            inputRef={inputRef}
            label="API token"
            type="password"
            value={token}
            onChange={(event) => {
              setToken(event.target.value);
              setProblem(null);
              save.reset();
            }}
            readOnly={save.isPending}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            error={problem}
          />
          {save.isError ? <TokenError error={save.error} /> : null}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {save.isPending ? "Saving token…" : "Save token"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const RemoveTokenDialog = ({ club, onClose, returnFocus }: TokenDialogProps) => {
  const remove = useRemoveGhlToken(club.id);

  return (
    <Dialog open onOpenChange={(open) => !open && !remove.isPending && onClose()}>
      <DialogContent
        onKeyDown={(event) => event.stopPropagation()}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Remove the API token for {club.name}?</DialogTitle>
          <DialogDescription>
            Splash Manager will no longer be able to read this club's GoHighLevel account. To connect it again, you will
            need to paste a token.
          </DialogDescription>
        </DialogHeader>
        {remove.isError ? <TokenError error={remove.error} /> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={remove.isPending} onClick={onClose}>
            Keep the token
          </Button>
          <Button
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate(undefined, { onSuccess: onClose })}
          >
            {remove.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {remove.isPending ? "Removing token…" : "Remove token"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const FetchPaymentsDialog = ({ club, onClose, returnFocus }: TokenDialogProps) => {
  const [contactId, setContactId] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const payments = useFetchTestPayments(club.id);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const pasted = contactId.trim();
    const found = findContactIdProblem(pasted);
    if (found) {
      setProblem(found);
      inputRef.current?.focus();
      return;
    }
    payments.mutate(pasted);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !payments.isPending && onClose()}>
      <DialogContent
        className="max-h-dvh grid-cols-[minmax(0,1fr)] overflow-y-auto"
        onKeyDown={(event) => event.stopPropagation()}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Fetch test payments for {club.name}</DialogTitle>
          <DialogDescription>Use a test contact only. The result may hold a name and an email.</DialogDescription>
        </DialogHeader>
        <form noValidate className="space-y-2" onSubmit={submit}>
          <Field
            id="ghl-contact-id"
            inputRef={inputRef}
            label="Contact ID"
            value={contactId}
            onChange={(event) => {
              setContactId(event.target.value);
              setProblem(null);
              payments.reset(); // The payments shown belong to the contact that was asked for.
            }}
            readOnly={payments.isPending}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            error={problem}
          />
          {payments.isError ? <TokenError error={payments.error} /> : null}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={payments.isPending} onClick={onClose}>
              Close
            </Button>
            <Button type="submit" variant={payments.isSuccess ? "outline" : "default"} disabled={payments.isPending}>
              {payments.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {payments.isPending ? "Fetching payments…" : "Fetch test payments"}
            </Button>
          </DialogFooter>
        </form>
        <p role="status" className="sr-only">
          {payments.isSuccess ? "The payments are ready to download." : null}
        </p>
        {payments.isSuccess ? (
          <JsonDetails
            value={payments.data}
            label="Test payments as JSON"
            fileName={`test-payments-${payments.variables}.json`}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

const TokenError = ({ error }: { error: unknown }) => (
  <Alert variant="destructive">
    <AlertDescription>{describePlatformError(error)}</AlertDescription>
  </Alert>
);
