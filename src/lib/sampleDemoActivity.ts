import { Prisma, PrismaClient } from "@prisma/client";
import {
  NEW_YORK_TIME_ZONE,
  getNewYorkDateTimeParts,
  localDateTimeToUtc
} from "./timezone";

export const SAMPLE_ACTIVE_EVENTS = 22;
export const SAMPLE_HISTORICAL_EVENTS = 315;
export const SAMPLE_GUEST_ADMISSIONS = 43;
export const SAMPLE_POOL_CAPACITY = 120;

type SamplePerson = {
  id: string;
  membershipId: string;
};

type SampleMembership = {
  id: string;
  guestPassesTotal: number;
  persons: SamplePerson[];
};

type SampleActivityEvent = {
  clubId: string;
  personId: string;
  membershipId: string;
  eventType: string;
  numGuests: number;
  source: string;
  isActive: boolean;
  checkedInAt: Date;
  signedOutAt: Date | null;
};

export type SampleActivityPlan = {
  events: SampleActivityEvent[];
  guestPassesUsed: Map<string, number>;
  activeEvents: number;
  historicalEvents: number;
  guestAdmissions: number;
};

const hashSeed = (value: string): number => {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const createRandom = (seedValue: string): (() => number) => {
  let state = hashSeed(seedValue) || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
};

const shuffled = <T>(items: T[], random: () => number): T[] => {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex]!, result[index]!];
  }
  return result;
};

const distributeHistoryByDay = (now: Date): number[] => {
  const { year, month, day } = getNewYorkDateTimeParts(now);
  const weights = Array.from({ length: 21 }, (_, index) => {
    const dayOffset = index + 1;
    const weekday = new Date(Date.UTC(year, month - 1, day - dayOffset)).getUTCDay();
    return weekday === 0 || weekday === 6 ? 2 : 1;
  });
  const totalWeight = weights.reduce((total, weight) => total + weight, 0);
  const counts = weights.map((weight) => Math.floor(SAMPLE_HISTORICAL_EVENTS * weight / totalWeight));
  let remaining = SAMPLE_HISTORICAL_EVENTS - counts.reduce((total, count) => total + count, 0);

  for (let index = 0; remaining > 0; index = (index + 1) % counts.length) {
    counts[index] = (counts[index] ?? 0) + 1;
    remaining -= 1;
  }

  return counts;
};

const selectGuestMemberships = (
  memberships: SampleMembership[],
  random: () => number
): SampleMembership[] =>
  shuffled(
    memberships.filter((membership) =>
      membership.guestPassesTotal > 0 && membership.persons.length > 0
    ),
    random
  );

const applyGuestAdmissions = (
  events: SampleActivityEvent[],
  memberships: SampleMembership[],
  random: () => number
): Map<string, number> => {
  const eligible = selectGuestMemberships(memberships, random);
  const usage = new Map<string, number>();
  const membershipById = new Map(memberships.map((membership) => [membership.id, membership]));
  let membershipIndex = 0;

  for (const quantity of [2, 1]) {
    const event = events
      .slice(0, SAMPLE_ACTIVE_EVENTS)
      .find((candidate) => {
        const membership = membershipById.get(candidate.membershipId);
        return membership &&
          candidate.numGuests === 0 &&
          (usage.get(membership.id) ?? 0) + quantity <= membership.guestPassesTotal;
      });
    if (!event) {
      throw new Error("Sample data does not have enough guest passes for active activity seeding");
    }
    event.numGuests = quantity;
    usage.set(event.membershipId, (usage.get(event.membershipId) ?? 0) + quantity);
  }

  for (let allocationIndex = 0; allocationIndex < 20; allocationIndex += 1) {
    const quantity = 2;
    let selected: SampleMembership | undefined;
    for (let attempts = 0; attempts < eligible.length; attempts += 1) {
      const candidate = eligible[membershipIndex % eligible.length];
      membershipIndex += 1;
      if (!candidate) {
        break;
      }
      const used = usage.get(candidate.id) ?? 0;
      if (used + quantity <= candidate.guestPassesTotal) {
        selected = candidate;
        break;
      }
    }

    const event = events[SAMPLE_ACTIVE_EVENTS + allocationIndex * 7];
    if (!selected || !event) {
      throw new Error("Sample data does not have enough guest passes for activity seeding");
    }

    const person = selected.persons[Math.floor(random() * selected.persons.length)]!;
    event.personId = person.id;
    event.membershipId = selected.id;
    event.numGuests = quantity;
    usage.set(selected.id, (usage.get(selected.id) ?? 0) + quantity);
  }

  return usage;
};

export const buildSampleActivityPlan = (
  clubId: string,
  memberships: SampleMembership[],
  now = new Date()
): SampleActivityPlan => {
  const people = memberships.flatMap((membership) => membership.persons);
  if (people.length < SAMPLE_ACTIVE_EVENTS) {
    throw new Error("Sample club does not contain enough people to seed active activity");
  }

  const random = createRandom(clubId);
  const activePeople = shuffled(people, random).slice(0, SAMPLE_ACTIVE_EVENTS);
  const nowParts = getNewYorkDateTimeParts(now);
  const todayStart = localDateTimeToUtc(
    nowParts.year,
    nowParts.month,
    nowParts.day,
    NEW_YORK_TIME_ZONE
  ).getTime();
  const availableSpan = Math.max(60_000, now.getTime() - todayStart - 60_000);
  const activeSpan = Math.min(165 * 60_000, availableSpan);

  const activeEvents: SampleActivityEvent[] = activePeople.map((person, index) => ({
    clubId,
    personId: person.id,
    membershipId: person.membershipId,
    eventType: "check_in",
    numGuests: 0,
    source: "qr_form",
    isActive: true,
    checkedInAt: new Date(
      Math.max(
        todayStart + 1_000 + index,
        now.getTime() - activeSpan + Math.round(activeSpan * index / (SAMPLE_ACTIVE_EVENTS - 1))
      )
    ),
    signedOutAt: null
  }));

  const historyCounts = distributeHistoryByDay(now);
  const { year, month, day } = nowParts;
  const peakHours = [13, 14, 14, 15, 15, 15, 16, 16, 17, 17, 18, 19];
  const historicalEvents: SampleActivityEvent[] = [];

  historyCounts.forEach((eventCount, index) => {
    const dayOffset = index + 1;
    const dayStart = localDateTimeToUtc(year, month, day - dayOffset, NEW_YORK_TIME_ZONE);
    for (let eventIndex = 0; eventIndex < eventCount; eventIndex += 1) {
      const person = people[Math.floor(random() * people.length)]!;
      const hour = peakHours[Math.floor(random() * peakHours.length)]!;
      const minute = Math.floor(random() * 60);
      const checkedInAt = new Date(dayStart.getTime() + (hour * 60 + minute) * 60_000);
      const durationMinutes = 60 + Math.floor(random() * 121);

      historicalEvents.push({
        clubId,
        personId: person.id,
        membershipId: person.membershipId,
        eventType: "check_in",
        numGuests: 0,
        source: "qr_form",
        isActive: false,
        checkedInAt,
        signedOutAt: new Date(checkedInAt.getTime() + durationMinutes * 60_000)
      });
    }
  });

  const events = [...activeEvents, ...historicalEvents];
  const guestPassesUsed = applyGuestAdmissions(events, memberships, random);

  return {
    events,
    guestPassesUsed,
    activeEvents: activeEvents.length,
    historicalEvents: historicalEvents.length,
    guestAdmissions: events.reduce((total, event) => total + event.numGuests, 0)
  };
};

export const seedSampleDemoActivity = async (
  prisma: PrismaClient,
  clubId: string,
  now = new Date(),
  options: { resetExisting?: boolean } = {}
): Promise<SampleActivityPlan> => {
  const memberships = await prisma.membership.findMany({
    where: { clubId, status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      guestPassesTotal: true,
      persons: {
        where: { status: "ACTIVE" },
        orderBy: { createdAt: "asc" },
        select: { id: true, membershipId: true }
      }
    }
  });
  const plan = buildSampleActivityPlan(clubId, memberships, now);
  const eventBatches: Prisma.CheckinEventCreateManyInput[][] = [];

  for (let index = 0; index < plan.events.length; index += 250) {
    eventBatches.push(plan.events.slice(index, index + 250));
  }

  await prisma.$transaction([
    ...(options.resetExisting
      ? [
          prisma.checkinEvent.deleteMany({ where: { clubId } }),
          prisma.membership.updateMany({ where: { clubId }, data: { guestPassesUsed: 0 } })
        ]
      : []),
    prisma.club.update({
      where: { id: clubId },
      data: { maxCapacity: SAMPLE_POOL_CAPACITY }
    }),
    ...eventBatches.map((events) => prisma.checkinEvent.createMany({ data: events })),
    ...memberships.map((membership) =>
      prisma.membership.update({
        where: { id: membership.id },
        data: { guestPassesUsed: plan.guestPassesUsed.get(membership.id) ?? 0 }
      })
    )
  ]);

  return plan;
};

export const resetSampleDemoActivity = async (
  prisma: PrismaClient,
  clubId: string,
  now = new Date()
): Promise<SampleActivityPlan> =>
  seedSampleDemoActivity(prisma, clubId, now, { resetExisting: true });
