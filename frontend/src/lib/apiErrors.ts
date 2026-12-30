import axios from "axios";

export const getErrorCode = (error: unknown): string | undefined =>
  axios.isAxiosError<{ error?: { code?: string } }>(error) ? error.response?.data?.error?.code : undefined;

/** Says what went wrong and what to do next, for errors that do not belong to one field. */
export const describePlatformError = (error: unknown): string => {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  if (status === undefined) return "We couldn't reach Splash Manager. Check your connection and try again.";
  if (status === 403) return "Your account can no longer manage clubs. Sign out, then sign in again.";
  if (status === 404) return "We couldn't find that club or admin. Reload the page and try again.";
  if (status === 429) return "This invite was already resent 3 times in the last hour. Try again later.";
  return "Something went wrong on our side. Wait a moment, then try again.";
};
