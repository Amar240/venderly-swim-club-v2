import type { RequestHandler } from "express";
import { z } from "zod";
import { nameHousehold } from "../lib/guestGroups";
import { getEntryRefusal, getMemberKind, usesSinglePasses } from "../lib/household";
import { readPassCode } from "../lib/passCodes";
import { isIntegrationKeyUsable } from "../lib/secretBox";
import { limitFailures } from "../lib/signInLimits";
import { HttpError } from "../middleware/errorHandler";
import type { StaffResponse } from "../middleware/jwtAuth";
import { countAvailableGuestPasses } from "../services/guestPasses";
import { findHouseholdByCode, listHouseholdPasses, replacePass } from "../services/personPasses";

const membershipParamsSchema = z.object({ membershipId: z.string().min(1) });
const personParamsSchema = z.object({ personId: z.string().min(1) });

const CODE_MESSAGE = "Scan a pass, or enter its code";
const lookupSchema = z.object({
  code: z
    .string({ required_error: CODE_MESSAGE, invalid_type_error: CODE_MESSAGE })
    .trim()
    .min(1, CODE_MESSAGE)
    .max(500, "This is too long to be a pass code")
});

const tooManyLookups = (): HttpError =>
  new HttpError(
    429,
    "TOO_MANY_ATTEMPTS",
    "Too many passes were not found. Search for the member by name, or wait 15 minutes and try again."
  );

/** For routes that answer with a way in, which no browser may keep. `purpose` completes "not set up for …". */
export const prepareSecretRoute = (purpose: string): RequestHandler => (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next(
    isIntegrationKeyUsable()
      ? undefined
      : new HttpError(
          503,
          "INTEGRATIONS_NOT_CONFIGURED",
          `This server is not set up for ${purpose} yet. Ask Venderly to set the encryption key.`
        )
  );
};

/** Runs before every pass route. */
export const preparePassRoute = prepareSecretRoute("passes");

export const listPasses: RequestHandler = async (req, res, next) => {
  try {
    const { clubId } = (res as StaffResponse).locals.staff;
    const { membershipId } = membershipParamsSchema.parse(req.params);
    res.json({ status: "ok", data: await listHouseholdPasses(clubId, membershipId) });
  } catch (error) {
    next(error);
  }
};

export const replacePersonPass: RequestHandler = async (req, res, next) => {
  try {
    const { clubId, id: staffId } = (res as StaffResponse).locals.staff;
    const { personId } = personParamsSchema.parse(req.params);
    res.json({ status: "ok", data: await replacePass({ clubId, staffId }, personId) });
  } catch (error) {
    next(error);
  }
};

/** What the gate needs to know about the household whose pass was scanned. */
export const lookUpPass: RequestHandler = async (req, res, next) => {
  try {
    const { clubId, id: staffId } = (res as StaffResponse).locals.staff;
    const code = readPassCode(lookupSchema.parse(req.body).code);
    const found = await limitFailures([{ scope: "pass_lookup.staff", key: staffId }], tooManyLookups, async () =>
      code ? findHouseholdByCode(clubId, code) : null
    );
    // One answer for every kind of miss, so nobody can learn that a code belongs to another club.
    if (!found) throw new HttpError(404, "PASS_NOT_FOUND", "This pass was not found");

    const { membership, personId } = found;
    const refusal = getEntryRefusal(membership);
    res.json({
      status: "ok",
      data: {
        membershipId: membership.id,
        name: nameHousehold(membership.persons),
        canEnter: refusal === null,
        refusal,
        personId,
        // Null for a household whose passes are not adult or child passes.
        guestPasses: usesSinglePasses(membership.source)
          ? await countAvailableGuestPasses({ clubId, membershipId: membership.id })
          : null,
        people: membership.persons.map((person) => ({
          id: person.id,
          firstName: person.firstName,
          lastName: person.lastName,
          kind: getMemberKind({ ...person, source: membership.source }),
          isInPool: person.checkinEvents.length > 0
        }))
      }
    });
  } catch (error) {
    next(error);
  }
};
