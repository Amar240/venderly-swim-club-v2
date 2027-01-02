import type { Prisma } from "@prisma/client";
import { GhlError } from "../lib/ghlClient";
import { REGISTRATION_SOURCE } from "../lib/household";
import { buildLinkAddress } from "../lib/householdLinks";
import { logger } from "../lib/logger";
import { MailerConfigError, sendMail } from "../lib/mailer";
import {
  describeWelcomeEmail,
  getMemberEmailVia,
  getWelcomeStanding,
  hasTriesLeft,
  isBeingSent,
  isReadyForNextTry,
  type MemberEmailError,
  type MemberEmailKind,
  type MemberEmailVia,
  type WelcomeEmail
} from "../lib/memberEmailRules";
import { buildMemberEmail } from "../lib/memberEmailText";
import { buildRegistrationReference } from "../lib/memberReceipt";
import { prisma } from "../lib/prisma";
import { isIntegrationKeyUsable } from "../lib/secretBox";
import { reserveAttempt } from "../lib/signInLimits";
import { HttpError } from "../middleware/errorHandler";
import { connectClub } from "./ghlConnection";
import { getLinkToken, type HouseholdKey } from "./householdLinks";

/*
 * Emails to families that carry their private link. Neither the log nor member_emails ever holds an
 * address, the link or the text.
 */

const MAX_PER_RUN = 100;

const trySelect = { status: true, error: true, createdAt: true } satisfies Prisma.MemberEmailSelect;
const newestFirst = { createdAt: "desc" } satisfies Prisma.MemberEmailOrderByWithRelationInput;
const triesOf = (kind: MemberEmailKind) => ({ where: { kind }, orderBy: newestFirst, select: trySelect });

const recipientSelect = {
  id: true,
  clubId: true,
  status: true,
  seasonYear: true,
  createdAt: true,
  ghlContactId: true,
  club: { select: { name: true, contactEmail: true, welcomeEmailsStartedAt: true } },
  persons: {
    where: { status: "ACTIVE" },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }],
    take: 1,
    select: { firstName: true, email: true }
  }
} satisfies Prisma.MembershipSelect;

type Recipient = Prisma.MembershipGetPayload<{ select: typeof recipientSelect }>;
type StartedTry = { emailId: string; kind: MemberEmailKind; via: MemberEmailVia; recipient: Recipient };
type NotStarted = "not_found" | "not_active" | "being_sent" | "already_sent" | "no_tries_left";

/** A reason of our own for not sending. */
class MemberEmailFailure extends Error {
  public constructor(public readonly reason: MemberEmailError) {
    super(`Member email not sent: ${reason}`);
  }
}

const nameFailure = (error: unknown): MemberEmailError => {
  if (error instanceof MemberEmailFailure) return error.reason;
  if (error instanceof GhlError) return error.name;
  if (error instanceof MailerConfigError) return "not_configured";
  if (error instanceof HttpError) return error.code === "HOUSEHOLD_LINK_UNREADABLE" ? "link_unreadable" : "not_connected";
  return "unknown";
};

const nameCause = (error: unknown): string => (error instanceof Error ? error.name : "Unknown");

/**
 * Writes the try down before anything is sent, with the household locked, so that two servers or two
 * clicks cannot send the same email at once. `isAutomatic` sends one welcome email per household.
 */
const startTry = (
  membershipId: string,
  kind: MemberEmailKind,
  { clubId, isAutomatic }: { clubId?: string; isAutomatic: boolean }
): Promise<StartedTry | NotStarted> =>
  prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM memberships WHERE id = ${membershipId} FOR UPDATE`;
    const membership = await tx.membership.findFirst({
      where: { id: membershipId, clubId, source: REGISTRATION_SOURCE, club: { isActive: true } },
      select: { ...recipientSelect, memberEmails: triesOf(kind) }
    });
    if (!membership) return "not_found";
    const { memberEmails: tries, ...recipient } = membership;

    if (kind === "welcome" && recipient.status !== "ACTIVE") return "not_active";
    if (isBeingSent(tries, Date.now())) return "being_sent";
    if (isAutomatic && tries.some(({ status }) => status === "sent")) return "already_sent";
    if (isAutomatic && !hasTriesLeft(tries, recipient.club.welcomeEmailsStartedAt)) return "no_tries_left";

    const via = getMemberEmailVia();
    const { id: emailId } = await tx.memberEmail.create({
      data: { clubId: recipient.clubId, membershipId, kind, via, status: "failed", error: "not_finished" satisfies MemberEmailError },
      select: { id: true }
    });
    return { emailId, kind, via, recipient };
  });

/** Resolves with GoHighLevel's message id, if there is one. */
const deliver = async ({ kind, via, recipient }: StartedTry): Promise<string | null> => {
  const { id: membershipId, clubId, club, ghlContactId, persons } = recipient;
  if (!isIntegrationKeyUsable()) throw new MemberEmailFailure("not_configured");
  const address = buildLinkAddress(await getLinkToken({ clubId, membershipId }));
  if (!address) throw new MemberEmailFailure("not_configured");

  const [payer] = persons;
  const mail = buildMemberEmail({
    kind,
    clubName: club.name,
    firstName: payer?.firstName ?? "there",
    reference: buildRegistrationReference(recipient.seasonYear ?? recipient.createdAt.getUTCFullYear(), membershipId),
    address,
    contactEmail: club.contactEmail
  });

  if (via === "ghl") {
    if (!ghlContactId) throw new MemberEmailFailure("no_address");
    const { client } = await connectClub(clubId);
    return client.sendEmailToContact(ghlContactId, mail.subject, mail.html);
  }

  if (!payer?.email) throw new MemberEmailFailure("no_address");
  try {
    await sendMail({ ...mail, to: payer.email });
  } catch (error) {
    // SES error messages can hold the address, so only the kind of failure goes on.
    throw error instanceof MailerConfigError ? error : new MemberEmailFailure("email_service_failed");
  }
  return null;
};

const finishTry = async (started: StartedTry): Promise<void> => {
  const { emailId, kind, via, recipient } = started;
  let result: { status: "sent"; error: null; messageId: string | null } | { status: "failed"; error: MemberEmailError };
  try {
    result = { status: "sent", error: null, messageId: await deliver(started) };
  } catch (error) {
    result = { status: "failed", error: nameFailure(error) };
  }
  // updateMany, because it does not fail when the household was deleted meanwhile.
  await prisma.memberEmail.updateMany({ where: { id: emailId }, data: result });
  const details = { membershipId: recipient.id, kind, via };
  if (result.status === "sent") logger.info("Member email sent", details);
  else logger.warn("Member email not sent", { ...details, error: result.error });
};

const sendAutomatically = async (membershipId: string, kind: MemberEmailKind): Promise<void> => {
  try {
    const started = await startTry(membershipId, kind, { isAutomatic: kind === "welcome" });
    if (typeof started !== "string") await finishTry(started);
  } catch (error) {
    // Only the kind of error: a database message can repeat the family's details.
    logger.error("Member email failed", { membershipId, kind, cause: nameCause(error) });
  }
};

/** For a household that just became active. Never throws, and does nothing when it was welcomed before. */
export const sendWelcomeEmailInBackground = (membershipId: string): Promise<void> =>
  sendAutomatically(membershipId, "welcome");

/** Active households that have no welcome email yet, longest waiting first. */
const listUnwelcomed = (clubId?: string) =>
  prisma.membership.findMany({
    where: {
      clubId,
      source: REGISTRATION_SOURCE,
      status: "ACTIVE",
      club: { isActive: true, isInternal: false },
      memberEmails: { none: { kind: "welcome", status: "sent" } }
    },
    orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
    select: { id: true, club: { select: { welcomeEmailsStartedAt: true } }, memberEmails: triesOf("welcome") }
  });

/** For the timed job. Starts no email after `lastStart`. */
export const sendDueWelcomeEmails = async (lastStart: number): Promise<void> => {
  const now = Date.now();
  const due = (await listUnwelcomed()).filter(
    ({ club, memberEmails }) =>
      getWelcomeStanding(memberEmails, club.welcomeEmailsStartedAt) === "due" && isReadyForNextTry(memberEmails, now)
  );
  let tried = 0;
  for (const { id } of due.slice(0, MAX_PER_RUN)) {
    if (Date.now() > lastStart) break;
    await sendWelcomeEmailInBackground(id);
    tried += 1;
  }
  if (due.length > 0) logger.info("Welcome emails completed", { tried, due: due.length });
};

export const readWelcomeEmail = async ({ clubId, membershipId }: HouseholdKey): Promise<WelcomeEmail> => {
  const [club, tries] = await Promise.all([
    prisma.club.findUnique({ where: { id: clubId }, select: { welcomeEmailsStartedAt: true } }),
    prisma.memberEmail.findMany({ ...triesOf("welcome"), where: { clubId, membershipId, kind: "welcome" } })
  ]);
  return describeWelcomeEmail(tries, club?.welcomeEmailsStartedAt ?? null, Date.now());
};

/** For a club admin, who may send it again although it was sent, or although its tries ran out. */
export const sendWelcomeEmailAgain = async ({ clubId, membershipId }: HouseholdKey): Promise<WelcomeEmail> => {
  const started = await startTry(membershipId, "welcome", { clubId, isAutomatic: false });
  if (started === "being_sent") {
    throw new HttpError(409, "WELCOME_EMAIL_BEING_SENT", "This email is being sent now. Wait a minute, then check again.");
  }
  if (started === "not_active") {
    throw new HttpError(409, "MEMBERSHIP_NOT_ACTIVE", "The welcome email can be sent once this membership is active.");
  }
  if (typeof started === "string") throw new HttpError(404, "MEMBERSHIP_NOT_FOUND", "Membership was not found");
  await finishTry(started);
  return readWelcomeEmail({ clubId, membershipId });
};

/** What the club panel shows before and after "Send welcome emails" is pressed. */
export const readWelcomeProgress = async (clubId: string) => {
  const [club, unwelcomed, lastTry] = await Promise.all([
    prisma.club.findUniqueOrThrow({ where: { id: clubId }, select: { contactEmail: true, welcomeEmailsStartedAt: true } }),
    listUnwelcomed(clubId),
    prisma.memberEmail.findFirst({
      where: { clubId, OR: [{ error: null }, { error: { not: "not_finished" satisfies MemberEmailError } }] },
      orderBy: newestFirst,
      select: { error: true }
    })
  ]);
  const standings = unwelcomed.map(({ club: { welcomeEmailsStartedAt }, memberEmails }) =>
    getWelcomeStanding(memberEmails, welcomeEmailsStartedAt)
  );
  const count = (standing: (typeof standings)[number]) => standings.filter((found) => found === standing).length;
  return {
    contactEmail: club.contactEmail,
    isStarted: club.welcomeEmailsStartedAt !== null,
    waiting: count("waiting"),
    stopped: count("stopped"),
    due: count("due"),
    /** Why the newest email of this club failed, or null when it was sent. */
    lastError: lastTry?.error ?? null,
    // The same rule as payment confirmation: anything but exactly "test" means live.
    isTestMode: process.env.GHL_PAYMENT_MODE === "test"
  };
};

const tooManyRequests = (): HttpError =>
  new HttpError(429, "TOO_MANY_ATTEMPTS", "Too many links were requested. Try again later.");

/** In each club, the one household whose payer has this email. None when there are several. */
const findHouseholdsToRecover = async (email: string): Promise<string[]> => {
  const payers = await prisma.person.findMany({
    where: {
      isPrimary: true,
      status: "ACTIVE",
      email: { equals: email, mode: "insensitive" },
      membership: { source: REGISTRATION_SOURCE },
      club: { isActive: true, isInternal: false }
    },
    select: { email: true, clubId: true, membershipId: true }
  });
  const householdsByClub = new Map<string, Set<string>>();
  for (const payer of payers) {
    // Without regard to case, the database reads "_" in an email as any character.
    if (payer.email?.toLowerCase() !== email) continue;
    householdsByClub.set(payer.clubId, (householdsByClub.get(payer.clubId) ?? new Set()).add(payer.membershipId));
  }
  return [...householdsByClub.values()].flatMap((households) => (households.size === 1 ? [...households] : []));
};

/**
 * Sends a family its link again. `email` is in lower case. Never throws: the caller must answer the
 * same way whether or not anything was sent.
 */
export const sendRequestedLinks = async (email: string, ipAddress: string): Promise<void> => {
  try {
    await reserveAttempt([{ scope: "member_recover.ip", key: ipAddress }], tooManyRequests);
    for (const membershipId of await findHouseholdsToRecover(email)) {
      await reserveAttempt([{ scope: "member_recover.household", key: membershipId }], tooManyRequests);
      await sendAutomatically(membershipId, "link_requested");
    }
  } catch (error) {
    const cause = error instanceof HttpError ? error.code : nameCause(error);
    logger.warn("A requested link was not sent", { cause });
  }
};
