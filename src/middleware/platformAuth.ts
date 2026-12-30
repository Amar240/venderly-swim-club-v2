import type { RequestHandler } from "express";
import { prisma } from "../lib/prisma";
import { HttpError } from "./errorHandler";
import type { StaffResponse } from "./jwtAuth";

// One error for every failed check, so callers cannot tell which one failed.
const platformAdminRequired = (): HttpError =>
  new HttpError(403, "PLATFORM_ADMIN_REQUIRED", "Platform admin access required");

export const platformAuth: RequestHandler = async (_req, res, next) => {
  try {
    const { staff } = (res as StaffResponse).locals;

    if (staff.platformAdmin !== true || staff.demoAdmin === true || staff.amr !== "password+email_code") {
      throw platformAdminRequired();
    }

    // The token can outlive a revoked flag by hours, so the database decides.
    const currentStaff = await prisma.staff.findUnique({
      where: { id: staff.id },
      select: { isActive: true, isPlatformAdmin: true, club: { select: { isActive: true } } }
    });

    if (!currentStaff?.isActive || !currentStaff.isPlatformAdmin || !currentStaff.club.isActive) {
      throw platformAdminRequired();
    }
  } catch (error) {
    next(error);
    return;
  }

  next();
};
