import axios from "axios";

export const getErrorCode = (error: unknown): string | undefined =>
  axios.isAxiosError<{ error?: { code?: string } }>(error) ? error.response?.data?.error?.code : undefined;

const UNREACHABLE = "We couldn't reach Splash Manager. Check your connection and try again.";
const SERVER_PROBLEM = "Something went wrong on our side. Wait a moment, then try again.";

/** Says what went wrong and what to do next, for errors that do not belong to one field. */
export const describePlatformError = (error: unknown): string => {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  if (status === undefined) return UNREACHABLE;
  if (status === 403) return "Your account can no longer manage clubs. Sign out, then sign in again.";
  if (getErrorCode(error) === "REGISTRATION_EVENT_NOT_FOUND") {
    return "It may have been deleted. Close this and reload the page.";
  }
  if (status === 404) return "We couldn't find that club or admin. Reload the page and try again.";
  if (status === 429) return "This invite was already resent 3 times in the last hour. Try again later.";
  return SERVER_PROBLEM;
};

export const describePricingError = (error: unknown): string => {
  if (!axios.isAxiosError<{ error?: { message?: string } }>(error) || !error.response) return UNREACHABLE;
  const { status, data } = error.response;
  if (status === 400 && data?.error?.message) return data.error.message;
  if (status === 403) return "Only a club admin can see or change pricing. Ask a club admin to do this.";
  return SERVER_PROBLEM;
};
