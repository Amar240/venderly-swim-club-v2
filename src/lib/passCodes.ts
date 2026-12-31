import { createHash, randomBytes } from "node:crypto";

const PREFIX = "SM1.";
const RANDOM_BYTES = 24;
const CODE_PATTERN = /^SM1\.[A-Za-z0-9_-]{32}$/;

export const createPassCode = (): string => `${PREFIX}${randomBytes(RANDOM_BYTES).toString("base64url")}`;

/** Passes are looked up by this, so the table never holds a code that could be used. */
export const hashPassCode = (code: string): string => createHash("sha256").update(code).digest("hex");

/** The code in scanned, typed or pasted text, or null when the text is not a pass code. */
export const readPassCode = (text: string): string | null => {
  const code = text.trim();
  return CODE_PATTERN.test(code) ? code : null;
};
