import { Loader2 } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useSetContactEmail, useStartWelcomeEmails, useWelcomeEmails } from "../hooks/usePlatformClubs";
import type { WelcomeEmailProgress } from "../lib/api";
import { describePlatformError } from "../lib/apiErrors";
import { describeLastFailure, describeWelcomeProgress } from "../lib/welcomeEmail";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Field } from "./ui/field";
import { Skeleton } from "./ui/skeleton";

/** The emails that bring a club's families their My Graylyn link. Give it a key per club. */
export const WelcomeEmails = ({ clubId }: { clubId: string }) => {
  const query = useWelcomeEmails(clubId);

  return (
    <section aria-labelledby="welcome-emails-title" className="mt-4 border-t border-hairline pt-4">
      <h3 id="welcome-emails-title" className="text-support font-medium text-muted-foreground">
        Welcome emails
      </h3>
      {query.data ? (
        <Progress clubId={clubId} progress={query.data} />
      ) : query.isError ? (
        <div role="alert" className="mt-2 space-y-3 text-sm">
          <p>We couldn't load the welcome emails. {describePlatformError(query.error)}</p>
          <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
            {query.isFetching ? "Retrying…" : "Retry"}
          </Button>
        </div>
      ) : (
        <div role="status" className="mt-2 space-y-2">
          <span className="sr-only">Loading welcome emails</span>
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      )}
    </section>
  );
};

const Progress = ({ clubId, progress }: { clubId: string; progress: WelcomeEmailProgress }) => {
  const start = useStartWelcomeEmails(clubId);
  const { contactEmail, waiting, stopped, isTestMode } = progress;
  const failure = describeLastFailure(progress);
  const canStart = waiting + stopped > 0;

  return (
    <div className="mt-2 space-y-3 text-sm">
      <ContactEmail clubId={clubId} contactEmail={contactEmail} />
      <div role="status" className="space-y-1">
        {describeWelcomeProgress(progress).map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
      </div>
      {failure ? (
        <Alert variant="destructive">
          <AlertDescription className="break-words">The newest email was not sent. {failure}</AlertDescription>
        </Alert>
      ) : null}
      {start.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{describePlatformError(start.error)}</AlertDescription>
        </Alert>
      ) : null}
      {canStart ? (
        <>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={start.isPending || !contactEmail}
            onClick={() => start.mutate()}
          >
            {start.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {isTestMode ? "Send welcome emails (test payment mode)" : "Send welcome emails"}
          </Button>
          {contactEmail ? null : (
            <p className="text-support text-muted-foreground">Set the contact email above to use this.</p>
          )}
          {isTestMode ? (
            <p className="text-support text-muted-foreground">
              This server counts test payments. The emails are real, and go to the contacts in GoHighLevel.
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
};

/** The address families can write to, with a small form in its place while it is being set or changed. */
const ContactEmail = ({ clubId, contactEmail }: { clubId: string; contactEmail: string | null }) => {
  const [isEditing, setIsEditing] = useState(false);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);

  // The button is not on the page during editing, so focus can only return to it afterwards.
  useEffect(() => {
    if (wasEditing.current && !isEditing) editButtonRef.current?.focus();
    wasEditing.current = isEditing;
  }, [isEditing]);

  if (isEditing) return <ContactEmailForm clubId={clubId} savedEmail={contactEmail ?? ""} onDone={() => setIsEditing(false)} />;

  const action = contactEmail ? "Change" : "Set";
  return (
    <div className="flex items-center justify-between gap-3">
      <dl className="flex min-w-0 flex-1 justify-between gap-3">
        <dt className="shrink-0 text-muted-foreground">Contact email</dt>
        <dd className="min-w-0 break-all text-right">{contactEmail ?? "Not set"}</dd>
      </dl>
      <Button
        ref={editButtonRef}
        type="button"
        variant="outline"
        size="sm"
        className="shrink-0"
        aria-label={`${action} contact email`}
        onClick={() => setIsEditing(true)}
      >
        {action}
      </Button>
    </div>
  );
};

const ContactEmailForm = ({ clubId, savedEmail, onDone }: { clubId: string; savedEmail: string; onDone: () => void }) => {
  const [value, setValue] = useState(savedEmail);
  const [problem, setProblem] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const save = useSetContactEmail(clubId);

  useEffect(() => inputRef.current?.select(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const email = value.trim();
    if (email === savedEmail) return onDone();
    if (email && !inputRef.current?.validity.valid) {
      setProblem("Enter an email address, such as office@example.com.");
      inputRef.current?.focus();
      return;
    }
    save.mutate(email || null, { onSuccess: onDone });
  };

  // Escape leaves this form only. Without this it would also close the club panel around it.
  const cancelOnEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    if (!save.isPending) onDone();
  };

  return (
    <form noValidate className="space-y-2" onSubmit={submit} onKeyDown={cancelOnEscape}>
      <Field
        id="club-contact-email"
        inputRef={inputRef}
        type="email"
        label="Contact email"
        hint="Families see this address in the emails they get, and can write to it with questions."
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setProblem(null);
          save.reset();
        }}
        readOnly={save.isPending}
        autoComplete="off"
        error={problem}
      />
      {save.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{describePlatformError(save.error)}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={save.isPending} onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="outline" disabled={save.isPending}>
          {save.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {save.isPending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
};
