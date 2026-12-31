import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { createUnusablePinHash } from "../lib/staffPins";
import { HttpError } from "../middleware/errorHandler";

/*
 * Inviting and removing Venderly admins. Every change takes the same lock, so the invite limit and
 * the last-admin rule also hold when two people act at once. Audit rows are only ever added.
 */

type Transaction = Prisma.TransactionClient;
type Invitee = { id: string; name: string; email: string };
export type TeamInvite = { member: Invitee; inviterName: string };

export const TEAM_ACTIONS = {
  invited: "platform.admin.invited",
  resent: "platform.admin.invite_resent",
  removed: "platform.admin.removed"
} as const;

// Any number that nothing else in this database locks. See JOB_LOCKS.
const TEAM_LOCK = 720_306;
const HOUR_MS = 60 * 60 * 1000;
const MAX_INVITES_PER_HOUR = 10;
const MAX_RESENDS_PER_PERSON = 3;

const memberSelect = { id: true, name: true, email: true } satisfies Prisma.StaffSelect;
const activeAdmin = { isPlatformAdmin: true, isActive: true, club: { isActive: true } } satisfies Prisma.StaffWhereInput;

const changeTeam = <T>(change: (tx: Transaction) => Promise<T>): Promise<T> =>
  prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TEAM_LOCK}::bigint)`;
    return change(tx);
  });

/** The person asking may have been removed while they waited for the lock. */
const readActor = async (tx: Transaction, actorStaffId: string): Promise<{ name: string }> => {
  const actor = await tx.staff.findFirst({ where: { id: actorStaffId, ...activeAdmin }, select: { name: true } });
  if (!actor) throw new HttpError(401, "INVALID_AUTH_TOKEN", "This session has ended");
  return actor;
};

const findMember = async (tx: Transaction, staffId: string) => {
  const member = await tx.staff.findFirst({
    where: { id: staffId, isPlatformAdmin: true, isActive: true },
    select: { ...memberSelect, accountPasswordHash: true }
  });
  if (!member) throw new HttpError(404, "TEAM_MEMBER_NOT_FOUND", "Venderly admin was not found");
  return member;
};

const audit = (tx: Transaction, actorStaffId: string, action: string, { id, email }: { id: string; email: string }) =>
  tx.platformAuditLog.create({
    data: { actorStaffId, action, targetType: "staff", targetId: id, metadata: { email } }
  });

const countInvites = (tx: Transaction, where: Prisma.PlatformAuditLogWhereInput): Promise<number> =>
  tx.platformAuditLog.count({ where: { ...where, createdAt: { gt: new Date(Date.now() - HOUR_MS) } } });

const assertInvitesLeft = async (tx: Transaction): Promise<void> => {
  const sent = await countInvites(tx, { action: { in: [TEAM_ACTIONS.invited, TEAM_ACTIONS.resent] } });
  if (sent >= MAX_INVITES_PER_HOUR) {
    throw new HttpError(
      429,
      "TEAM_INVITE_LIMIT",
      `The team already sent ${MAX_INVITES_PER_HOUR} invites in the last hour. Please try again later.`
    );
  }
};

type EmailOwner = { id: string; isActive: boolean; isPlatformAdmin: boolean; clubName: string; isInternal: boolean };

/** Raw, because older rows can hold capitals, and Prisma's own match reads "_" as "any character". */
const findEmailOwner = async (tx: Transaction, email: string): Promise<EmailOwner | undefined> => {
  const [owner] = await tx.$queryRaw<EmailOwner[]>`
    SELECT s.id, s.is_active AS "isActive", s.is_platform_admin AS "isPlatformAdmin",
           c.name AS "clubName", c.is_internal AS "isInternal"
    FROM staff s JOIN clubs c ON c.id = s.club_id
    WHERE lower(s.email) = ${email} LIMIT 1`;
  return owner;
};

const emailTaken = ({ clubName, isActive }: EmailOwner): HttpError =>
  new HttpError(
    409,
    "STAFF_EMAIL_TAKEN",
    `This email is already on the staff of ${clubName}${isActive ? "" : " (switched off)"}. Use a different one.`
  );

export const inviteTeamMember = async (
  actorStaffId: string,
  { name, email }: { name: string; email: string }
): Promise<TeamInvite> => {
  const passwordHash = await createUnusablePinHash();

  try {
    return await changeTeam(async (tx) => {
      const actor = await readActor(tx, actorStaffId);
      const owner = await findEmailOwner(tx, email);
      // Only someone who was removed from the team comes back on their old row. Nobody else's row gets the flag.
      const isFormerMember = owner?.isPlatformAdmin && owner.isInternal && !owner.isActive;
      if (owner && !isFormerMember) throw emailTaken(owner);
      await assertInvitesLeft(tx);

      const club = await tx.club.findFirst({
        where: { isInternal: true, isActive: true },
        orderBy: { createdAt: "asc" },
        select: { id: true }
      });
      if (!club) throw new HttpError(409, "INTERNAL_CLUB_MISSING", "Venderly's own club was not found or is closed");

      const member = owner
        ? await tx.staff.update({
            where: { id: owner.id },
            data: { name, role: "ADMIN", isActive: true, passwordHash, accountPasswordHash: null },
            select: memberSelect
          })
        : await tx.staff.create({
            data: { name, email, clubId: club.id, role: "ADMIN", isPlatformAdmin: true, passwordHash },
            select: memberSelect
          });
      await audit(tx, actorStaffId, TEAM_ACTIONS.invited, member);
      return { member, inviterName: actor.name };
    });
  } catch (error) {
    // A club can add the same email at this very moment, because clubs do not take the team's lock.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new HttpError(409, "STAFF_EMAIL_TAKEN", "This email is already on a club's staff. Use a different one.");
    }
    throw error;
  }
};

export const resendTeamInvite = (actorStaffId: string, staffId: string): Promise<TeamInvite> =>
  changeTeam(async (tx) => {
    const actor = await readActor(tx, actorStaffId);
    const { accountPasswordHash, ...member } = await findMember(tx, staffId);
    if (accountPasswordHash) {
      throw new HttpError(409, "ALREADY_SIGNED_IN", "This person has already signed in, so they do not need an invite.");
    }

    const resent = await countInvites(tx, { action: TEAM_ACTIONS.resent, targetId: staffId });
    if (resent >= MAX_RESENDS_PER_PERSON) {
      throw new HttpError(
        429,
        "TOO_MANY_INVITES",
        `This invite was already resent ${MAX_RESENDS_PER_PERSON} times in the last hour. Please try again later.`
      );
    }
    await assertInvitesLeft(tx);

    await audit(tx, actorStaffId, TEAM_ACTIONS.resent, member);
    return { member, inviterName: actor.name };
  });

/** Switches the account off. jwtAuth and every sign-in step check that, so it takes effect at once. */
export const removeTeamMember = (actorStaffId: string, staffId: string): Promise<void> =>
  changeTeam(async (tx) => {
    if (staffId === actorStaffId) {
      throw new HttpError(409, "CANNOT_REMOVE_SELF", "You cannot remove yourself. Ask another Venderly admin to do it.");
    }
    const member = await findMember(tx, staffId);
    if ((await tx.staff.count({ where: { ...activeAdmin, id: { not: staffId } } })) === 0) {
      throw new HttpError(409, "LAST_PLATFORM_ADMIN", "The last Venderly admin cannot be removed.");
    }
    await readActor(tx, actorStaffId);

    await tx.staff.update({ where: { id: staffId }, data: { isActive: false } });
    await audit(tx, actorStaffId, TEAM_ACTIONS.removed, member);
  });

export const listTeam = async () => {
  const members = await prisma.staff.findMany({
    where: { isPlatformAdmin: true, isActive: true },
    orderBy: { createdAt: "asc" },
    select: { ...memberSelect, accountPasswordHash: true, createdAt: true, lastSignInAt: true }
  });
  const invites = await prisma.platformAuditLog.findMany({
    where: { action: TEAM_ACTIONS.invited, targetId: { in: members.map(({ id }) => id) } },
    orderBy: { createdAt: "desc" },
    select: { targetId: true, createdAt: true, actorStaff: { select: { name: true } } }
  });

  return members.map(({ accountPasswordHash, createdAt, ...member }) => {
    // The newest one, because someone can be removed and invited again.
    const invite = invites.find(({ targetId }) => targetId === member.id);
    return {
      ...member,
      // A Venderly admin's first sign-in ends with saving a password.
      status: accountPasswordHash ? "active" : "invited",
      addedAt: invite?.createdAt ?? createdAt,
      // Null for the first admin, who was made when the server was set up.
      addedBy: invite?.actorStaff.name ?? null
    };
  });
};
