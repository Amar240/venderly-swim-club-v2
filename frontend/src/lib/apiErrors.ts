import axios from "axios";

export const getErrorCode = (error: unknown): string | undefined =>
  axios.isAxiosError<{ error?: { code?: string } }>(error) ? error.response?.data?.error?.code : undefined;

const UNREACHABLE = "We couldn't reach Splash Manager. Check your connection and try again.";
const SERVER_PROBLEM = "Something went wrong on our side. Wait a moment, then try again.";

const GHL_TOKEN_ERRORS: Record<string, string> = {
  INTEGRATIONS_NOT_CONFIGURED: "This server is not set up to store API tokens yet. Ask a developer to set the encryption key.",
  GHL_TOKEN_NOT_SET: "This club no longer has an API token. Reload the page, then set one.",
  GHL_LOCATION_NOT_SET: "This club has no location ID. Set the location ID, then try again.",
  GHL_TOKEN_UNREADABLE: "The saved token can no longer be read. Replace the token, then try again.",
  GHL_TOKEN_CHANGED: "The token was changed during the test. Test the connection again.",
  GHL_TOKEN_REFUSED: "GoHighLevel refused the token. Close this, then test the connection to see why.",
  GHL_SCOPE_MISSING:
    "The token cannot read payments. Add the scope payments/transactions.readonly to the Private Integration in GoHighLevel, then try again.",
  GHL_UNAVAILABLE: "GoHighLevel did not give a usable answer. Check the location ID, wait a moment, then try again.",
  LIVE_PAYMENTS_PRESENT: "This contact has live payments. Samples can only be taken from a test contact."
};

/** Says what went wrong and what to do next, for errors that do not belong to one field. */
export const describePlatformError = (error: unknown): string => {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  if (status === undefined) return UNREACHABLE;
  if (status === 403) return "Your account can no longer manage clubs. Sign out, then sign in again.";
  if (getErrorCode(error) === "CONTACT_EMAIL_NOT_SET") return "Set the club's contact email first, then try again.";
  if (status === 400 && getErrorCode(error) === "VALIDATION_ERROR") return "Check what you entered, then try again.";
  const ghlTokenError = GHL_TOKEN_ERRORS[getErrorCode(error) ?? ""];
  if (ghlTokenError) return ghlTokenError;
  if (getErrorCode(error) === "REGISTRATION_EVENT_NOT_FOUND") {
    return "It may have been deleted. Close this and reload the page.";
  }
  if (getErrorCode(error) === "REGISTRATION_ALREADY_PROCESSED") {
    return "This registration was already processed. Nothing was changed.";
  }
  if (status === 404) return "We couldn't find that club or admin. Reload the page and try again.";
  if (status === 429) return "This invite was already resent 3 times in the last hour. Try again later.";
  return SERVER_PROBLEM;
};

/** The server's own sentence, for refusals it words for the person reading them. */
const getServerMessage = (error: unknown): string | undefined =>
  axios.isAxiosError<{ error?: { message?: string } }>(error) ? error.response?.data?.error?.message : undefined;

/** Says why the Venderly team could not be loaded or changed, and what to do next. */
export const describeTeamError = (error: unknown): string => {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  // Only the server knows which club uses an email, or which limit was reached.
  if (status === 409 || status === 429) return getServerMessage(error) ?? SERVER_PROBLEM;
  if (status === 404) return "This person is no longer on the team. Close this to see the latest list.";
  if (status === 403) return "Your account can no longer manage the team. Sign out, then sign in again.";
  return describePlatformError(error);
};

/** Says why a club admin was not removed, and what to do next. */
export const describeRemoveAdminError = (error: unknown): string =>
  (["ADMIN_ALREADY_SWITCHED_OFF", "USE_TEAM_PAGE"].includes(getErrorCode(error) ?? "") && getServerMessage(error)) ||
  describePlatformError(error);

const getStatus = (error: unknown): number | undefined =>
  axios.isAxiosError(error) ? error.response?.status : undefined;

/** Says why a club admin page did not load or save, and what to do next. */
export const describeAdminError = (error: unknown): string => {
  const status = getStatus(error);
  if (status === undefined) return UNREACHABLE;
  if (getErrorCode(error) === "DEMO_FEATURE_UNAVAILABLE") return "This page is not part of the demo.";
  if (status === 403) return "Only a club admin can use this page. Ask a club admin to do this.";
  if (status === 404) return "This page is not available for your club yet. Contact Venderly to have it turned on.";
  return SERVER_PROBLEM;
};

/** Trying again cannot help someone who may not use the page, or a page that is not there. */
export const canRetryAdminError = (error: unknown): boolean => ![403, 404].includes(getStatus(error) ?? 0);

export const describeStaffError = (error: unknown): string => {
  switch (getErrorCode(error)) {
    case "LAST_ADMIN":
      return "Cannot change the only active admin.";
    case "PIN_TAKEN":
      return "That PIN is already assigned to an active staff member.";
    case "EMAIL_TAKEN":
      return "That email is already assigned to another staff member.";
    case "STAFF_NOT_FOUND":
      return "We couldn't find that staff member. Reload the page and try again.";
    case "VALIDATION_ERROR":
      return "Check the name, email and PIN, then try again.";
    default:
      return describeAdminError(error);
  }
};

const ACCEPT_PAYMENT_ERRORS: Record<string, string> = {
  PAYMENT_NOT_ACCEPTABLE: "There is no longer a payment to accept here. Close this and reload the page.",
  PAYMENT_NOT_FOUND: "GoHighLevel no longer shows this payment, so nothing was changed. Ask Venderly to help.",
  PAYMENT_REFUNDED: "This payment was refunded, so nothing was changed. Untick the box to settle without it.",
  PAYMENT_NOT_SUCCEEDED: "This payment did not go through, so nothing was changed. Untick the box to settle without it.",
  PAYMENT_WRONG_MODE: "This is a test payment, or a live one where only test payments count. Nothing was changed. Ask Venderly to help.",
  PAYMENT_CHANGED: "The amount of this payment has changed, so nothing was changed here. Ask Venderly to help.",
  PAYMENT_ALREADY_USED: "This payment already belongs to another household, so nothing was changed. Ask Venderly to help.",
  GHL_NOT_CONNECTED: "GoHighLevel is not connected for this club, so nothing was changed. Ask Venderly to connect it.",
  GHL_TOKEN_REFUSED: "GoHighLevel refused the connection, so nothing was changed. Ask Venderly to help.",
  GHL_UNAVAILABLE: "GoHighLevel could not be reached, so nothing was changed. Wait a moment, then try again."
};

export const describeSettleError = (error: unknown): string => {
  const acceptError = ACCEPT_PAYMENT_ERRORS[getErrorCode(error) ?? ""];
  if (acceptError) return acceptError;
  switch (getErrorCode(error)) {
    case "REGISTRATION_ALREADY_SETTLED":
      return "This registration was already settled. Nothing was changed.";
    case "MEMBERSHIP_NOT_FOUND":
      return "We couldn't find that registration. Reload the page and try again.";
    case "VALIDATION_ERROR":
      return "Write a note of 1 to 500 characters, then try again.";
    default:
      return describeAdminError(error);
  }
};

export const describePricingError = (error: unknown): string => {
  if (!axios.isAxiosError<{ error?: { message?: string } }>(error) || !error.response) return UNREACHABLE;
  const { status, data } = error.response;
  if (status === 400 && data?.error?.message) return data.error.message;
  if (status === 403) return "Only a club admin can see or change pricing. Ask a club admin to do this.";
  return describeAdminError(error);
};

/** Says why a pass could not be shown, replaced or used at the gate, and what to do next. */
export const describePassError = (error: unknown): string => {
  if (getStatus(error) === undefined) return UNREACHABLE;
  switch (getErrorCode(error)) {
    case "PASS_NOT_FOUND":
      return "We don't recognize this pass. It may have been replaced. Search for the member by name instead.";
    case "TOO_MANY_ATTEMPTS":
      return "Too many passes were not recognized. Search for the member by name, or wait 15 minutes and try again.";
    case "INTEGRATIONS_NOT_CONFIGURED":
      return "Passes are not set up on this server yet. Ask Venderly to turn them on.";
    case "PASS_UNREADABLE":
      return "The saved passes can no longer be read. Ask Venderly to help.";
    case "PERSON_NOT_FOUND":
    case "MEMBERSHIP_NOT_FOUND":
      return "This person or household is no longer here. Close this and search for them by name.";
    case "ADMIN_REQUIRED":
      return "Only a club admin can see passes. Ask a club admin to do this.";
    default:
      return SERVER_PROBLEM;
  }
};

/** Says why the people ticked at the gate were not checked in. Nobody is checked in when one of them cannot be. */
export const describeCheckinError = (error: unknown): string => {
  const message = axios.isAxiosError<{ error?: { message?: string } }>(error)
    ? error.response?.data?.error?.message
    : undefined;
  switch (getErrorCode(error)) {
    case "ALREADY_CHECKED_IN":
      return `${message}. Nobody was checked in. Check who is ticked, then try again.`;
    case "MEMBERSHIP_NOT_ACTIVE":
      return "This membership is no longer active, so nobody was checked in. Send them to the office.";
    case "GUESTS_NEED_MEMBER":
      return "Guests come in with a member. Check a family member in first.";
    case "INSUFFICIENT_GUEST_PASSES":
      return `${message} Nobody was checked in. Change the number of guests, then try again.`;
    case "MEMBERSHIP_AT_CAPACITY":
      return "This household already has as many people in the pool as it may, so nobody was checked in.";
    default:
      return describePassError(error);
  }
};

/** Says why guest passes could not be added or voided, and what to do next. */
export const describeGuestPassError = (error: unknown): string => {
  if (getStatus(error) === undefined) return UNREACHABLE;
  switch (getErrorCode(error)) {
    case "GUEST_PASS_NOT_AVAILABLE":
      return "This pass was already used or voided. Close this to see the latest passes.";
    case "GUEST_PASS_NOT_FOUND":
    case "MEMBERSHIP_NOT_FOUND":
      return "This pass or household is no longer here. Close this and search for the household again.";
    case "ADMIN_REQUIRED":
      return "Only a club admin can add or void guest passes. Ask a club admin to do this.";
    default:
      return SERVER_PROBLEM;
  }
};

/** Says why a household's member site link could not be copied or replaced, and what to do next. */
export const describeSiteLinkError = (error: unknown): string => {
  if (getStatus(error) === undefined) return UNREACHABLE;
  switch (getErrorCode(error)) {
    case "INTEGRATIONS_NOT_CONFIGURED":
    case "MEMBER_SITE_NOT_CONFIGURED":
      return "Member site links are not set up on this server yet. Ask Venderly to turn them on.";
    case "HOUSEHOLD_LINK_UNREADABLE":
      return "The saved link can no longer be read. Replace the link, then send the family the new one.";
    case "MEMBERSHIP_NOT_FOUND":
      return "This household is no longer here. Close this and search for the household again.";
    case "ADMIN_REQUIRED":
      return "Only a club admin can copy or replace this link. Ask a club admin to do this.";
    default:
      return SERVER_PROBLEM;
  }
};

/** Says why the welcome email was not sent again, and what to do next. */
export const describeWelcomeEmailError = (error: unknown): string => {
  if (getStatus(error) === undefined) return UNREACHABLE;
  switch (getErrorCode(error)) {
    case "WELCOME_EMAIL_BEING_SENT":
      return "This email is being sent now. Wait a minute, then reload the page.";
    case "MEMBERSHIP_NOT_ACTIVE":
      return "This membership is not active, so nothing was sent. Confirm the payment first.";
    case "MEMBERSHIP_NOT_FOUND":
      return "This household is no longer here. Close this and search for the household again.";
    case "ADMIN_REQUIRED":
      return "Only a club admin can send this email. Ask a club admin to do this.";
    default:
      return SERVER_PROBLEM;
  }
};
