import { Prisma } from "@prisma/client";
import { countGuests, NO_GUESTS, type GuestCounts } from "../lib/guestPassChoice";
import { GUESTS_ONLY_SOURCE } from "../lib/guestGroups";
import { usesSinglePasses } from "../lib/household";
import { prisma } from "../lib/prisma";
import { HttpError } from "../middleware/errorHandler";
import { markGuestPassesUsed, reserveGuestPasses } from "./guestPasses";
import { lockMembership } from "./paymentConfirmation";

type CheckInRequest = {
  clubId: string;
  staffId: string;
  membershipId: string;
  personIds: string[];
  /** Guests of a household without single passes. Counted on the first person. */
  numGuests?: number;
  /** Guests of a household with single passes. Counted on the first person, or alone when a member is already in the pool. */
  guests?: GuestCounts;
  source: "staff_manual" | "gate_scan";
};

const fullName = ({ firstName, lastName }: { firstName: string; lastName: string }): string =>
  `${firstName} ${lastName}`.trim();

const alreadyCheckedIn = (who = "Member"): HttpError =>
  new HttpError(409, "ALREADY_CHECKED_IN", `${who} is already checked in`);

export const memberNotFound = (): HttpError => new HttpError(404, "PERSON_NOT_FOUND", "Member was not found");

const refuseWrongGuests = (source: string, numGuests: number, guests: GuestCounts): void => {
  if (usesSinglePasses(source) && numGuests > 0) {
    throw new HttpError(
      422,
      "GUEST_KIND_REQUIRED",
      "Choose how many adult and how many child guests are coming in, then check in again."
    );
  }
  if (!usesSinglePasses(source) && countGuests(guests) > 0) {
    throw new HttpError(
      422,
      "SINGLE_PASSES_NOT_USED",
      "This household's guest passes are not adult or child passes. Check its guests in from member details."
    );
  }
};

/** Checks in people of one household, their guests, or both: all or none. Every check-in that staff make goes through here. */
export const checkInPeople = async (request: CheckInRequest) => {
  const { clubId, staffId, membershipId, numGuests = 0, guests = NO_GUESTS, source } = request;
  const guestCount = numGuests + countGuests(guests);
  const household = { clubId, membershipId };
  const personIds = [...new Set(request.personIds)];

  try {
    return await prisma.$transaction(async (tx) => {
      // Locked, so two tablets cannot both pass the checks below for the same household.
      await lockMembership(tx, { id: membershipId, clubId });
      const membership = await tx.membership.findFirst({
        where: { id: membershipId, clubId },
        select: {
          source: true,
          status: true,
          tier: true,
          maxMembers: true,
          guestPassesTotal: true,
          guestPassesUsed: true,
          persons: {
            where: { clubId, status: "ACTIVE" },
            select: {
              id: true,
              firstName: true,
              lastName: true,
              checkinEvents: { where: { clubId, isActive: true }, select: { id: true }, take: 1 }
            }
          }
        }
      });
      if (!membership) throw new HttpError(404, "MEMBERSHIP_NOT_FOUND", "Membership was not found");

      const people = personIds.map((personId) => {
        const person = membership.persons.find(({ id }) => id === personId);
        if (!person) throw memberNotFound();
        return person;
      });

      if (membership.status !== "ACTIVE") {
        throw new HttpError(422, "MEMBERSHIP_NOT_ACTIVE", `Membership is ${membership.status.toLowerCase()}`);
      }

      const inPool = people.find(({ checkinEvents }) => checkinEvents.length > 0);
      if (inPool) throw alreadyCheckedIn(people.length > 1 ? fullName(inPool) : undefined);

      refuseWrongGuests(membership.source, numGuests, guests);
      const hasMemberInside = people.length > 0 || membership.persons.some(({ checkinEvents }) => checkinEvents.length > 0);
      if (guestCount > 0 && !hasMemberInside) {
        throw new HttpError(422, "GUESTS_NEED_MEMBER", "Guests come in with a member. Check a family member in first.");
      }
      const guestPassIds = countGuests(guests) > 0 ? await reserveGuestPasses(tx, household, guests) : [];
      if (numGuests > 0 && numGuests > membership.guestPassesTotal - membership.guestPassesUsed) {
        throw new HttpError(403, "INSUFFICIENT_GUEST_PASSES", "Not enough guest passes available");
      }

      // Guests who came in on their own do not take a member's place.
      const activeCheckins = await tx.checkinEvent.count({
        where: { clubId, membershipId, isActive: true, source: { not: GUESTS_ONLY_SOURCE } }
      });
      const householdLimit = Math.max(membership.maxMembers, membership.persons.length);
      if (people.length > 0 && activeCheckins + people.length > householdLimit) {
        throw new HttpError(403, "MEMBERSHIP_AT_CAPACITY", "Membership is at capacity");
      }

      const checkedInAt = new Date();
      const checkedIn = [];
      for (const [index, person] of people.entries()) {
        const event = await tx.checkinEvent.create({
          data: {
            clubId,
            personId: person.id,
            membershipId,
            staffId,
            eventType: "check_in",
            isActive: true,
            checkedInAt,
            numGuests: index === 0 ? guestCount : 0,
            source
          },
          select: { id: true }
        });
        checkedIn.push({ personId: person.id, firstName: person.firstName, name: fullName(person), eventId: event.id });
      }
      if (guestPassIds.length > 0) {
        const usedCheckinEventId =
          checkedIn[0]?.eventId ??
          (
            await tx.checkinEvent.create({
              data: { ...household, staffId, checkedInAt, numGuests: guestCount, source: GUESTS_ONLY_SOURCE },
              select: { id: true }
            })
          ).id;
        await markGuestPassesUsed(tx, household, guestPassIds, { usedAt: checkedInAt, usedCheckinEventId });
      }
      if (numGuests > 0) {
        await tx.membership.update({
          where: { id: membershipId },
          data: { guestPassesUsed: { increment: numGuests } }
        });
      }

      return { membership, checkedIn, checkedInAt, currentlyCheckedIn: activeCheckins + people.length };
    });
  } catch (error) {
    // The QR form does not take the lock, so it can check the same person in at the same moment.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw alreadyCheckedIn();
    throw error;
  }
};
