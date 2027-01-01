import type { RequestHandler, Response } from "express";
import { readLinkToken } from "../lib/householdLinks";
import { getClientIp, limitFailures } from "../lib/signInLimits";
import { findHouseholdByToken, type HouseholdKey } from "../services/householdLinks";
import { HttpError } from "./errorHandler";

export type MemberResponse<TBody = unknown> = Response<TBody, { household: HouseholdKey }>;

const tooManyFailures = (): HttpError =>
  new HttpError(429, "TOO_MANY_ATTEMPTS", "Too many links were not recognized. Wait 15 minutes, then open your link again.");

export const noStore: RequestHandler = (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
};

/** Lets a family in by the token of its private link. Everything after this may use only `locals.household`. */
export const memberAuth: RequestHandler = async (req, res, next) => {
  try {
    const token = readLinkToken(req.header("Authorization"));
    const household = await limitFailures([{ scope: "member_link.ip", key: getClientIp(req) }], tooManyFailures, async () =>
      token ? findHouseholdByToken(token) : null
    );
    // One answer for every kind of miss, so nobody can learn that a link once worked or whose it was.
    if (!household) {
      throw new HttpError(401, "INVALID_MEMBER_LINK", "This link does not work. Ask the club office for your current link.");
    }
    (res as MemberResponse).locals.household = household;
  } catch (error) {
    next(error);
    return;
  }

  next();
};
