import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { HttpError } from "../middleware/errorHandler";
import { lockMembership } from "./paymentConfirmation";

type CheckInRequest = {
  clubId: string;
  staffId: string;
  membershipId: string;
  personIds: string[];
  /** Counted on the first person. */
  numGuests: number;
  source: "staff_manual" | "gate_scan";
};

const fullName = ({ firstName, lastName }: { firstName: string; lastName: string }): string =>
  `${firstName} ${lastName}`.trim();

const alreadyCheckedIn = (who = "Member"): HttpError =>
  new HttpError(409, "ALREADY_CHECKED_IN", `${who} is already checked in`);

export const memberNotFound = (): HttpError => new HttpError(404, "PERSON_NOT_FOUND", "Member was not found");

/** Checks in people of one household, all or none. Every check-in that staff make goes through here. */
export const checkInPeople = async (request: CheckInRequest) => {
  const { clubId, staffId, membershipId, numGuests, source } = request;
  const personIds = [...new Set(request.personIds)];

  try {
    return await prisma.$transaction(async (tx) => {
      // Locked, so two tablets cannot both pass the checks below for the same household.
      await lockMembership(tx, { id: membershipId, clubId });
      const membership = await tx.membership.findFirst({
        where: { id: membershipId, clubId },
        select: {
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

      if (numGuests > 0 && numGuests > membership.guestPassesTotal - membership.guestPassesUsed) {
        throw new HttpError(403, "INSUFFICIENT_GUEST_PASSES", "Not enough guest passes available");
      }

      const activeCheckins = await tx.checkinEvent.count({ where: { clubId, membershipId, isActive: true } });
      const householdLimit = Math.max(membership.maxMembers, membership.persons.length);
      if (activeCheckins + people.length > householdLimit) {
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
            numGuests: index === 0 ? numGuests : 0,
            source
          },
          select: { id: true }
        });
        checkedIn.push({ personId: person.id, firstName: person.firstName, name: fullName(person), eventId: event.id });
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
