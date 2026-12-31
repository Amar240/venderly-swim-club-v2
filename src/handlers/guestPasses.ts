import type { RequestHandler } from "express";
import { z } from "zod";
import type { StaffResponse } from "../middleware/jwtAuth";
import { grantGuestPasses, voidGuestPass } from "../services/guestPasses";

const MAX_PER_GRANT = 20;

const noteSchema = z
  .string({ required_error: "Enter a note that says why" })
  .trim()
  .min(1, "Enter a note that says why")
  .max(300, "Keep the note to 300 characters");
const passCountSchema = z.number().int().min(0).max(MAX_PER_GRANT, `Add at most ${MAX_PER_GRANT} passes at once`);

const membershipParamsSchema = z.object({ membershipId: z.string().min(1) });
const guestPassParamsSchema = z.object({ id: z.string().min(1) });
const grantSchema = z
  .object({ adults: passCountSchema, children: passCountSchema, note: noteSchema })
  .refine(({ adults, children }) => adults + children >= 1, "Add at least one pass")
  .refine(({ adults, children }) => adults + children <= MAX_PER_GRANT, `Add at most ${MAX_PER_GRANT} passes at once`);
const voidSchema = z.object({ note: noteSchema });

export const grantPasses: RequestHandler = async (req, res, next) => {
  try {
    const { clubId, id: staffId } = (res as StaffResponse).locals.staff;
    const { membershipId } = membershipParamsSchema.parse(req.params);
    const guestPasses = await grantGuestPasses({ clubId, staffId }, membershipId, grantSchema.parse(req.body));
    res.status(201).json({ status: "ok", data: { guestPasses } });
  } catch (error) {
    next(error);
  }
};

export const voidPass: RequestHandler = async (req, res, next) => {
  try {
    const { clubId, id: staffId } = (res as StaffResponse).locals.staff;
    const { id } = guestPassParamsSchema.parse(req.params);
    const guestPasses = await voidGuestPass({ clubId, staffId }, id, voidSchema.parse(req.body).note);
    res.json({ status: "ok", data: { guestPasses } });
  } catch (error) {
    next(error);
  }
};
