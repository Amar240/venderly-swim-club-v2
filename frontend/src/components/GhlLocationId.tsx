import { Loader2 } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useSetGhlLocationId } from "../hooks/usePlatformClubs";
import type { PlatformClub } from "../lib/api";
import { describePlatformError, getErrorCode } from "../lib/apiErrors";
import { getFieldConflict } from "../lib/clubForms";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Field } from "./ui/field";

/** The club's GoHighLevel location ID, with a small form in its place while it is being set or changed. */
export const GhlLocationId = ({ club }: { club: PlatformClub }) => {
  const [isEditing, setIsEditing] = useState(false);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);

  // The button is not on the page during editing, so focus can only return to it afterwards.
  useEffect(() => {
    if (wasEditing.current && !isEditing) editButtonRef.current?.focus();
    wasEditing.current = isEditing;
  }, [isEditing]);

  if (isEditing) return <LocationIdForm club={club} onDone={() => setIsEditing(false)} />;

  const action = club.ghlLocationId ? "Change" : "Set";
  return (
    <>
      <div className="flex items-center justify-between gap-3 text-sm">
        <dl className="flex min-w-0 flex-1 justify-between gap-3">
          <dt className="shrink-0 text-muted-foreground">Location ID</dt>
          <dd className="min-w-0 break-all text-right">{club.ghlLocationId ?? "Not set"}</dd>
        </dl>
        <Button
          ref={editButtonRef}
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          aria-label={`${action} location ID`}
          onClick={() => setIsEditing(true)}
        >
          {action}
        </Button>
      </div>
      {club.ghlLocationId ? null : (
        <p className="pt-1 text-support text-muted-foreground">
          Registrations cannot reach this club until it has a location ID.
        </p>
      )}
    </>
  );
};

const LocationIdForm = ({ club, onDone }: { club: PlatformClub; onDone: () => void }) => {
  const savedId = club.ghlLocationId ?? "";
  const [value, setValue] = useState(savedId);
  const [isMissing, setIsMissing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const save = useSetGhlLocationId(club.id);
  const conflict = save.isError ? getFieldConflict(getErrorCode(save.error)) : null;

  useEffect(() => inputRef.current?.select(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const locationId = value.trim();
    if (!locationId && !savedId) {
      setIsMissing(true);
      inputRef.current?.focus();
      return;
    }
    if (locationId === savedId) return onDone();

    save.mutate(locationId || null, { onSuccess: onDone, onError: () => inputRef.current?.select() });
  };

  // Escape leaves this form only. Without this it would also close the club panel around it.
  const cancelOnEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    if (!save.isPending) onDone();
  };

  return (
    <form noValidate className="space-y-2 py-2" onSubmit={submit} onKeyDown={cancelOnEscape}>
      <Field
        id="ghl-location-id"
        inputRef={inputRef}
        label="Location ID"
        hint={
          savedId
            ? "Registrations sent with the old ID will be refused. Leave this empty to remove the ID."
            : "Found in the sub-account's settings in GoHighLevel."
        }
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setIsMissing(false);
          save.reset();
        }}
        readOnly={save.isPending}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        error={isMissing ? "Enter the location ID." : conflict?.message}
      />
      {save.isError && !conflict ? (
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
