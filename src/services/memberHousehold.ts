import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { computeFieldChanges, householdLabel } from "../handlers/memberEdit";
import { CHANGED_BY } from "../lib/editLog";
import { getMemberKind } from "../lib/household";
import { logger } from "../lib/logger";
import { buildRegistrationReceipt, buildRegistrationReference } from "../lib/memberReceipt";
import { prisma } from "../lib/prisma";
import { isIntegrationKeyUsable } from "../lib/secretBox";
import { HttpError } from "../middleware/errorHandler";
import type { HouseholdKey } from "./householdLinks";
import { lockMembership } from "./paymentConfirmation";
import { listHouseholdPasses } from "./personPasses";

/*
 * What a family can see and change through its private link. Every query is scoped by the household the
 * link belongs to, and every field that leaves here is named one by one.
 */

const DEFAULT_GUEST_PRICES = { adult: 1000, child: 500 };
// The id settles ties, so a list does not change its order after an edit.
const payerFirst = [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }] satisfies Prisma.PersonOrderByWithRelationInput[];

const savedNumber = z.number().int().nullable().catch(null);
/** What intake saved. Anything missing or odd is read as unknown, so one row cannot break a family's page. */
const registrationSchema = z
  .object({
    formTotalCents: savedNumber,
    formAdultCount: savedNumber,
    formChildCount: savedNumber,
    schedule: z.array(z.object({ date: z.string(), cents: z.number().int() })).catch([])
  })
  .catch({ formTotalCents: null, formAdultCount: null, formChildCount: null, schedule: [] });

const passesUnavailable = (): HttpError =>
  new HttpError(
    503,
    "PASSES_UNAVAILABLE",
    "We cannot show your membership passes right now. Try again later, or contact the club office."
  );

const listMemberPasses = async ({ clubId, membershipId }: HouseholdKey) => {
  if (!isIntegrationKeyUsable()) throw passesUnavailable();
  try {
    const passes = await listHouseholdPasses(clubId, membershipId);
    return passes.map(({ id, name, kind, code }) => ({ id, name, kind, code }));
  } catch (error) {
    if (!(error instanceof HttpError) || error.code !== "PASS_UNREADABLE") throw error;
    // That message is for the office and names the encryption key, so a family gets its own.
    logger.error("A family's passes cannot be read", { membershipId });
    throw passesUnavailable();
  }
};

export const readMemberHousehold = async (household: HouseholdKey) => {
  const { clubId, membershipId } = household;
  const membership = await prisma.membership.findFirst({
    where: { id: membershipId, clubId },
    select: {
      source: true,
      status: true,
      tier: true,
      seasonYear: true,
      createdAt: true,
      paymentData: true,
      addressStreet: true,
      addressCity: true,
      addressState: true,
      addressPostalCode: true,
      addressCountry: true,
      club: { select: { name: true, settings: { select: { guestPassAdultCents: true, guestPassChildCents: true } } } },
      payments: { orderBy: { paidAt: "asc" }, select: { amountCents: true, paidAt: true } },
      persons: {
        orderBy: payerFirst,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          isPrimary: true,
          relationship: true,
          age: true,
          phone: true,
          email: true,
          status: true
        }
      }
    }
  });
  if (!membership) throw new HttpError(404, "MEMBERSHIP_NOT_FOUND", "Your membership was not found");

  const { club, payments, persons, source } = membership;
  const form = registrationSchema.parse(membership.paymentData);
  const seasonYear = membership.seasonYear ?? membership.createdAt.getUTCFullYear();
  const totalCents = form.formTotalCents ?? 0;
  const roster = persons
    .filter(({ status }) => status === "ACTIVE")
    .map(({ id, firstName, lastName, isPrimary, relationship, age, phone, email }) => ({
      id,
      firstName,
      lastName,
      isPrimary,
      kind: getMemberKind({ source, relationship, age }),
      age,
      phone,
      email
    }));

  return {
    householdEmail: persons[0]?.email ?? "",
    ...(membership.addressStreet
      ? {
          address: {
            street: membership.addressStreet,
            city: membership.addressCity ?? "",
            state: membership.addressState ?? "",
            postalCode: membership.addressPostalCode ?? "",
            country: membership.addressCountry ?? ""
          }
        }
      : {}),
    roster,
    members: roster.map(({ firstName, lastName, kind, age }) => ({ firstName, lastName, kind, age })),
    payment: {
      checkoutId: buildRegistrationReference(seasonYear, membershipId),
      amountCents: payments.reduce((sum, { amountCents }) => sum + amountCents, 0),
      totalCents,
      installments: []
    },
    // The same rule as payment confirmation: anything but exactly "test" means live.
    paymentMode: process.env.GHL_PAYMENT_MODE === "test" ? "highlevel_test" : "live",
    schedule: form.schedule.map(({ date, cents }) => ({ date, amountCents: cents })),
    registrationReceipt: buildRegistrationReceipt({
      clubName: club.name,
      seasonYear,
      membershipType: membership.tier,
      adults: form.formAdultCount,
      children: form.formChildCount,
      // The form saves no count of babysitters, so they are counted from the household.
      babysitters: roster.filter(({ kind }) => kind === "babysitter").length,
      totalCents,
      payments
    }),
    memberPasses: membership.status === "ACTIVE" ? await listMemberPasses(household) : [],
    guestPasses: [],
    guestPrices: club.settings
      ? { adult: club.settings.guestPassAdultCents, child: club.settings.guestPassChildCents }
      : DEFAULT_GUEST_PRICES,
    guestPurchaseEnabled: false
  };
};

export type MemberChange = { firstName: string; lastName: string; phone: string | null };

export const updateHouseholdMember = ({ clubId, membershipId }: HouseholdKey, personId: string, change: MemberChange): Promise<void> =>
  prisma.$transaction(async (tx) => {
    // Locked, so two changes at once cannot both log the same old value.
    await lockMembership(tx, { id: membershipId, clubId });
    const person = await tx.person.findFirst({
      where: { id: personId, clubId, membershipId, status: "ACTIVE" },
      select: { firstName: true, lastName: true, phone: true }
    });
    if (!person) throw new HttpError(404, "PERSON_NOT_FOUND", "This person is not in your household");
    const changes = computeFieldChanges(person, change);
    if (Object.keys(changes).length === 0) return;

    await tx.person.update({ where: { id: personId }, data: change });
    await tx.memberEditLog.create({
      data: {
        clubId,
        changedBy: CHANGED_BY.family,
        targetType: "person",
        personId,
        membershipId,
        targetLabel: `${change.firstName} ${change.lastName}`,
        changes
      }
    });
  });

export type AddressChange = { street: string; city: string; state: string; postalCode: string; country: string };

export const updateHouseholdAddress = ({ clubId, membershipId }: HouseholdKey, address: AddressChange): Promise<void> =>
  prisma.$transaction(async (tx) => {
    await lockMembership(tx, { id: membershipId, clubId });
    const membership = await tx.membership.findFirst({
      where: { id: membershipId, clubId },
      select: {
        addressStreet: true,
        addressCity: true,
        addressState: true,
        addressPostalCode: true,
        addressCountry: true,
        persons: { orderBy: payerFirst, select: { firstName: true, lastName: true, isPrimary: true } }
      }
    });
    if (!membership) throw new HttpError(404, "MEMBERSHIP_NOT_FOUND", "Your membership was not found");
    const change = {
      addressStreet: address.street,
      addressCity: address.city,
      addressState: address.state,
      addressPostalCode: address.postalCode,
      addressCountry: address.country
    };
    const changes = computeFieldChanges(membership, change);
    if (Object.keys(changes).length === 0) return;

    await tx.membership.update({ where: { id: membershipId }, data: change });
    await tx.memberEditLog.create({
      data: {
        clubId,
        changedBy: CHANGED_BY.family,
        targetType: "membership_address",
        membershipId,
        targetLabel: householdLabel(membership.persons),
        changes
      }
    });
  });
