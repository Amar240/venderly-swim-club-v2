import { CHANGED_BY } from "../lib/editLog";
import { REGISTRATION_SOURCE } from "../lib/household";
import { createLinkToken, hashLinkToken } from "../lib/householdLinks";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";
import { openSecret, sealSecret, type SealedSecret } from "../lib/secretBox";
import { HttpError } from "../middleware/errorHandler";

export type HouseholdKey = { clubId: string; membershipId: string };

const linkOwner = (clubId: string) => ({ clubId, provider: "household-link" });
const sealedFields = { ciphertext: true, iv: true, authTag: true, keyVersion: true } as const;

const householdNotFound = (): HttpError => new HttpError(404, "MEMBERSHIP_NOT_FOUND", "Membership was not found");

const sealNewToken = (clubId: string) => {
  const token = createLinkToken();
  return { token, saved: { tokenHash: hashLinkToken(token), ...sealSecret(token, linkOwner(clubId)) } };
};

const openToken = (sealed: SealedSecret, clubId: string): string => {
  try {
    return openSecret(sealed, linkOwner(clubId));
  } catch {
    throw new HttpError(
      409,
      "HOUSEHOLD_LINK_UNREADABLE",
      "The saved link can no longer be read. Replace it, then send the family the new one."
    );
  }
};

/** The token of a registered household's link. Makes the link when there is none yet. */
export const getLinkToken = async ({ clubId, membershipId }: HouseholdKey): Promise<string> => {
  const readHousehold = () =>
    prisma.membership.findFirst({
      where: { id: membershipId, clubId, source: REGISTRATION_SOURCE },
      select: { householdLink: { select: sealedFields } }
    });

  let household = await readHousehold();
  if (household && !household.householdLink) {
    // Two requests can come at the same moment. The first one's token is kept, so read it back.
    await prisma.householdLink.createMany({
      data: [{ clubId, membershipId, ...sealNewToken(clubId).saved }],
      skipDuplicates: true
    });
    household = await readHousehold();
  }
  if (!household?.householdLink) throw householdNotFound();
  return openToken(household.householdLink, clubId);
};

/** For intake. Never throws: a registration must not be lost over a link, which is also made on first need. */
export const prepareHouseholdLink = async (household: HouseholdKey): Promise<void> => {
  try {
    await getLinkToken(household);
  } catch (error) {
    logger.warn("The household's link was not made yet", {
      membershipId: household.membershipId,
      cause: error instanceof Error ? error.name : "Unknown"
    });
  }
};

/** Gives the household a new link. The old one stops working at once. */
export const replaceHouseholdLink = async (
  { clubId, membershipId }: HouseholdKey,
  staffId: string
): Promise<string> => {
  const { token, saved } = sealNewToken(clubId);

  await prisma.$transaction(async (tx) => {
    const household = await tx.membership.findFirst({
      where: { id: membershipId, clubId, source: REGISTRATION_SOURCE },
      select: {
        persons: {
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
          take: 1,
          select: { firstName: true, lastName: true }
        }
      }
    });
    if (!household) throw householdNotFound();
    const [payer] = household.persons;

    await tx.householdLink.upsert({
      where: { membershipId },
      create: { clubId, membershipId, ...saved },
      update: { ...saved, replacedAt: new Date() }
    });
    await tx.memberEditLog.create({
      data: {
        clubId,
        changedBy: CHANGED_BY.staff,
        staffId,
        targetType: "household_link_replace",
        membershipId,
        targetLabel: payer ? `${payer.firstName} ${payer.lastName}`.trim() : "Membership",
        // Says that the link changed, never which token it had or has.
        changes: { memberSiteLink: { from: "Old link", to: "New link" } }
      }
    });
  });
  return token;
};

/** The household a token opens, or null for an unknown or replaced one, or a club that is switched off. */
export const findHouseholdByToken = async (token: string): Promise<HouseholdKey | null> => {
  const link = await prisma.householdLink.findFirst({
    where: { tokenHash: hashLinkToken(token), club: { isActive: true } },
    select: { clubId: true, membershipId: true, membership: { select: { clubId: true } } }
  });
  // A link must never lead into another club's household, even if its row was written wrongly.
  if (!link || link.membership.clubId !== link.clubId) return null;
  return { clubId: link.clubId, membershipId: link.membershipId };
};
