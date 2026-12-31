import type { RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { type MembershipType, normalizeTypeName } from "../lib/pricing";
import { prisma } from "../lib/prisma";
import { getNewYorkDateTimeParts } from "../lib/timezone";
import type { StaffResponse } from "../middleware/jwtAuth";

const MAX_PRICE_CENTS = 1_000_000;
const MAX_MEMBERSHIP_TYPES = 8;

const wholeNumber = (min: number, max: number, message: string) =>
  z
    .number({ required_error: message, invalid_type_error: message })
    .refine((value) => Number.isInteger(value) && value >= min && value <= max, message);

const price = (name: string) =>
  wholeNumber(0, MAX_PRICE_CENTS, `${name} must be between $0 and $10,000, sent as a whole number of cents.`);

const typeNameMessage = "Each membership type needs a name of 1 to 80 characters.";
const trialMessage = "Each membership type must say whether it is a trial year, as true or false.";
const typeListMessage = `Send a list of 1 to ${MAX_MEMBERSHIP_TYPES} membership types.`;

const membershipTypes = z
  .array(
    z.object(
      {
        name: z
          .string({ required_error: typeNameMessage, invalid_type_error: typeNameMessage })
          .trim()
          .min(1, typeNameMessage)
          .max(80, typeNameMessage),
        bondCents: price("Each bond amount"),
        trial: z.boolean({ required_error: trialMessage, invalid_type_error: trialMessage })
      },
      { invalid_type_error: "Each membership type must have a name, a bond amount and a trial year setting." }
    ),
    { required_error: typeListMessage, invalid_type_error: typeListMessage }
  )
  .min(1, typeListMessage)
  .max(MAX_MEMBERSHIP_TYPES, typeListMessage)
  .refine(
    (types) => new Set(types.map(({ name }) => normalizeTypeName(name))).size === types.length,
    "Two membership types have the same name. Give each one its own name."
  );

/** `thisYear` is passed in because the allowed seasons move with the calendar. */
export const createPricingSchema = (thisYear: number) =>
  z.object(
    {
      seasonYear: wholeNumber(thisYear, thisYear + 2, `Season must be a year from ${thisYear} to ${thisYear + 2}.`),
      firstMemberCents: price("First member price"),
      additionalMemberCents: price("Additional member price"),
      maxAdults: wholeNumber(1, 6, "Most adults per household must be a whole number from 1 to 6."),
      maxChildren: wholeNumber(0, 12, "Most children per household must be a whole number from 0 to 12."),
      childMaxAge: wholeNumber(0, 25, "The oldest child age must be a whole number from 0 to 25."),
      membershipTypes,
      ownerNowCents: price("Part owner now price"),
      adultAsChildFeeCents: price("Fee for an adult listed as a child"),
      babysitterPriceCents: price("Babysitter price"),
      babysitterLimit: wholeNumber(0, 5, "Babysitters per household must be a whole number from 0 to 5."),
      guestPassAdultCents: price("Adult guest pass price"),
      guestPassChildCents: price("Child guest pass price")
    },
    { required_error: "Send the pricing settings.", invalid_type_error: "Send the pricing settings." }
  );

const pricingSelect = {
  seasonYear: true,
  firstMemberCents: true,
  additionalMemberCents: true,
  maxAdults: true,
  maxChildren: true,
  childMaxAge: true,
  membershipTypes: true,
  ownerNowCents: true,
  adultAsChildFeeCents: true,
  babysitterPriceCents: true,
  babysitterLimit: true,
  guestPassAdultCents: true,
  guestPassChildCents: true
} satisfies Prisma.ClubSettingsSelect;

/** The list is only ever written through createPricingSchema, or as [] by the migration. */
export const withMembershipTypes = <T extends { membershipTypes: Prisma.JsonValue }>(settings: T) => ({
  ...settings,
  membershipTypes: settings.membershipTypes as MembershipType[]
});

/** The saved prices with who saved them last, or null when the club has none yet. */
const readPricing = async (clubId: string) => {
  const settings = await prisma.clubSettings.findUnique({
    where: { clubId },
    select: { ...pricingSelect, updatedAt: true, updatedByStaffId: true }
  });
  if (!settings) return null;

  const { updatedByStaffId, ...pricing } = settings;
  const updatedBy = updatedByStaffId
    ? await prisma.staff.findFirst({ where: { id: updatedByStaffId, clubId }, select: { name: true } })
    : null;
  return { ...withMembershipTypes(pricing), updatedByName: updatedBy?.name ?? null };
};

export const getPricingSettings: RequestHandler = async (_req, res, next) => {
  try {
    const { clubId } = (res as StaffResponse).locals.staff;
    res.json({ status: "ok", data: await readPricing(clubId) });
  } catch (error) {
    next(error);
  }
};

export const savePricingSettings: RequestHandler = async (req, res, next) => {
  try {
    const { clubId, id: staffId } = (res as StaffResponse).locals.staff;
    const after = createPricingSchema(getNewYorkDateTimeParts(new Date()).year).parse(req.body);

    await prisma.$transaction(async (tx) => {
      // Two admins saving at once take turns, so each history row shows what its save really replaced.
      await tx.$queryRaw`SELECT id FROM clubs WHERE id = ${clubId} FOR UPDATE`;
      const before = await tx.clubSettings.findUnique({ where: { clubId }, select: pricingSelect });

      await tx.clubSettings.upsert({
        where: { clubId },
        create: { ...after, clubId, updatedByStaffId: staffId },
        update: { ...after, updatedByStaffId: staffId }
      });
      await tx.clubSettingsChange.create({
        data: { clubId, staffId, before: before ? withMembershipTypes(before) : Prisma.DbNull, after }
      });
    });

    res.json({ status: "ok", data: await readPricing(clubId) });
  } catch (error) {
    next(error);
  }
};
