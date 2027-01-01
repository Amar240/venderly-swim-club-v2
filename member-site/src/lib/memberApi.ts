export const MEMBER_API = "/api/v1/member";

export const withToken = (token: string) => ({ Authorization: `Bearer ${token}` });

type ApiFailure = { response?: { status?: number; data?: { error?: { message?: unknown } } } };

const readResponse = (error: unknown) => (error as ApiFailure | null | undefined)?.response;

/** The member API answers 401 only when the household's link does not work. */
export const isLinkRefused = (error: unknown) => readResponse(error)?.status === 401;

/** What the member API said went wrong, or `fallback` when it gave no answer a family can use. */
export function memberErrorMessage(error: unknown, fallback: string): string {
  const response = readResponse(error);
  const message = response?.data?.error?.message;
  // The message of a 401 is about the link, and the message of a 500 says nothing useful.
  const usable = response?.status !== 401 && response?.status !== 500;
  return usable && typeof message === "string" && message ? message : fallback;
}
