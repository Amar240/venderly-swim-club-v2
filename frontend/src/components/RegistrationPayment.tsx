import { useCheckRegistrationPayment } from "../hooks/useRegistrationReview";
import type { MemberDetail } from "../lib/api";
import { describeSettleError } from "../lib/apiErrors";
import {
  ASK_VENDERLY_ABOUT_PAYMENT,
  describeConfirmedPayment,
  describePaymentCheck
} from "../lib/registrationReview";
import { Button } from "./ui/button";

interface RegistrationPaymentProps {
  membership: MemberDetail["membership"];
  canCheck: boolean;
}

/** What was paid for a registration, or a way to look for the payment while the household waits for it. */
export const RegistrationPayment = ({ membership, canCheck }: RegistrationPaymentProps) => {
  const check = useCheckRegistrationPayment();
  const { membershipId, paymentStatus, confirmedPayment, needsPaymentHelp } = membership;
  const showButton = canCheck && paymentStatus === "awaiting_payment" && !confirmedPayment && !needsPaymentHelp;

  const result = check.data ? describePaymentCheck(check.data) : null;
  const message = check.isError ? describeSettleError(check.error) : result;

  return (
    <div className="space-y-2 text-sm">
      {confirmedPayment ? <p className="font-medium tabular-nums">{describeConfirmedPayment(confirmedPayment)}</p> : null}
      {needsPaymentHelp ? <p>{ASK_VENDERLY_ABOUT_PAYMENT}</p> : null}
      {showButton ? (
        <Button variant="outline" disabled={check.isPending} onClick={() => check.mutate(membershipId)}>
          {check.isPending ? "Checking…" : "Check payment"}
        </Button>
      ) : null}
      <p role="status" className={message ? undefined : "sr-only"}>
        {check.isPending ? null : message}
      </p>
    </div>
  );
};
