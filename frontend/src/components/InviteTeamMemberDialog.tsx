import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { useInviteTeamMember } from "../hooks/usePlatformTeam";
import { describeTeamError, getErrorCode } from "../lib/apiErrors";
import { inviteTeamMemberSchema, type InviteTeamMemberValues } from "../lib/clubForms";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Field } from "./ui/field";

export const InviteTeamMemberDialog = ({ onClose }: { onClose: () => void }) => {
  const invite = useInviteTeamMember();
  const form = useForm<InviteTeamMemberValues>({
    resolver: zodResolver(inviteTeamMemberSchema),
    mode: "onSubmit",
    reValidateMode: "onSubmit",
    defaultValues: { name: "", email: "" }
  });
  const { errors } = form.formState;
  const isEmailTaken = getErrorCode(invite.error) === "STAFF_EMAIL_TAKEN";
  const problem = invite.isError ? describeTeamError(invite.error) : null;

  const { ref: nameRef, ...nameInput } = form.register("name", { onChange: () => form.clearErrors("name") });
  const { ref: emailRef, ...emailInput } = form.register("email", {
    onChange: () => {
      form.clearErrors("email");
      invite.reset();
    }
  });

  return (
    <Dialog open onOpenChange={(open) => !open && !invite.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite a Venderly admin</DialogTitle>
          <DialogDescription>
            Can create clubs, connect them to GoHighLevel and read registrations for every club.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-2"
          onSubmit={form.handleSubmit((values) =>
            invite.mutate(values, {
              onSuccess: onClose,
              onError: (error) => {
                if (getErrorCode(error) === "STAFF_EMAIL_TAKEN") form.setFocus("email", { shouldSelect: true });
              }
            })
          )}
        >
          <Field {...nameInput} id="team-name" inputRef={nameRef} label="Name" autoComplete="off" required error={errors.name?.message} />
          <Field
            {...emailInput}
            id="team-email"
            inputRef={emailRef}
            label="Email"
            hint="They sign in with a code sent here, and create a password the first time."
            type="email"
            autoComplete="off"
            required
            error={errors.email?.message ?? (isEmailTaken ? problem : null)}
          />
          {problem && !isEmailTaken ? (
            <Alert variant="destructive">
              <AlertDescription>{problem}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter className="gap-2 sm:gap-2 sm:space-x-0">
            <Button variant="outline" type="button" disabled={invite.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={invite.isPending}>
              {invite.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {invite.isPending ? "Sending invite…" : "Send invite"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
