import type { RequestHandler } from "express";
import { z } from "zod";
import { buildLinkAddress, createLinkToken } from "../lib/householdLinks";
import { HttpError } from "../middleware/errorHandler";
import type { StaffResponse } from "../middleware/jwtAuth";
import { getLinkToken, replaceHouseholdLink } from "../services/householdLinks";

const paramsSchema = z.object({ membershipId: z.string().min(1) });

const toAddress = (token: string): string => {
  const address = buildLinkAddress(token);
  if (address) return address;
  throw new HttpError(
    503,
    "MEMBER_SITE_NOT_CONFIGURED",
    "This server does not know the address of the member site. Ask Venderly to set it."
  );
};

export const getSiteLink: RequestHandler = async (req, res, next) => {
  try {
    const { clubId } = (res as StaffResponse).locals.staff;
    const { membershipId } = paramsSchema.parse(req.params);
    res.json({ status: "ok", data: { url: toAddress(await getLinkToken({ clubId, membershipId })) } });
  } catch (error) {
    next(error);
  }
};

export const replaceSiteLink: RequestHandler = async (req, res, next) => {
  try {
    const { clubId, id: staffId } = (res as StaffResponse).locals.staff;
    const { membershipId } = paramsSchema.parse(req.params);
    // Checked first, so the old link is not switched off when the new one could not be shown.
    toAddress(createLinkToken());
    res.json({ status: "ok", data: { url: toAddress(await replaceHouseholdLink({ clubId, membershipId }, staffId)) } });
  } catch (error) {
    next(error);
  }
};
