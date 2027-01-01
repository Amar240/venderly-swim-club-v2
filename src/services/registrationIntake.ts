import { Prisma } from "@prisma/client";
import { withMembershipTypes } from "../lib/clubSettings";
import { logger } from "../lib/logger";
import { cleanPhoneNumber } from "../lib/phone";
import {
  findMembershipType,
  type Household,
  isPricingComplete,
  listPricingProblems,
  priceMembership,
  type PricingProblem,
  type PricingRules
} from "../lib/pricing";
import { prisma } from "../lib/prisma";
import { type MemberList, type MemberName, readMemberList } from "../lib/registrationMembers";
import { hashRegistration, readRegistration, type Registration } from "../lib/registrationPayload";
import { getNewYorkDateTimeParts } from "../lib/timezone";
import { REGISTRATION_ENDPOINT } from "../lib/webhookEventLog";
import { prepareHouseholdLink } from "./householdLinks";
import { confirmPaymentInBackground } from "./paymentConfirmation";

type StoredRegistrationEvent = { id: string; clubId: string; receivedAt: Date; rawPayload: unknown };

type IntakeOutcome = { status: "PROCESSED" } | { status: "FAILED"; reason: string };
type IntakeSettings = PricingRules & { seasonYear: number; childMaxAge: number };
type Transaction = Prisma.TransactionClient;

export type ReviewReason =
  | Exclude<PricingProblem, "unknown_type" | "no_adult">
  | "unknown_membership_type"
  | "unreadable_members"
  | "payer_mismatch"
  | "count_mismatch"
  | "child_over_age"
  | "price_mismatch"
  | "plan_mismatch"
  | "submitted_again";

const PROCESSED: IntakeOutcome = { status: "PROCESSED" };
const failed = (reason: string): IntakeOutcome => ({ status: "FAILED", reason });

const comparableName = ({ firstName, lastName }: MemberName): string =>
  `${firstName} ${lastName}`.trim().replace(/\s+/g, " ").toLowerCase();

/** The season a registration is for when no pricing says so. A pool season is sold from the autumn before. */
export const guessSeasonYear = (receivedAt: Date): number => {
  const { year, month } = getNewYorkDateTimeParts(receivedAt);
  return month >= 9 ? year + 1 : year;
};

const toHousehold = (registration: Registration, members: MemberList): Household => ({
  typeName: registration.typeName,
  ownerNow: registration.ownerNow,
  ...members.counts
});

const hasPlanMismatch = ({
  plan,
  totalCents,
  dueTodayCents,
  schedule,
  paymentTermsUnreadable
}: Registration): boolean => {
  if (paymentTermsUnreadable) return true;
  if (plan?.toLowerCase() === "pay in full" && dueTodayCents !== null && dueTodayCents !== totalCents) return true;
  if (schedule.length === 0) return false;
  return (
    schedule.reduce((sum, { cents }) => sum + cents, 0) !== totalCents ||
    (dueTodayCents !== null && schedule[0].cents !== dueTodayCents)
  );
};

/**
 * Every reason a person should look at this registration, not only the first.
 * Without settings, only what the delivery itself shows is checked.
 */
export const collectReviewReasons = (
  registration: Registration,
  members: MemberList,
  settings: IntakeSettings | null,
  expectedCents: number | null
): ReviewReason[] => {
  const reasons: ReviewReason[] = [];
  if (members.problems.length > 0) reasons.push("unreadable_members");
  // The payer is saved from the contact, so a different first adult would otherwise vanish unseen.
  if (members.payer && comparableName(members.payer) !== comparableName(registration)) reasons.push("payer_mismatch");
  if (members.counts.adults !== registration.adultCount || members.counts.children !== registration.childCount) {
    reasons.push("count_mismatch");
  }
  if (settings) {
    for (const problem of listPricingProblems(settings, toHousehold(registration, members))) {
      if (problem === "unknown_type") reasons.push("unknown_membership_type");
      // A list without an adult is already unreadable_members.
      else if (problem !== "no_adult") reasons.push(problem);
    }
    if (members.children.some(({ age }) => age > settings.childMaxAge)) reasons.push("child_over_age");
  }
  if (expectedCents !== null && expectedCents !== registration.totalCents) reasons.push("price_mismatch");
  if (hasPlanMismatch(registration)) reasons.push("plan_mismatch");
  return reasons;
};

const listPeople = (registration: Registration, members: MemberList) => {
  const payer = {
    firstName: registration.firstName,
    lastName: registration.lastName,
    email: registration.email,
    phone: cleanPhoneNumber(registration.phone ?? undefined),
    ghlContactId: registration.contactId,
    isPrimary: true,
    relationship: "self"
  };
  if (members.problems.length > 0) return [payer];

  return [
    payer,
    ...members.otherAdults.map(({ phone, ...name }) => ({
      ...name,
      phone: cleanPhoneNumber(phone ?? undefined),
      relationship: "family_member"
    })),
    ...members.children.map((child) => ({ ...child, relationship: "family_member" })),
    ...members.babysitters.map((name) => ({ ...name, relationship: "babysitter" }))
  ];
};

/** Fails when a cleanup removed the event meanwhile, which also undoes the rest of the transaction. */
const markProcessed = (tx: Transaction, event: StoredRegistrationEvent) =>
  tx.webhookEvent.update({
    where: { id: event.id },
    data: { status: "PROCESSED", errorMessage: null, processedAt: new Date() }
  });

const createHousehold = async (
  event: StoredRegistrationEvent,
  registration: Registration,
  settings: IntakeSettings | null,
  seasonYear: number
): Promise<string> => {
  const members = readMemberList(registration.membersText);
  const price = settings && priceMembership(settings, toHousehold(registration, members));
  const expectedCents = !price || "problem" in price ? null : price.totalCents;
  const type = settings && findMembershipType(settings.membershipTypes, registration.typeName);
  const reviewReasons = collectReviewReasons(registration, members, settings, expectedCents);

  return prisma.$transaction(async (tx) => {
    const membership = await tx.membership.create({
      data: {
        clubId: event.clubId,
        ghlContactId: registration.contactId,
        seasonYear,
        source: "ghl_registration",
        tier: type?.name ?? registration.typeName,
        maxMembers: settings
          ? settings.maxAdults + settings.maxChildren
          : registration.adultCount + registration.childCount,
        status: "INACTIVE",
        paymentStatus: reviewReasons.length > 0 ? "needs_review" : "awaiting_payment",
        // The delivery says what the form worked out, not what was paid.
        paymentAmountCents: 0,
        paymentData: {
          eventId: event.id,
          registrationHash: hashRegistration(registration),
          expectedCents,
          formTotalCents: registration.totalCents,
          dueTodayCents: registration.dueTodayCents,
          plan: registration.plan,
          schedule: registration.schedule,
          ownerNow: registration.ownerNow,
          formAdultCount: registration.adultCount,
          formChildCount: registration.childCount,
          reviewReasons
        },
        submittedAt: event.receivedAt,
        addressStreet: registration.addressStreet,
        addressCity: registration.addressCity,
        addressState: registration.addressState,
        addressPostalCode: registration.addressPostalCode,
        addressCountry: registration.addressCountry
      },
      select: { id: true }
    });

    // A millisecond apart, because every list shows people in the order they were created.
    const firstCreatedAt = Date.now();
    for (const [index, person] of listPeople(registration, members).entries()) {
      await tx.person.create({
        data: { ...person, clubId: event.clubId, membershipId: membership.id, createdAt: new Date(firstCreatedAt + index) }
      });
    }
    await markProcessed(tx, event);
    logger.info("Registration became a membership", {
      eventId: event.id,
      membershipId: membership.id,
      reviewReasons: reviewReasons.join(",")
    });
    return membership.id;
  });
};

const jsonList = (value: Prisma.JsonValue | undefined): Prisma.JsonArray => (Array.isArray(value) ? value : []);

/** Returns false when this contact has no membership for the season yet. */
const settleRepeatedRegistration = (
  event: StoredRegistrationEvent,
  registration: Registration,
  seasonYear: number
): Promise<boolean> =>
  prisma.$transaction(async (tx) => {
    const key = { clubId: event.clubId, ghlContactId: registration.contactId, seasonYear };
    // Locked, so two changed deliveries at once cannot overwrite each other's event id.
    await tx.$queryRaw`
      SELECT id FROM memberships
      WHERE club_id = ${key.clubId} AND ghl_contact_id = ${key.ghlContactId} AND season_year = ${seasonYear}
      FOR UPDATE`;
    const membership = await tx.membership.findUnique({
      where: { clubId_ghlContactId_seasonYear: key },
      select: { id: true, paymentData: true }
    });
    if (!membership) return false;

    const paymentData = (membership.paymentData ?? {}) as Prisma.JsonObject;
    const submittedAgainEventIds = jsonList(paymentData.submittedAgainEventIds);
    const isChanged = paymentData.registrationHash !== hashRegistration(registration);
    // The same event can be processed twice at once, and is then already in the list.
    if (isChanged && !submittedAgainEventIds.includes(event.id)) {
      const reviewReasons = jsonList(paymentData.reviewReasons);
      await tx.membership.update({
        where: { id: membership.id },
        data: {
          paymentStatus: "needs_review",
          paymentData: {
            ...paymentData,
            reviewReasons: reviewReasons.includes("submitted_again")
              ? reviewReasons
              : [...reviewReasons, "submitted_again"],
            submittedAgainEventIds: [...submittedAgainEventIds, event.id]
          } as Prisma.InputJsonObject
        }
      });
      logger.info("Registration submitted again with changes", { eventId: event.id, membershipId: membership.id });
    }
    await markProcessed(tx, event);
    return true;
  });

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

const runIntake = async (event: StoredRegistrationEvent): Promise<IntakeOutcome> => {
  const read = readRegistration(event.rawPayload);
  if ("unreadableField" in read) return failed(`unreadable_registration: ${read.unreadableField}`);
  const { registration } = read;

  const saved = await prisma.clubSettings.findUnique({ where: { clubId: event.clubId } });
  const pricing = saved && withMembershipTypes(saved);
  // Unfinished pricing counts as none. The household is saved either way.
  const settings = isPricingComplete(pricing) ? pricing : null;
  const seasonYear = settings?.seasonYear ?? guessSeasonYear(event.receivedAt);

  if (await settleRepeatedRegistration(event, registration, seasonYear)) return PROCESSED;
  try {
    const membershipId = await createHousehold(event, registration, settings, seasonYear);
    // After the household is saved, so a problem with the link cannot undo it.
    await prepareHouseholdLink({ clubId: event.clubId, membershipId });
    // Not awaited, so GoHighLevel's webhook gets its answer at once.
    void confirmPaymentInBackground(membershipId);
    return PROCESSED;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }

  // Either the same registration arrived twice at once, or the contact already belongs to a person
  // in this club, such as last season's.
  return (await settleRepeatedRegistration(event, registration, seasonYear))
    ? PROCESSED
    : failed("contact_already_in_club");
};

const loadUnprocessedEvent = async (eventId: string): Promise<StoredRegistrationEvent | null> => {
  const event = await prisma.webhookEvent.findFirst({
    where: { id: eventId, endpoint: REGISTRATION_ENDPOINT, status: { not: "PROCESSED" } },
    select: { id: true, clubId: true, receivedAt: true, rawPayload: true }
  });
  return event?.clubId ? { ...event, clubId: event.clubId } : null;
};

/**
 * Turns a stored registration into a household. Used when one arrives and when a Venderly admin
 * processes it again. Does nothing for an event that is already processed.
 * Never throws: what went wrong is kept on the event, so read the event to learn how it went.
 */
export const processRegistrationEvent = async (eventId: string): Promise<void> => {
  let outcome: IntakeOutcome;
  try {
    const event = await loadUnprocessedEvent(eventId);
    if (!event) return;
    outcome = await runIntake(event);
  } catch (error) {
    // Only the kind of error: a database message can repeat the family's details.
    const cause = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : error instanceof Error ? error.name : "Unknown";
    logger.error("Registration processing failed", { eventId, cause });
    outcome = failed("processing_error");
  }
  if (outcome.status === "PROCESSED") return;

  try {
    await prisma.webhookEvent.updateMany({
      // Another run may have succeeded meanwhile. Its result stands.
      where: { id: eventId, status: { not: "PROCESSED" } },
      data: { status: "FAILED", errorMessage: outcome.reason, processedAt: new Date() }
    });
    logger.warn("Registration was not turned into a membership", { eventId, reason: outcome.reason });
  } catch {
    logger.error("Could not mark the registration as failed", { eventId, reason: outcome.reason });
  }
};
