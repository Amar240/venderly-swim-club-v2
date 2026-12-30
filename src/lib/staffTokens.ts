import jwt from "jsonwebtoken";
import type { Prisma, StaffRole } from "@prisma/client";
import { HttpError } from "../middleware/errorHandler";
import type { AuthMethod } from "../types";

/** The club details every sign-in response carries, so the app can show whose club it is. */
export const sessionClubSelect = { id: true, name: true, slug: true, isInternal: true } satisfies Prisma.ClubSelect;

type TokenStaff = {
  id: string;
  clubId: string;
  email: string;
  role: StaffRole;
};

export const signStaffToken = (
  staff: TokenStaff,
  options: {
    amr?: AuthMethod;
    demoAdmin?: boolean;
    platformAdmin?: boolean;
    expiresAt?: Date;
    maxLifetimeSeconds?: number;
  } = {}
): { token: string; expiresAt: Date } => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new HttpError(500, "JWT_SECRET_NOT_CONFIGURED", "JWT secret is not configured");

  const amr = options.amr ?? "pin";
  // Platform access needs both factors, and demo sessions never carry it, whatever the caller passes.
  const platformAdmin = options.platformAdmin && !options.demoAdmin && amr === "password+email_code";
  const nowSeconds = Math.floor(Date.now() / 1000);
  const maxLifetimeSeconds = options.maxLifetimeSeconds ?? 8 * 60 * 60;
  const requestedExpirySeconds = options.expiresAt
    ? Math.floor(options.expiresAt.getTime() / 1000)
    : nowSeconds + maxLifetimeSeconds;
  const expirySeconds = Math.min(nowSeconds + maxLifetimeSeconds, requestedExpirySeconds);

  if (expirySeconds <= nowSeconds) {
    throw new HttpError(404, "DEMO_NOT_FOUND", "Demo club was not found or has expired");
  }

  const token = jwt.sign(
    {
      sub: staff.id,
      clubId: staff.clubId,
      email: staff.email,
      role: staff.role,
      amr,
      ...(options.demoAdmin ? { demoAdmin: true } : {}),
      ...(platformAdmin ? { platformAdmin: true } : {})
    },
    secret,
    { expiresIn: expirySeconds - nowSeconds }
  );

  return { token, expiresAt: new Date(expirySeconds * 1000) };
};
