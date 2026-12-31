import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { logger } from "./logger";

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const KEY_VERSION = 1;

export type SecretOwner = { clubId: string; provider: string };
export type SealedSecret = { ciphertext: string; iv: string; authTag: string; keyVersion: number };

/** INTEGRATION_ENCRYPTION_KEY is missing, or is not 32 bytes in base64. */
export class IntegrationKeyError extends Error {}

const readKey = (): Buffer | null => {
  const encoded = process.env.INTEGRATION_ENCRYPTION_KEY?.trim();
  if (!encoded) return null;
  const key = Buffer.from(encoded, "base64");
  // Node skips characters that are not base64, so a damaged key could still decode to 32 bytes.
  return key.length === KEY_BYTES && key.toString("base64") === encoded ? key : null;
};

const requireKey = (): Buffer => {
  const key = readKey();
  if (!key) throw new IntegrationKeyError("INTEGRATION_ENCRYPTION_KEY must be 32 bytes in base64");
  return key;
};

export const isIntegrationKeyUsable = (): boolean => readKey() !== null;

export const warnIfIntegrationKeyIsNotUsable = (): void => {
  if (isIntegrationKeyUsable()) return;
  logger.warn(
    "INTEGRATION_ENCRYPTION_KEY is missing or is not 32 bytes in base64. Clubs cannot be connected to GoHighLevel's API."
  );
};

// Sealed in with the secret, so a row copied to another club or provider cannot be opened.
const ownerData = ({ clubId, provider }: SecretOwner): Buffer => Buffer.from(JSON.stringify([clubId, provider]));

export const sealSecret = (secret: string, owner: SecretOwner): SealedSecret => {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, requireKey(), iv, { authTagLength: AUTH_TAG_BYTES }).setAAD(ownerData(owner));
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyVersion: KEY_VERSION
  };
};

/** Throws when the secret was changed, belongs to another owner or was sealed with another key. */
export const openSecret = (sealed: SealedSecret, owner: SecretOwner): string => {
  const key = requireKey();
  if (sealed.keyVersion !== KEY_VERSION) throw new Error("The secret was sealed with an unknown key version");
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(sealed.iv, "base64"), {
    authTagLength: AUTH_TAG_BYTES
  })
    .setAAD(ownerData(owner))
    .setAuthTag(Buffer.from(sealed.authTag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(sealed.ciphertext, "base64")), decipher.final()]).toString("utf8");
};
