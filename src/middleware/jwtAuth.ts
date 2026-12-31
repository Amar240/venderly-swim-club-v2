import type { NextFunction, RequestHandler, Response } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { isDemoActive, isDemoStaffEmail } from "../lib/demoAccess";
import { HttpError } from "./errorHandler";
import type { AuthenticatedStaff, JwtPayload } from "../types";

const jwtPayloadSchema = z.object({
  sub: z.string().min(1),
  clubId: z.string().min(1),
  email: z.string().email(),
  role: z.enum(["STAFF", "ADMIN"]),
  demoAdmin: z.literal(true).optional(),
  platformAdmin: z.literal(true).optional(),
  // Tokens issued before this claim existed all came from a PIN.
  amr: z.enum(["pin", "email_code", "password+email_code"]).default("pin"),
  // Password setup and challenge tokens carry a purpose. They are never sessions.
  purpose: z.never().optional()
});

export interface StaffLocals {
  staff: AuthenticatedStaff;
}

export type StaffResponse<TBody = unknown> = Response<TBody, StaffLocals>;

const invalidToken = (): HttpError => new HttpError(401, "INVALID_AUTH_TOKEN", "Invalid bearer token");

/**
 * False once a Venderly admin was removed. Someone removed and invited again has no password yet,
 * so a session from before that stays ended too.
 */
const isActivePlatformAdmin = async (staffId: string): Promise<boolean> => {
  const staff = await prisma.staff.findUnique({
    where: { id: staffId },
    select: { isActive: true, isPlatformAdmin: true, accountPasswordHash: true, club: { select: { isActive: true } } }
  });
  return Boolean(staff?.isActive && staff.isPlatformAdmin && staff.accountPasswordHash && staff.club.isActive);
};

/** A token can outlive what it was given for, so the database decides. */
const continueWhile = async (isStillValid: () => Promise<boolean>, next: NextFunction): Promise<void> => {
  let error: unknown;
  try {
    if (!(await isStillValid())) error = invalidToken();
  } catch (caught) {
    error = caught;
  }

  if (error) next(error);
  else next();
};

export const jwtAuth: RequestHandler = (req, res, next) => {
  const staffResponse = res as StaffResponse;
  const jwtSecret = process.env.JWT_SECRET;

  if (!jwtSecret) {
    next(new HttpError(500, "JWT_SECRET_NOT_CONFIGURED", "JWT secret is not configured"));
    return;
  }

  const authorization = req.header("Authorization");

  if (!authorization?.startsWith("Bearer ")) {
    next(new HttpError(401, "MISSING_AUTH_TOKEN", "Missing bearer token"));
    return;
  }

  const token = authorization.slice("Bearer ".length);
  let payload: JwtPayload;

  try {
    const decoded = jwt.verify(token, jwtSecret);
    payload = jwtPayloadSchema.parse(decoded) satisfies JwtPayload;
  } catch {
    next(invalidToken());
    return;
  }

  staffResponse.locals.staff = {
    id: payload.sub,
    clubId: payload.clubId,
    email: payload.email,
    role: payload.role,
    demoAdmin: payload.demoAdmin,
    platformAdmin: payload.platformAdmin,
    amr: payload.amr
  };

  if (payload.demoAdmin || isDemoStaffEmail(payload.email)) {
    void continueWhile(() => isDemoActive(payload.clubId), next);
    return;
  }

  if (payload.platformAdmin) {
    void continueWhile(() => isActivePlatformAdmin(payload.sub), next);
    return;
  }

  next();
};
