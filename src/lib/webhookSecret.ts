import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const createWebhookSecret = (): string => randomBytes(32).toString("base64url");

// A plain hash is enough here: the secret is 32 random bytes, so nobody can guess their way back to it.
export const hashWebhookSecret = (secret: string): string => createHash("sha256").update(secret).digest("hex");

/** False when either side is missing. Takes the same time wherever the two hashes differ. */
export const webhookSecretMatches = (
  secret: string | undefined,
  secretHash: string | null | undefined
): boolean => {
  if (!secret || !secretHash) return false;
  const actual = Buffer.from(hashWebhookSecret(secret), "hex");
  const expected = Buffer.from(secretHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
};
