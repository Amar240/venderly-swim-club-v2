import type { WelcomeEmail, WelcomeEmailProgress } from "./api";
import { formatDay } from "./formatDay";

type FailureWords = {
  /** For the club's office, which cannot change the connection. */
  office: string;
  /** For Venderly, in the club panel. */
  venderly: string;
};

const REFUSED_TO_SEND: FailureWords = {
  office: "The club's GoHighLevel account did not allow it. Ask Venderly to check the connection.",
  venderly:
    "GoHighLevel refused to send. Check that the token is still valid and has the permission conversations/message.write."
};
const NO_ANSWER: FailureWords = {
  office: "GoHighLevel could not be reached.",
  venderly: "GoHighLevel could not be reached, or was too busy."
};
const UNKNOWN: FailureWords = {
  office: "Something went wrong on our side.",
  venderly: "Something went wrong on our side. Ask a developer to check the server's log."
};

/** One entry for each reason in src/lib/memberEmailRules.ts. */
const FAILURES: Record<string, FailureWords> = {
  unauthorized: REFUSED_TO_SEND,
  missing_scope: REFUSED_TO_SEND,
  rate_limited: NO_ANSWER,
  unavailable: NO_ANSWER,
  bad_response: {
    office: "GoHighLevel did not accept an email to this family. They may have unsubscribed, or their address may not work.",
    venderly:
      "GoHighLevel did not accept the email. The family may have unsubscribed, or their address may not work. Check the contact in GoHighLevel."
  },
  not_connected: {
    office: "The club's GoHighLevel account is not connected. Ask Venderly to connect it.",
    venderly: "The club is not connected to GoHighLevel. Set its location ID and API token."
  },
  not_configured: {
    office: "Emails to families are not set up on this server yet. Ask Venderly to turn them on.",
    venderly:
      "This server is not set up to email families. Ask a developer to check MEMBER_SITE_URL, INTEGRATION_ENCRYPTION_KEY and the email settings."
  },
  link_unreadable: {
    office: "The saved link can no longer be read. Replace the link, then send the email again.",
    venderly: "A family's saved link can no longer be read. A club admin can replace it in the member details."
  },
  no_address: {
    office: "This household has no email contact.",
    venderly: "A household has no email contact."
  },
  email_service_failed: {
    office: "The email service did not accept it. Ask Venderly to help.",
    venderly: "Amazon SES did not accept the email. Ask a developer to check the SES settings."
  }
};

const findWords = (error: string | null): FailureWords => FAILURES[error ?? ""] ?? UNKNOWN;

/** How a family's welcome email is going. "Sent" means that it was accepted for sending, so never say "delivered". */
export const describeWelcomeEmail = ({ state, sentAt, error, willTryAgain }: WelcomeEmail): { status: string; detail: string | null } => {
  const sent = sentAt ? `Welcome email: sent ${formatDay(sentAt)}` : null;
  switch (state) {
    case "sent":
      return { status: sent ?? "Welcome email: sent", detail: null };
    case "sending":
      return { status: "Welcome email: being sent now", detail: null };
    case "not_sent":
      return { status: "Welcome email: not sent yet", detail: null };
    case "failed": {
      const reason = findWords(error).office;
      if (sent) return { status: sent, detail: `It could not be sent again. ${reason}` };
      if (willTryAgain) return { status: "Welcome email: not sent yet", detail: `${reason} We will try again in a few minutes.` };
      return { status: "Welcome email could not be sent", detail: `${reason} A club admin can copy the link and send it another way.` };
    }
  }
};

const countHouseholds = (count: number): string => `${count.toLocaleString("en-US")} ${count === 1 ? "household" : "households"}`;

/** What the club panel says about the welcome emails, one sentence each. */
export const describeWelcomeProgress = ({ isStarted, waiting, stopped, due }: WelcomeEmailProgress): string[] => {
  const sentences = [
    ...(waiting > 0 ? [`${countHouseholds(waiting)} became active before welcome emails existed and ${waiting === 1 ? "is" : "are"} waiting.`] : []),
    ...(stopped > 0 ? [`The email to ${countHouseholds(stopped)} could not be sent after 3 tries.`] : []),
    ...(due > 0 ? [`${countHouseholds(due)} will get the email by ${due === 1 ? "itself" : "themselves"} soon.`] : [])
  ];
  if (sentences.length === 0) {
    sentences.push("No household is waiting. New households get the email when their payment is confirmed.");
  }
  if (!isStarted && waiting + stopped === 0) {
    sentences.push("Start welcome emails now, so that no family is missed if the server restarts at the wrong moment.");
  }
  return sentences;
};

/** The button's words, or null when pressing it would change nothing. */
export const describeStartAction = ({ isStarted, waiting, stopped, isTestMode }: WelcomeEmailProgress): string | null => {
  const hasHouseholds = waiting + stopped > 0;
  if (isStarted && !hasHouseholds) return null;
  return `${hasHouseholds ? "Send" : "Start"} welcome emails${isTestMode ? " (test payment mode)" : ""}`;
};

/** What to say after the button was pressed. */
export const describeStarted = ({ due }: WelcomeEmailProgress): string =>
  due > 0
    ? "The welcome emails will start going out within 10 minutes."
    : "Welcome emails started. New households get theirs when their payment is confirmed.";

/** Why the club's newest email failed, in words for Venderly, or null when it was sent. */
export const describeLastFailure = ({ lastError }: WelcomeEmailProgress): string | null =>
  lastError === null ? null : findWords(lastError).venderly;
