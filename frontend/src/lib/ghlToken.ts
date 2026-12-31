import type { GhlCheckResult } from "./api";

/** Says what is wrong with a token before it is sent, or null when it can be saved. The server checks the same. */
export const findTokenProblem = (token: string): string | null => {
  if (!token) return "Paste the token.";
  if (!/^[\x21-\x7e]*$/.test(token)) {
    return "The token cannot contain spaces or special characters. Copy it again from GoHighLevel.";
  }
  if (token.length < 20) return "This token is too short. Copy the whole token from GoHighLevel.";
  if (token.length > 300) return "This token is too long. Copy only the token from GoHighLevel.";
  return null;
};

/** The result of one part of the connection test, and how to fix it when it did not work. */
export const describeGhlCheck = (result: GhlCheckResult, scope: string): { label: string; fix: string | null } => {
  switch (result) {
    case "ok":
      return { label: "Yes", fix: null };
    case "missing_scope":
      return { label: "No", fix: `Add the scope ${scope} to the Private Integration in GoHighLevel, then test again.` };
    case "unauthorized":
      return {
        label: "No",
        fix: `GoHighLevel refused the token. Check that the Private Integration still exists and has the scope ${scope}, then test again or replace the token.`
      };
    case "unavailable":
      return {
        label: "Not checked",
        fix: "GoHighLevel did not give a usable answer. Check the location ID, wait a moment, then test again."
      };
  }
};
