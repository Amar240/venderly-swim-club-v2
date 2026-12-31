import type { RequestHandler } from "express";
import { z } from "zod";
import { accountHolderFirst, GUESTS_ONLY_SOURCE, isGuestGroup, nameGuestGroup } from "../lib/guestGroups";
import { countGuests, NO_GUESTS } from "../lib/guestPassChoice";
import { prisma } from "../lib/prisma";
import { getNewYorkTodayBounds } from "../lib/timezone";
import { HttpError } from "../middleware/errorHandler";
import type { StaffResponse } from "../middleware/jwtAuth";
import { checkInPeople, memberNotFound } from "../services/checkIn";

const recentQuerySchema = z.object({
  limit: z
    .string()
    .optional()
    .transform((value) => {
      const parsed = value ? Number.parseInt(value, 10) : 10;
      return Number.isNaN(parsed) ? 10 : Math.min(Math.max(parsed, 1), 50);
    })
});

const searchQuerySchema = z.object({
  q: z.string().trim().min(2)
});

const manualSignoutSchema = z
  .object({
    personId: z.string().min(1).optional(),
    membershipId: z.string().min(1).optional(),
    checkinEventId: z.string().min(1).optional(),
    scope: z.enum(["person", "membership", "guests"]).default("person")
  })
  .refine(
    ({ scope, personId, membershipId, checkinEventId }) =>
      ({ person: personId, membership: membershipId, guests: checkinEventId })[scope],
    { message: "personId required for scope=person, membershipId for scope=membership, checkinEventId for scope=guests" }
  );

const manualCheckinSchema = z.object({
  personId: z.string().min(1),
  numGuests: z.number().int().min(0).max(10).optional().default(0)
});

const guestCountSchema = z.number().int().min(0).max(50, "Choose at most 50 guests").default(0);
const householdCheckinSchema = z
  .object({
    membershipId: z.string().min(1),
    personIds: z.array(z.string().min(1)).max(50, "Choose at most 50 people").default([]),
    guests: z.object({ adults: guestCountSchema, children: guestCountSchema }).default(NO_GUESTS)
  })
  .refine(({ personIds, guests }) => personIds.length > 0 || countGuests(guests) > 0, "Choose at least one person or guest");

const updateCapacitySchema = z.object({
  capacity: z.number().int().min(1).max(2000)
});

const getStaffClubId = (res: StaffResponse): string => res.locals.staff.clubId;

const fullName = (person: { firstName: string; lastName: string }): string =>
  `${person.firstName} ${person.lastName}`.trim();

export const getDashboardSummary: RequestHandler = async (_req, res, next) => {
  try {
    const staffResponse = res as StaffResponse;
    const clubId = getStaffClubId(staffResponse);
    const todayBounds = getNewYorkTodayBounds();

    const [
      club,
      visitedTodayAgg,
      visitedTodayGroups,
      currentlyInPoolAgg,
      currentlyInPoolGroups,
      guestsToday,
      newMembersToday
    ] = await Promise.all([
      prisma.club.findUnique({
        where: { id: clubId },
        select: { maxCapacity: true }
      }),
      prisma.checkinEvent.aggregate({
        where: {
          clubId,
          eventType: "check_in",
          checkedInAt: {
            gte: todayBounds.start,
            lt: todayBounds.end
          }
        },
        _count: { _all: true },
        _sum: { numGuests: true }
      }),
      prisma.checkinEvent.count({
        where: { clubId, source: GUESTS_ONLY_SOURCE, checkedInAt: { gte: todayBounds.start, lt: todayBounds.end } }
      }),
      prisma.checkinEvent.aggregate({
        where: {
          clubId,
          isActive: true,
          checkedInAt: {
            gte: todayBounds.start
          }
        },
        _count: { _all: true },
        _sum: { numGuests: true }
      }),
      prisma.checkinEvent.count({
        where: { clubId, source: GUESTS_ONLY_SOURCE, isActive: true, checkedInAt: { gte: todayBounds.start } }
      }),
      prisma.checkinEvent.aggregate({
        where: {
          clubId,
          eventType: "check_in",
          checkedInAt: {
            gte: todayBounds.start,
            lt: todayBounds.end
          }
        },
        _sum: { numGuests: true }
      }),
      prisma.membership.count({
        where: {
          clubId,
          submittedAt: {
            gte: todayBounds.start,
            lt: todayBounds.end
          }
        }
      })
    ]);

    if (!club) {
      throw new HttpError(404, "CLUB_NOT_FOUND", "Club was not found");
    }

    const poolCapacity = club.maxCapacity;
    // A check-in is one member, unless it holds only guests.
    const visitedTodayMembers = visitedTodayAgg._count._all - visitedTodayGroups;
    const visitedTodayGuests = visitedTodayAgg._sum.numGuests ?? 0;
    const visitedToday = visitedTodayMembers + visitedTodayGuests;
    const currentlyInPoolMembers = currentlyInPoolAgg._count._all - currentlyInPoolGroups;
    const currentlyInPoolGuests = currentlyInPoolAgg._sum.numGuests ?? 0;
    const currentlyInPool = currentlyInPoolMembers + currentlyInPoolGuests;

    res.json({
      visitedToday,
      visitedTodayMembers,
      visitedTodayGuests,
      currentlyInPool,
      currentlyInPoolMembers,
      currentlyInPoolGuests,
      guestsToday: guestsToday._sum.numGuests ?? 0,
      newMembersToday,
      poolCapacity,
      capacityPercent: poolCapacity === 0 ? 0 : (currentlyInPool / poolCapacity) * 100
    });
  } catch (error) {
    next(error);
  }
};

export const getActiveCheckins: RequestHandler = async (_req, res, next) => {
  try {
    const staffResponse = res as StaffResponse;
    const clubId = getStaffClubId(staffResponse);
    const todayBounds = getNewYorkTodayBounds();
    const checkins = await prisma.checkinEvent.findMany({
      where: {
        clubId,
        isActive: true,
        checkedInAt: {
          gte: todayBounds.start
        }
      },
      orderBy: { checkedInAt: "asc" },
      select: {
        id: true,
        checkedInAt: true,
        numGuests: true,
        source: true,
        membership: { select: { persons: accountHolderFirst } },
        person: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            membership: {
              select: { tier: true }
            }
          }
        }
      }
    });

    res.json({
      count: checkins.filter((checkin) => checkin.person).length,
      persons: checkins
        .filter((checkin) => checkin.person)
        .map((checkin) => ({
          personId: checkin.person!.id,
          firstName: checkin.person!.firstName,
          lastName: checkin.person!.lastName,
          membershipTier: checkin.person!.membership.tier,
          checkedInAt: checkin.checkedInAt.toISOString(),
          numGuests: checkin.numGuests,
          checkinEventId: checkin.id
        })),
      guestGroups: checkins.filter(isGuestGroup).map((checkin) => ({
        checkinEventId: checkin.id,
        name: nameGuestGroup(checkin.membership),
        numGuests: checkin.numGuests,
        checkedInAt: checkin.checkedInAt.toISOString()
      }))
    });
  } catch (error) {
    next(error);
  }
};

export const getRecentCheckinEvents: RequestHandler = async (req, res, next) => {
  try {
    const staffResponse = res as StaffResponse;
    const clubId = getStaffClubId(staffResponse);
    const { limit } = recentQuerySchema.parse(req.query);
    // "Recent Activity" means today: events from previous days are history, not activity.
    const todayBounds = getNewYorkTodayBounds();
    const checkins = await prisma.checkinEvent.findMany({
      where: {
        clubId,
        OR: [
          { checkedInAt: { gte: todayBounds.start, lt: todayBounds.end } },
          { signedOutAt: { gte: todayBounds.start, lt: todayBounds.end } }
        ]
      },
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: {
        id: true,
        eventType: true,
        checkedInAt: true,
        signedOutAt: true,
        numGuests: true,
        source: true,
        membership: { select: { tier: true, persons: accountHolderFirst } },
        person: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            membership: {
              select: { tier: true }
            }
          }
        }
      }
    });

    const events = checkins
      .filter((event) => event.person || isGuestGroup(event))
      .map((event) => ({
        eventId: event.id,
        // Null for guests who came in on their own.
        personId: event.person?.id ?? null,
        eventType: event.signedOutAt ? "sign_out" : event.eventType,
        personName: event.person ? fullName(event.person) : nameGuestGroup(event.membership),
        membershipTier: event.person?.membership.tier ?? event.membership?.tier ?? "",
        // One row per visit: both halves of the check-in/sign-out pair.
        checkedInAt: event.checkedInAt.toISOString(),
        signedOutAt: event.signedOutAt?.toISOString() ?? null,
        timestamp: (event.signedOutAt ?? event.checkedInAt).toISOString(),
        numGuests: event.numGuests
      }))
      .sort((first, second) => Date.parse(second.timestamp) - Date.parse(first.timestamp));

    res.json({ events });
  } catch (error) {
    next(error);
  }
};

export const searchMembers: RequestHandler = async (req, res, next) => {
  try {
    const staffResponse = res as StaffResponse;
    const clubId = getStaffClubId(staffResponse);
    const { q } = searchQuerySchema.parse(req.query);
    const persons = await prisma.person.findMany({
      where: {
        clubId,
        status: "ACTIVE", // soft-deleted members are hidden from dashboard search
        OR: [
          { firstName: { contains: q, mode: "insensitive" } },
          { lastName: { contains: q, mode: "insensitive" } },
          { email: { contains: q, mode: "insensitive" } }
        ]
      },
      take: 20,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        membershipId: true,
        checkinEvents: {
          where: { isActive: true },
          select: { id: true },
          take: 1
        },
        membership: {
          select: {
            tier: true,
            maxMembers: true,
            status: true,
            persons: {
              select: {
                id: true,
                firstName: true,
                lastName: true
              },
              orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }]
            }
          }
        }
      }
    });

    res.json({
      matches: persons.map((person) => ({
        personId: person.id,
        firstName: person.firstName,
        lastName: person.lastName,
        email: person.email ?? "",
        phone: person.phone ?? "",
        membershipTier: person.membership.tier,
        maxMembers: person.membership.maxMembers,
        membershipStatus: person.membership.status,
        isCurrentlyIn: person.checkinEvents.length > 0,
        familyMembers: person.membership.persons
          .filter((familyMember) => familyMember.id !== person.id)
          .map((familyMember) => fullName(familyMember))
          .filter((name) => name.length > 0)
      }))
    });
  } catch (error) {
    next(error);
  }
};

export const manualSignout: RequestHandler = async (req, res, next) => {
  try {
    const staffResponse = res as StaffResponse;
    const clubId = getStaffClubId(staffResponse);
    const staffId = staffResponse.locals.staff.id;
    const { personId, membershipId, checkinEventId, scope } = manualSignoutSchema.parse(req.body);

    if (scope === "membership") {
      if (!membershipId) {
        throw new HttpError(400, "MEMBERSHIP_ID_REQUIRED", "membershipId is required");
      }

      const membership = await prisma.membership.findFirst({
        where: {
          id: membershipId,
          clubId
        },
        select: { id: true }
      });

      if (!membership) {
        throw new HttpError(404, "MEMBERSHIP_NOT_FOUND", "Membership was not found");
      }

      const activeCheckins = await prisma.checkinEvent.findMany({
        where: {
          clubId,
          membershipId: membership.id,
          isActive: true
        },
        select: {
          id: true,
          person: {
            select: {
              firstName: true,
              lastName: true
            }
          }
        }
      });

      await prisma.$transaction(async (transaction) => {
        await transaction.checkinEvent.updateMany({
          where: {
            id: {
              in: activeCheckins.map((checkin) => checkin.id)
            }
          },
          data: {
            isActive: false,
            signedOutAt: new Date(),
            staffId
          }
        });
      });

      const signedOut = activeCheckins
        .filter((checkin) => checkin.person)
        .map((checkin) => fullName(checkin.person!));
      const count = signedOut.length;

      res.json({
        success: true,
        message: `Signed out ${count} ${count === 1 ? "person" : "people"}`,
        signedOut
      });
      return;
    }

    if (scope === "guests") {
      const group = await prisma.checkinEvent.findFirst({
        where: { id: checkinEventId, clubId, isActive: true, source: GUESTS_ONLY_SOURCE },
        select: { id: true, membership: { select: { persons: accountHolderFirst } } }
      });
      if (!group) throw new HttpError(404, "ACTIVE_CHECKIN_NOT_FOUND", "Active check-in was not found");

      await prisma.checkinEvent.update({
        where: { id: group.id },
        data: { isActive: false, signedOutAt: new Date(), staffId }
      });
      res.json({ success: true, message: `Signed out ${nameGuestGroup(group.membership)}` });
      return;
    }

    if (!personId) {
      throw new HttpError(400, "PERSON_ID_REQUIRED", "personId is required");
    }

    const activeCheckin = await prisma.checkinEvent.findFirst({
      where: {
        clubId,
        personId,
        isActive: true
      },
      select: {
        id: true,
        person: {
          select: {
            firstName: true,
            lastName: true
          }
        }
      }
    });

    if (!activeCheckin) {
      throw new HttpError(404, "ACTIVE_CHECKIN_NOT_FOUND", "Active check-in was not found");
    }

    await prisma.$transaction(async (transaction) => {
      await transaction.checkinEvent.update({
        where: { id: activeCheckin.id },
        data: {
          isActive: false,
          signedOutAt: new Date(),
          staffId
        }
      });
    });

    res.json({
      success: true,
      message: `Signed out ${activeCheckin.person ? fullName(activeCheckin.person) : "member"}`
    });
  } catch (error) {
    next(error);
  }
};

export const manualCheckin: RequestHandler = async (req, res, next) => {
  try {
    const staffResponse = res as StaffResponse;
    const clubId = getStaffClubId(staffResponse);
    const staffId = staffResponse.locals.staff.id;
    const { personId, numGuests } = manualCheckinSchema.parse(req.body);

    const person = await prisma.person.findFirst({
      where: { id: personId, clubId, status: "ACTIVE" },
      select: { membershipId: true }
    });
    if (!person) throw memberNotFound();

    const { membership, checkedIn, checkedInAt, currentlyCheckedIn } = await checkInPeople({
      clubId,
      staffId,
      membershipId: person.membershipId,
      personIds: [personId],
      numGuests,
      source: "staff_manual"
    });
    const [member] = checkedIn;

    res.json({
      success: true,
      message: `Welcome ${member.firstName}!`,
      personName: member.name,
      checkinEventId: member.eventId,
      checkedInAt: checkedInAt.toISOString(),
      membershipTier: membership.tier,
      maxMembers: membership.maxMembers,
      currentlyCheckedIn,
      guestsCheckedIn: numGuests,
      guestPassesRemaining: membership.guestPassesTotal - (membership.guestPassesUsed + numGuests)
    });
  } catch (error) {
    next(error);
  }
};

/** Checks in the people and guests that staff chose, after a scan or in member details. */
export const householdCheckin: RequestHandler = async (req, res, next) => {
  try {
    const { clubId, id: staffId } = (res as StaffResponse).locals.staff;
    const { membershipId, personIds, guests } = householdCheckinSchema.parse(req.body);
    const { checkedIn, checkedInAt } = await checkInPeople({
      clubId,
      staffId,
      membershipId,
      personIds,
      guests,
      source: "gate_scan"
    });

    res.json({
      status: "ok",
      data: {
        checkedIn: checkedIn.map(({ personId, name }) => ({ personId, name })),
        guests,
        checkedInAt: checkedInAt.toISOString()
      }
    });
  } catch (error) {
    next(error);
  }
};

export const updateClubCapacity: RequestHandler = async (req, res, next) => {
  try {
    const staffResponse = res as StaffResponse;
    const clubId = staffResponse.locals.staff.clubId;
    const { capacity } = updateCapacitySchema.parse(req.body);

    const updated = await prisma.club.update({
      where: { id: clubId },
      data: { maxCapacity: capacity },
      select: { id: true, maxCapacity: true }
    });

    res.json({
      success: true,
      capacity: updated.maxCapacity
    });
  } catch (error) {
    next(error);
  }
};
