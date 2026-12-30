import { logger } from "./logger";
import { MailerConfigError, sendMail, type Mail } from "./mailer";

export type AdminInvite = {
  staffId: string;
  adminName: string;
  adminEmail: string;
  clubName: string;
  inviterName: string;
};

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

export const buildAdminInviteEmail = (invite: AdminInvite): Mail => {
  const loginUrl = getLoginUrl();
  const greeting = `Hi ${invite.adminName},`;
  const invitation = `${invite.inviterName} invited you to manage ${invite.clubName} on Splash Manager.`;
  const about = "Splash Manager helps swim clubs run memberships, check-ins and guest passes.";
  const instruction = "Sign in with this email address:";

  return {
    to: invite.adminEmail,
    subject: `You're invited to manage ${invite.clubName}`,
    text: [greeting, "", invitation, about, "", instruction, loginUrl].join("\n"),
    html: [
      `<p>${escapeHtml(greeting)}</p>`,
      `<p>${escapeHtml(invitation)}<br>${about}</p>`,
      `<p>${instruction}<br><a href="${escapeHtml(loginUrl)}">${escapeHtml(loginUrl)}</a></p>`
    ].join("\n")
  };
};

/** Reports failure instead of throwing, because the club and admin already exist by now. */
export const sendAdminInvite = async (invite: AdminInvite): Promise<boolean> => {
  try {
    await sendMail(buildAdminInviteEmail(invite));
    return true;
  } catch (error) {
    // SES error messages can contain email addresses, so log only the error type.
    const reason =
      error instanceof MailerConfigError ? error.message : error instanceof Error ? error.name : "Unknown error";
    logger.error("Admin invite email failed", { staffId: invite.staffId, reason });
    return false;
  }
};
