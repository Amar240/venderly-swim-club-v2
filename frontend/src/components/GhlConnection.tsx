import { Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { useCreateWebhookSecret } from "../hooks/usePlatformClubs";
import type { PlatformClub } from "../lib/api";
import { describePlatformError } from "../lib/apiErrors";
import { formatDay } from "../lib/formatDay";
import { CopyField } from "./CopyField";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

/** What Venderly staff need to send a club's registrations here. Give it a key per club, so one club's secret never shows under another. */
export const GhlConnection = ({ club }: { club: PlatformClub }) => {
  const createSecret = useCreateWebhookSecret(club.id);
  const [isConfirming, setIsConfirming] = useState(false);
  const secretButtonRef = useRef<HTMLButtonElement>(null);
  const hasSecret = club.webhookSecretSetAt !== null;
  const newSecret = createSecret.data?.secret;

  const secretButtonLabel = hasSecret ? "Replace secret" : "Create secret";

  return (
    <section aria-labelledby="ghl-connection-title" className="mt-4 border-t border-hairline pt-4">
      <h3 id="ghl-connection-title" className="text-support font-medium text-muted-foreground">
        GoHighLevel connection
      </h3>

      <dl className="mt-1 text-sm">
        <div className="flex justify-between gap-3 py-2">
          <dt className="shrink-0 text-muted-foreground">Location ID</dt>
          <dd className="min-w-0 break-all text-right">{club.ghlLocationId ?? "Not set"}</dd>
        </div>
        <div className="flex justify-between gap-3 py-2">
          <dt className="text-muted-foreground">Webhook secret</dt>
          <dd className="text-right">{club.webhookSecretSetAt ? `Set ${formatDay(club.webhookSecretSetAt)}` : "Not set"}</dd>
        </div>
      </dl>
      {club.ghlLocationId ? null : (
        <p className="pb-2 text-support text-muted-foreground">
          Registrations cannot reach this club until it has a location ID.
        </p>
      )}

      <div className="mt-2 space-y-4">
        <CopyField
          id="ghl-webhook-address"
          label="Webhook address"
          value={`${window.location.origin}/webhooks/ghl/registration`}
          hint="Paste this into the Webhook step of the club's GoHighLevel workflow."
          copies="address"
        />

        <div role="status">
          {newSecret ? (
            <div className="space-y-2 rounded-lg border border-border-strong p-4">
              <CopyField
                id="ghl-webhook-secret"
                label="New secret"
                value={newSecret}
                hint="In GoHighLevel, send it in a header named X-Webhook-Secret."
                copies="secret"
              />
              <p className="text-sm font-medium">You will not see this again.</p>
            </div>
          ) : null}
        </div>

        {createSecret.isError && !isConfirming ? <SecretError error={createSecret.error} /> : null}

        <Button
          ref={secretButtonRef}
          type="button"
          variant="outline"
          className="w-full"
          disabled={createSecret.isPending}
          onClick={() => (hasSecret ? setIsConfirming(true) : createSecret.mutate())}
        >
          {createSecret.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {createSecret.isPending ? "Creating secret…" : secretButtonLabel}
        </Button>
      </div>

      <Dialog open={isConfirming} onOpenChange={(open) => !createSecret.isPending && setIsConfirming(open)}>
        <DialogContent
          // Without this, Escape would also reach the club panel behind the dialog and close it.
          onKeyDown={(event) => event.stopPropagation()}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            secretButtonRef.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Replace the webhook secret for {club.name}?</DialogTitle>
            <DialogDescription>
              The old secret stops working at once. Registrations will be refused until you paste the new one into
              GoHighLevel.
            </DialogDescription>
          </DialogHeader>
          {createSecret.isError ? <SecretError error={createSecret.error} /> : null}
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={createSecret.isPending} onClick={() => setIsConfirming(false)}>
              Keep the old secret
            </Button>
            <Button
              variant="destructive"
              disabled={createSecret.isPending}
              onClick={() => createSecret.mutate(undefined, { onSuccess: () => setIsConfirming(false) })}
            >
              {createSecret.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {createSecret.isPending ? "Replacing secret…" : "Replace secret"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};

const SecretError = ({ error }: { error: unknown }) => (
  <Alert variant="destructive">
    <AlertDescription>{describePlatformError(error)}</AlertDescription>
  </Alert>
);
