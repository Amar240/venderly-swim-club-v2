import type { Prisma } from "@prisma/client";
import {
  chooseGuestPasses,
  countByKind,
  describeShortage,
  type GuestCounts,
  type TicketType
} from "../lib/guestPassChoice";
import { usesSinglePasses } from "../lib/household";
import { prisma } from "../lib/prisma";
import { HttpError } from "../middleware/errorHandler";
import { lockMembership } from "./paymentConfirmation";

/*
 * Every grant, use and void of a single guest pass goes through here. Each one locks the household
 * first, and updates the household's two counters in the same transaction.
 */

type Transaction = Prisma.TransactionClient;
type Household = { clubId: string; membershipId: string };
type StaffMember = { clubId: string; staffId: string };

export type GuestPassView = { id: string; ticketType: string; status: string; usedAt: string | null };

const householdNotFound = (): HttpError => new HttpError(404, "MEMBERSHIP_NOT_FOUND", "Membership was not found");

/** The passes a household can use or has used. The oldest come first. */
export const listGuestPasses = async (
  { clubId, membershipId }: Household,
  client: Transaction = prisma
): Promise<GuestPassView[]> => {
  const passes = await client.guestPass.findMany({
    where: { clubId, membershipId, status: { in: ["available", "used"] } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, ticketType: true, status: true, usedAt: true }
  });
  return passes.map((pass) => ({ ...pass, usedAt: pass.usedAt?.toISOString() ?? null }));
};

const listAvailable = ({ clubId, membershipId }: Household, client: Transaction) =>
  client.guestPass.findMany({
    where: { clubId, membershipId, status: "available" },
    select: { id: true, ticketType: true, createdAt: true }
  });

export const countAvailableGuestPasses = async (household: Household): Promise<GuestCounts> =>
  countByKind(await listAvailable(household, prisma));

/** The older screens and reports read these two numbers, so they follow every change to the passes. */
const updateCounters = async (tx: Transaction, { clubId, membershipId }: Household): Promise<void> => {
  const count = (status: Prisma.StringFilter | string) => tx.guestPass.count({ where: { clubId, membershipId, status } });
  const guestPassesTotal = await count({ in: ["available", "used"] });
  const guestPassesUsed = await count("used");
  await tx.membership.update({ where: { id: membershipId }, data: { guestPassesTotal, guestPassesUsed } });
};

/** Finds the passes for these guests. Needs the household locked. Throws when there are not enough of a kind. */
export const reserveGuestPasses = async (tx: Transaction, household: Household, guests: GuestCounts): Promise<string[]> => {
  const available = await listAvailable(household, tx);
  const chosen = chooseGuestPasses(available, guests);
  if (!chosen) {
    throw new HttpError(403, "INSUFFICIENT_GUEST_PASSES", describeShortage(countByKind(available), guests));
  }
  return chosen;
};

/** Marks reserved passes as used, in the transaction that reserved them. */
export const markGuestPassesUsed = async (
  tx: Transaction,
  household: Household,
  passIds: string[],
  use: { usedAt: Date; usedCheckinEventId: string }
): Promise<void> => {
  await tx.guestPass.updateMany({ where: { id: { in: passIds }, clubId: household.clubId }, data: { status: "used", ...use } });
  await updateCounters(tx, household);
};

const readHousehold = async (tx: Transaction, { clubId, membershipId }: Household) => {
  await lockMembership(tx, { id: membershipId, clubId });
  const membership = await tx.membership.findFirst({
    where: { id: membershipId, clubId },
    select: {
      source: true,
      club: { select: { settings: { select: { guestPassAdultCents: true, guestPassChildCents: true } } } },
      persons: {
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        take: 1,
        select: { firstName: true, lastName: true }
      }
    }
  });
  if (!membership) throw householdNotFound();
  const [accountHolder] = membership.persons;
  return {
    ...membership,
    label: accountHolder ? `${accountHolder.firstName} ${accountHolder.lastName}`.trim() : "Membership"
  };
};

export const grantGuestPasses = async (
  { clubId, staffId }: StaffMember,
  membershipId: string,
  { adults, children, note }: GuestCounts & { note: string }
): Promise<GuestPassView[]> =>
  prisma.$transaction(async (tx) => {
    const household = { clubId, membershipId };
    const { source, club, label } = await readHousehold(tx, household);
    if (!usesSinglePasses(source)) {
      throw new HttpError(
        422,
        "SINGLE_PASSES_NOT_USED",
        "This household's guest passes are not adult or child passes. Use Adjust in member details instead."
      );
    }

    const makePasses = (ticketType: TicketType, count: number, amountCents = 0) =>
      Array.from({ length: count }, () => ({
        clubId,
        membershipId,
        ticketType,
        amountCents,
        status: "available",
        source: "granted",
        grantedByStaffId: staffId,
        note
      }));
    await tx.guestPass.createMany({
      data: [
        ...makePasses("adult", adults, club.settings?.guestPassAdultCents),
        ...makePasses("child", children, club.settings?.guestPassChildCents)
      ]
    });
    await updateCounters(tx, household);
    await tx.memberEditLog.create({
      data: {
        clubId,
        staffId,
        targetType: "guest_passes_grant",
        membershipId,
        targetLabel: label,
        changes: { adults, children, note }
      }
    });
    return listGuestPasses(household, tx);
  });

export const voidGuestPass = async (
  { clubId, staffId }: StaffMember,
  guestPassId: string,
  note: string
): Promise<GuestPassView[]> =>
  prisma.$transaction(async (tx) => {
    const pass = await tx.guestPass.findFirst({
      where: { id: guestPassId, clubId },
      select: { membershipId: true, ticketType: true }
    });
    if (!pass) throw new HttpError(404, "GUEST_PASS_NOT_FOUND", "Guest pass was not found");

    const household = { clubId, membershipId: pass.membershipId };
    const { label } = await readHousehold(tx, household);
    // Checked after the lock, because the gate may have used the pass a moment ago.
    const { count } = await tx.guestPass.updateMany({
      where: { id: guestPassId, clubId, status: "available" },
      data: { status: "void" }
    });
    if (count === 0) {
      throw new HttpError(409, "GUEST_PASS_NOT_AVAILABLE", "This guest pass was already used or voided");
    }
    await updateCounters(tx, household);
    await tx.memberEditLog.create({
      data: {
        clubId,
        staffId,
        targetType: "guest_pass_void",
        membershipId: pass.membershipId,
        targetLabel: label,
        changes: { ticketType: pass.ticketType, note }
      }
    });
    return listGuestPasses(household, tx);
  });
