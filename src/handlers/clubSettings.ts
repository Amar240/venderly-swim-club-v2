import type { RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { getNewYorkDateTimeParts } from "../lib/timezone";
import type { StaffResponse } from "../middleware/jwtAuth";

const MAX_PRICE_CENTS = 1_000_000;

const wholeNumber = (min: number, max: number, message: string) =>
  z
    .number({ required_error: message, invalid_type_error: message })
    .refine((value) => Number.isInteger(value) && value >= min && value <= max, message);

const price = (name: string) =>
  wholeNumber(0, MAX_PRICE_CENTS, `${name} must be between $0 and $10,000, sent as a whole number of cents.`);

/** `thisYear` is passed in because the allowed seasons move with the calendar. */
export const createPricingSchema = (thisYear: number) =>
  z.object(
    {
      seasonYear: wholeNumber(thisYear, thisYear + 2, `Season must be a year from ${thisYear} to ${thisYear + 2}.`),
      adultPriceCents: price("Adult price"),
      childPriceCents: price("Child price"),
      childMaxAge: wholeNumber(0, 25, "The oldest child age must be a whole number from 0 to 25."),
      maxMembers: wholeNumber(1, 20, "Most people per household must be a whole number from 1 to 20."),
      babysitterPriceCents: price("Babysitter pass price"),
      babysitterLimit: wholeNumber(0, 5, "Babysitter passes per household must be a whole number from 0 to 5."),
      guestPassAdultCents: price("Adult guest pass price"),
      guestPassChildCents: price("Child guest pass price")
    },
    { required_error: "Send the pricing settings.", invalid_type_error: "Send the pricing settings." }
  );

const pricingSelect = {
  seasonYear: true,
  adultPriceCents: true,
  childPriceCents: true,
  childMaxAge: true,
  maxMembers: true,
  babysitterPriceCents: true,
  babysitterLimit: true,
  guestPassAdultCents: true,
  guestPassChildCents: true
} satisfies Prisma.ClubSettingsSelect;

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
  return { ...pricing, updatedByName: updatedBy?.name ?? null };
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
        data: { clubId, staffId, before: before ?? Prisma.DbNull, after }
      });
    });

    res.json({ status: "ok", data: await readPricing(clubId) });
  } catch (error) {
    next(error);
  }
};
