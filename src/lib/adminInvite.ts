import { logger } from "./logger";
import { MailerConfigError, sendMail, type Mail } from "./mailer";

export type AdminInvite = {
  staffId: string;
  adminName: string;
  adminEmail: string;
  clubName: string;
  inviterName: string;
};

export type TeamInvitation = { staffId: string; name: string; email: string; inviterName: string };

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const getLoginUrl = (): string => {
  // No fallback: the digest's default is the live dashboard, the wrong place to send a new club.
  const baseUrl = process.env.DASHBOARD_URL;
  if (!baseUrl) throw new MailerConfigError("DASHBOARD_URL is not set");
  if (!URL.canParse(baseUrl)) throw new MailerConfigError("DASHBOARD_URL is not a valid URL");
  return new URL("/login", baseUrl).toString();
};

type InviteText = { to: string; name: string; subject: string; invitation: string; about: string; instruction: string };

const buildInviteEmail = ({ to, name, subject, invitation, about, instruction }: InviteText): Mail => {
  const loginUrl = getLoginUrl();
  const greeting = `Hi ${name},`;

  return {
    to,
    subject,
    text: [greeting, "", invitation, about, "", instruction, loginUrl].join("\n"),
    html: [
      `<p>${escapeHtml(greeting)}</p>`,
      `<p>${escapeHtml(invitation)}<br>${about}</p>`,
      `<p>${instruction}<br><a href="${escapeHtml(loginUrl)}">${escapeHtml(loginUrl)}</a></p>`
    ].join("\n")
  };
};

export const buildAdminInviteEmail = (invite: AdminInvite): Mail =>
  buildInviteEmail({
    to: invite.adminEmail,
    name: invite.adminName,
    subject: `You're invited to manage ${invite.clubName}`,
    invitation: `${invite.inviterName} invited you to manage ${invite.clubName} on Splash Manager.`,
    about: "Splash Manager helps swim clubs run memberships, check-ins and guest passes.",
    instruction: "Sign in with this email address:"
  });

export const buildTeamInviteEmail = (invite: TeamInvitation): Mail =>
  buildInviteEmail({
    to: invite.email,
    name: invite.name,
    subject: "You're invited to the Venderly team",
    invitation: `${invite.inviterName} invited you to be a Venderly admin on Splash Manager.`,
    about: "Venderly admins create clubs, connect them to GoHighLevel and can read registrations for every club.",
    instruction: "Sign in with this email address. You will create a password the first time:"
  });

/** Reports failure instead of throwing, because the account already exists by now. */
const sendInvite = async (staffId: string, buildEmail: () => Mail): Promise<boolean> => {
  try {
    await sendMail(buildEmail());
    return true;
  } catch (error) {
    // SES error messages can contain email addresses, so log only the error type.
    const reason =
      error instanceof MailerConfigError ? error.message : error instanceof Error ? error.name : "Unknown error";
    logger.error("Admin invite email failed", { staffId, reason });
    return false;
  }
};

export const sendAdminInvite = (invite: AdminInvite): Promise<boolean> =>
  sendInvite(invite.staffId, () => buildAdminInviteEmail(invite));

export const sendTeamInvite = (invite: TeamInvitation): Promise<boolean> =>
  sendInvite(invite.staffId, () => buildTeamInviteEmail(invite));
