import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { createClub, type CreateClubResult } from "../lib/api";
import { describePlatformError, getErrorCode } from "../lib/apiErrors";
import { createClubSchema, type CreateClubValues, getFieldConflict, suggestSlug } from "../lib/clubForms";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { Field } from "./ui/field";
import { Sheet, SheetContent } from "./ui/sheet";

const PHONE_QUERY = "(max-width: 639px)";

interface CreateClubDialogProps {
  onClose: () => void;
  onCreated: (result: CreateClubResult) => void;
  returnFocus: () => void;
}

/** Mount it to open it: every opening starts with an empty form. */
export const CreateClubDialog = ({ onClose, onCreated, returnFocus }: CreateClubDialogProps) => {
  const isPhone = useMediaQuery(PHONE_QUERY);
  const isSlugEdited = useRef(false);
  // Kept apart from the form's own errors, which are cleared on blur even if the value has not changed.
  const [conflict, setConflict] = useState<ReturnType<typeof getFieldConflict>>(null);
  const form = useForm<CreateClubValues>({
    resolver: zodResolver(createClubSchema),
    mode: "onBlur",
    reValidateMode: "onBlur",
    defaultValues: { name: "", slug: "", ghlLocationId: "", adminName: "", adminEmail: "" }
  });
  const { errors } = form.formState;

  const mutation = useMutation({
    mutationFn: createClub,
    onSuccess: onCreated,
    onError: (error) => {
      const fieldConflict = getFieldConflict(getErrorCode(error));
      setConflict(fieldConflict);
      if (fieldConflict) form.setFocus(fieldConflict.field, { shouldSelect: true });
    }
  });

  const clearError = (field: keyof CreateClubValues) => {
    form.clearErrors(field);
    setConflict((current) => (current?.field === field ? null : current));
  };

  const fieldProps = (field: keyof CreateClubValues, onEdit?: (value: string) => void) => {
    const { ref, ...input } = form.register(field, {
      onChange: (event: { target: { value: string } }) => {
        clearError(field);
        onEdit?.(event.target.value);
      }
    });
    return {
      ...input,
      id: `club-${field}`,
      inputRef: ref,
      required: true,
      error: errors[field]?.message ?? (conflict?.field === field ? conflict.message : null)
    };
  };

  const suggestSlugFromName = (name: string) => {
    if (isSlugEdited.current) return;
    form.setValue("slug", suggestSlug(name));
    clearError("slug");
  };

  const close = () => {
    if (!mutation.isPending) onClose();
  };

  const contentProps = {
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      returnFocus();
    }
  };

  const content = (
    <>
      <div className="space-y-1.5 pr-10">
        <DialogTitle className="font-display tracking-title">Create club</DialogTitle>
        <DialogDescription>Add a club and invite the first person who will run it.</DialogDescription>
      </div>
      <form
        noValidate
        className="mt-5 space-y-2"
        onSubmit={form.handleSubmit((values) => {
          setConflict(null);
          mutation.mutate({ ...values, ghlLocationId: values.ghlLocationId || undefined });
        })}
      >
        <Field {...fieldProps("name", suggestSlugFromName)} label="Club name" autoComplete="off" />
        <Field
          {...fieldProps("slug", (slug) => {
            // Emptying the field asks for a suggestion again.
            isSlugEdited.current = slug !== "";
          })}
          label="Slug"
          hint="A short, unique ID for the club. We suggest one from the name, and you can change it."
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        <Field
          {...fieldProps("ghlLocationId")}
          label="GoHighLevel location ID"
          hint="Found in the sub-account's settings in GoHighLevel. You can add it later."
          required={false}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        <Field {...fieldProps("adminName")} label="Admin name" autoComplete="off" />
        <Field
          {...fieldProps("adminEmail")}
          label="Admin email"
          hint="We send the invite here. They sign in with a code sent to this address."
          type="email"
          autoComplete="off"
        />
        {mutation.isError && !getFieldConflict(getErrorCode(mutation.error)) ? (
          <Alert variant="destructive">
            <AlertDescription>{describePlatformError(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {mutation.isPending ? "Creating club…" : "Create club"}
          </Button>
        </div>
      </form>
    </>
  );

  // Both are the same Radix dialog underneath, so the title and focus handling work in either.
  return isPhone ? (
    <Sheet open onOpenChange={close}>
      <SheetContent
        {...contentProps}
        side="bottom"
        className="max-h-dvh overflow-y-auto rounded-t-card bg-card ease-out data-[state=open]:duration-200"
      >
        {content}
      </SheetContent>
    </Sheet>
  ) : (
    <Dialog open onOpenChange={close}>
      <DialogContent {...contentProps} className="block max-h-dvh overflow-y-auto bg-card ease-out">
        {content}
      </DialogContent>
    </Dialog>
  );
};
