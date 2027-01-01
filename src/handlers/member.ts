import type { RequestHandler } from "express";
import { z } from "zod";
import { cleanPhoneNumber } from "../lib/phone";
import { HttpError } from "../middleware/errorHandler";
import type { MemberResponse } from "../middleware/memberAuth";
import { readMemberHousehold, updateHouseholdAddress, updateHouseholdMember } from "../services/memberHousehold";

const PHONE_MESSAGE = "Enter a 10-digit phone number, or leave it blank.";

const requiredText = (label: string, max: number) => {
  const message = `Enter ${label} of 1 to ${max} characters.`;
  return z.string({ required_error: message, invalid_type_error: message }).trim().min(1, message).max(max, message);
};

const personParamsSchema = z.object({ id: z.string().min(1) });
const memberChangeSchema = z.object({
  firstName: requiredText("a first name", 80),
  lastName: requiredText("a last name", 80),
  phone: z
    .string({ invalid_type_error: PHONE_MESSAGE })
    .trim()
    .regex(/^(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}$/, PHONE_MESSAGE)
    .optional()
});
const addressChangeSchema = z.object({
  street: requiredText("a street address", 160),
  city: requiredText("a city", 160),
  state: requiredText("a state", 160),
  postalCode: requiredText("a ZIP code", 160),
  country: requiredText("a country", 160)
});

/** Not in the usual envelope, because the member site reads these fields from the answer itself. */
export const getMemberHousehold: RequestHandler = async (_req, res, next) => {
  try {
    res.json(await readMemberHousehold((res as MemberResponse).locals.household));
  } catch (error) {
    next(error);
  }
};

export const patchHouseholdMember: RequestHandler = async (req, res, next) => {
  try {
    const { id } = personParamsSchema.parse(req.params);
    const { phone, ...names } = memberChangeSchema.parse(req.body);
    await updateHouseholdMember((res as MemberResponse).locals.household, id, {
      ...names,
      phone: cleanPhoneNumber(phone) ?? null
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
};

export const patchHouseholdAddress: RequestHandler = async (req, res, next) => {
  try {
    await updateHouseholdAddress((res as MemberResponse).locals.household, addressChangeSchema.parse(req.body));
    res.status(204).end();
  } catch (error) {
    next(error);
  }
};

export const refuseGuestPassPurchase: RequestHandler = (_req, _res, next) => {
  next(new HttpError(409, "GUEST_PASSES_NOT_OPEN", "Guest passes are not on sale yet."));
};
