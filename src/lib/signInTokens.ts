import jwt from "jsonwebtoken";
import { z } from "zod";
import { HttpError } from "../middleware/errorHandler";

const LIFETIME_SECONDS = 10 * 60;

const setupTokenSchema = z.object({ sub: z.string().min(1), purpose: z.literal("password_setup") });
const challengeTokenSchema = z.object({
  sub: z.string().min(1),
  loginCodeId: z.string().min(1),
  purpose: z.literal("password_challenge")
});

const getJwtSecret = (): string => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new HttpError(500, "JWT_SECRET_NOT_CONFIGURED", "JWT secret is not configured");
  return secret;
};

const sign = (claims: z.infer<typeof setupTokenSchema> | z.infer<typeof challengeTokenSchema>): string =>
  jwt.sign(claims, getJwtSecret(), { expiresIn: LIFETIME_SECONDS });

const read = <T>(token: string, schema: z.ZodType<T>): T | null => {
  const secret = getJwtSecret();
  try {
    return schema.parse(jwt.verify(token, secret));
  } catch {
    return null;
  }
};

// These two tokens only continue a sign-in. jwtAuth rejects any token that has a purpose.
export const signSetupToken = (staffId: string): string => sign({ sub: staffId, purpose: "password_setup" });

export const readSetupToken = (token: string): { staffId: string } | null => {
  const claims = read(token, setupTokenSchema);
  return claims && { staffId: claims.sub };
};

export const signChallengeToken = (staffId: string, loginCodeId: string): string =>
  sign({ sub: staffId, loginCodeId, purpose: "password_challenge" });

export const readChallengeToken = (token: string): { staffId: string; loginCodeId: string } | null => {
  const claims = read(token, challengeTokenSchema);
  return claims && { staffId: claims.sub, loginCodeId: claims.loginCodeId };
};
