import { escapeHtml } from "../templates/layout";
import type { Mail } from "./mailer";
import type { MemberEmailKind } from "./memberEmailRules";

export type MemberEmailDetails = {
  kind: MemberEmailKind;
  clubName: string;
  firstName: string;
  reference: string;
  /** The household's private link. */
  address: string;
  /** Where families can ask the club a question, or null when Venderly has not set it. */
  contactEmail: string | null;
};

const PURPOSE =
  "My Graylyn is your household's own page. Use it to open your membership passes, see your payment, and keep your names and address up to date.";
const PRIVATE_LINK =
  "This link is private to your household. Anyone who has it can see and change your details, so please do not share it.";

const INTRODUCTIONS: Record<MemberEmailKind, (clubName: string) => { subject: string; opening: string }> = {
  welcome: (clubName) => ({
    subject: `Welcome to ${clubName}: your My Graylyn link`,
    opening: `Welcome to ${clubName}. Your membership is active.`
  }),
  link_requested: (clubName) => ({
    subject: `${clubName}: your My Graylyn link`,
    opening: "Someone asked for your My Graylyn link with your email address. If it was not you, you can ignore this email."
  })
};

// Email programs ignore style sheets, so the button carries its own style.
const BUTTON_STYLE =
  "display:inline-block;padding:12px 20px;border-radius:8px;background:#0b3a5b;color:#ffffff;text-decoration:none;font-weight:bold";

/** The email that brings a family its link. It repeats no amounts, because GoHighLevel sends the receipt. */
export const buildMemberEmail = (details: MemberEmailDetails): Omit<Mail, "to"> => {
  const { kind, clubName, firstName, reference, address, contactEmail } = details;
  const { subject, opening } = INTRODUCTIONS[kind](clubName);
  const greeting = `Hi ${firstName},`;
  const referenceLine = `Your registration reference is ${reference}.`;
  const paragraph = (content: string) => `<p>${content}</p>`;

  return {
    subject,
    text: [
      greeting,
      opening,
      PURPOSE,
      `Open My Graylyn: ${address}`,
      referenceLine,
      PRIVATE_LINK,
      contactEmail ? `Questions? Email ${contactEmail}.` : "Questions? Contact the club office."
    ].join("\n\n"),
    html: [
      paragraph(escapeHtml(greeting)),
      paragraph(escapeHtml(opening)),
      paragraph(escapeHtml(PURPOSE)),
      paragraph(`<a href="${escapeHtml(address)}" style="${BUTTON_STYLE}">Open My Graylyn</a>`),
      paragraph(escapeHtml(referenceLine)),
      paragraph(escapeHtml(PRIVATE_LINK)),
      paragraph(
        contactEmail
          ? `Questions? Email <a href="mailto:${escapeHtml(contactEmail)}">${escapeHtml(contactEmail)}</a>.`
          : "Questions? Contact the club office."
      )
    ].join("\n")
  };
};
