import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { type FocusEvent, useState } from "react";
import { useForm } from "react-hook-form";
import { type AdminInviteResult, inviteClubAdmin } from "../lib/api";
import { describePlatformError, getErrorCode } from "../lib/apiErrors";
import { getFieldConflict, inviteAdminSchema, type InviteAdminValues } from "../lib/clubForms";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Field } from "./ui/field";

interface InviteAdminFormProps {
  clubId: string;
  onInvited: (result: AdminInviteResult) => void;
}

export const InviteAdminForm = ({ clubId, onInvited }: InviteAdminFormProps) => {
  const [emailConflict, setEmailConflict] = useState<string | null>(null);
  const form = useForm<InviteAdminValues>({
    resolver: zodResolver(inviteAdminSchema),
    mode: "onBlur",
    reValidateMode: "onBlur",
    defaultValues: { adminName: "", adminEmail: "" }
  });
  const { errors } = form.formState;

  const mutation = useMutation({
    mutationFn: (values: InviteAdminValues) => inviteClubAdmin(clubId, values),
    onSuccess: (result) => {
      form.reset();
      onInvited(result);
    },
    onError: (error) => {
      const conflict = getFieldConflict(getErrorCode(error));
      setEmailConflict(conflict?.message ?? null);
      if (conflict) form.setFocus("adminEmail", { shouldSelect: true });
    }
  });

  const { ref: nameRef, ...nameInput } = form.register("adminName", {
    onChange: () => form.clearErrors("adminName")
  });
  const { ref: emailRef, ...emailInput } = form.register("adminEmail", {
    onChange: () => {
      form.clearErrors("adminEmail");
      setEmailConflict(null);
    }
  });

  // An empty field is only a mistake once the form is sent: many people open a club just to read it.
  const skipBlurWhenEmpty =
    (onBlur: (event: FocusEvent<HTMLInputElement>) => unknown) => (event: FocusEvent<HTMLInputElement>) => {
      if (event.target.value) void onBlur(event);
    };

  return (
    <form
      noValidate
      className="space-y-2"
      aria-labelledby="invite-admin-title"
      onSubmit={form.handleSubmit((values) => {
        setEmailConflict(null);
        mutation.mutate(values);
      })}
    >
      <Field
        {...nameInput}
        onBlur={skipBlurWhenEmpty(nameInput.onBlur)}
        id="invite-admin-name"
        inputRef={nameRef}
        label="Admin name"
        autoComplete="off"
        required
        error={errors.adminName?.message}
      />
      <Field
        {...emailInput}
        onBlur={skipBlurWhenEmpty(emailInput.onBlur)}
        id="invite-admin-email"
        inputRef={emailRef}
        label="Admin email"
        hint="We send the invite here. They sign in with a code sent to this address."
        type="email"
        autoComplete="off"
        required
        error={errors.adminEmail?.message ?? emailConflict}
      />
      {mutation.isError && !getFieldConflict(getErrorCode(mutation.error)) ? (
        <Alert variant="destructive">
          <AlertDescription>{describePlatformError(mutation.error)}</AlertDescription>
        </Alert>
      ) : null}
      <Button type="submit" variant="outline" className="w-full" disabled={mutation.isPending}>
        {mutation.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {mutation.isPending ? "Sending invite…" : "Send invite"}
      </Button>
    </form>
  );
};
