import { toast } from "sonner";
import { useSendWelcomeEmail } from "../hooks/useWelcomeEmail";
import type { WelcomeEmail } from "../lib/api";
import { describeWelcomeEmailError } from "../lib/apiErrors";
import { describeWelcomeEmail } from "../lib/welcomeEmail";
import { Button } from "./ui/button";

interface WelcomeEmailStatusProps {
  membershipId: string;
  isActive: boolean;
  welcomeEmail: WelcomeEmail;
  canSend: boolean;
}

/** Whether a family got the email with its link, and a way for club admins to send it again. */
export const WelcomeEmailStatus = ({ membershipId, isActive, welcomeEmail, canSend }: WelcomeEmailStatusProps) => {
  const send = useSendWelcomeEmail();
  const { status, detail } = describeWelcomeEmail(welcomeEmail);
  const isSending = send.isPending || welcomeEmail.state === "sending";

  const sendAgain = () =>
    send.mutate(membershipId, {
      onSuccess: ({ state }) => {
        if (state === "sent") toast.success("The welcome email was sent.");
        else toast.error("The welcome email could not be sent. The member details say why.");
      }
    });

  return (
    <div className="space-y-2 text-sm">
      <div role="status">
        <p className="font-medium">{status}</p>
        {detail ? <p className="text-muted-foreground">{detail}</p> : null}
        {isActive || welcomeEmail.state !== "not_sent" ? null : (
          <p className="text-muted-foreground">It goes out when the membership becomes active.</p>
        )}
      </div>
      {canSend && isActive ? (
        <Button variant="outline" disabled={isSending} onClick={sendAgain}>
          {isSending ? "Sending…" : welcomeEmail.state === "not_sent" ? "Send welcome email" : "Send again"}
        </Button>
      ) : null}
      {send.isError ? (
        <p role="alert" className="text-destructive">
          {describeWelcomeEmailError(send.error)}
        </p>
      ) : null}
    </div>
  );
};
