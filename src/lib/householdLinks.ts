import { createHash, randomBytes } from "node:crypto";

const PREFIX = "SMH1.";
const RANDOM_BYTES = 32;
const TOKEN_PATTERN = /^SMH1\.[A-Za-z0-9_-]{43}$/;

export const createLinkToken = (): string => `${PREFIX}${randomBytes(RANDOM_BYTES).toString("base64url")}`;

/** Links are looked up by this, so the table never holds a token that could be used. */
export const hashLinkToken = (token: string): string => createHash("sha256").update(token).digest("hex");

/** The token in an Authorization header, or null when it holds none that could be ours. */
export const readLinkToken = (authorization: string | undefined): string | null => {
  const [, token] = /^Bearer (\S+)$/.exec(authorization ?? "") ?? [];
  return token !== undefined && TOKEN_PATTERN.test(token) ? token : null;
};

/** Where a family opens the link, or null when this server does not know its own member site. */
export const buildLinkAddress = (token: string): string | null => {
  const site = process.env.MEMBER_SITE_URL?.trim() || process.env.DASHBOARD_URL?.trim();
  if (!site || !URL.canParse(site)) return null;
  // After the #, because browsers never send that part to a server.
  return `${site.replace(/\/+$/, "")}/my-graylyn#${token}`;
};
