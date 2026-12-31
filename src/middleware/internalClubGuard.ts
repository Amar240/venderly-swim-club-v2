import type { RequestHandler } from "express";
import { prisma } from "../lib/prisma";
import { HttpError } from "./errorHandler";
import type { StaffResponse } from "./jwtAuth";

/** Venderly's own staff change on the Team page only. There every change is recorded. */
export const blockInternalClubStaffChanges: RequestHandler = async (req, res, next) => {
  try {
    if (req.method !== "GET") {
      const { clubId } = (res as StaffResponse).locals.staff;
      const club = await prisma.club.findUnique({ where: { id: clubId }, select: { isInternal: true } });
      if (club?.isInternal) {
        throw new HttpError(403, "USE_TEAM_PAGE", "Venderly staff can only be changed on the Team page");
      }
    }
  } catch (error) {
    next(error);
    return;
  }

  next();
};
