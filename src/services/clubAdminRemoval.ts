import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { SUPER_ADMIN_EMAIL } from "../lib/superAdmin";
import { HttpError } from "../middleware/errorHandler";

export type RemovalOutcome = "deleted" | "switched_off";

/**
 * Whether anything still names this person as the one who did it. The last five tables save a staff id
 * without a link to the staff table, so the database would not stop a delete that leaves them pointing at nobody.
 */
const hasHistory = async (
  tx: Prisma.TransactionClient,
  { id, lastSignInAt }: { id: string; lastSignInAt: Date | null }
): Promise<boolean> => {
  if (lastSignInAt) return true;
  const counts = await Promise.all([
    tx.checkinEvent.count({ where: { staffId: id } }),
    tx.memberEditLog.count({ where: { staffId: id } }),
    tx.platformAuditLog.count({ where: { actorStaffId: id } }),
    tx.loginCode.count({ where: { staffId: id, consumedAt: { not: null } } }),
    tx.clubSettings.count({ where: { updatedByStaffId: id } }),
    tx.clubSettingsChange.count({ where: { staffId: id } }),
    tx.clubIntegration.count({ where: { setByStaffId: id } }),
    tx.membershipPayment.count({ where: { confirmedByStaffId: id } }),
    tx.guestPass.count({ where: { grantedByStaffId: id } })
  ]);
  return counts.some((count) => count > 0);
};

/** Deletes an admin who never did anything, which frees the email. Anyone else is switched off and keeps it. */
export const removeClubAdmin = ({
  actorStaffId,
  clubId,
  staffId,
  mayRemoveLastAdmin
}: {
  actorStaffId: string;
  clubId: string;
  staffId: string;
  mayRemoveLastAdmin: boolean;
}): Promise<RemovalOutcome> =>
  prisma.$transaction(async (tx) => {
    // Locks every admin of the club, so two removals at once cannot both miss that one is the last.
    // It also makes a sign-in or check-in by this person wait until the history is counted.
    await tx.$queryRaw`SELECT id FROM staff WHERE club_id = ${clubId} AND role = 'ADMIN' ORDER BY id FOR UPDATE`;
    const admin = await tx.staff.findFirst({
      where: { id: staffId, clubId, role: "ADMIN" },
      select: { id: true, email: true, isActive: true, isPlatformAdmin: true, lastSignInAt: true, club: { select: { slug: true } } }
    });
    if (!admin) throw new HttpError(404, "ADMIN_NOT_FOUND", "Club admin was not found");
    if (admin.isPlatformAdmin) {
      throw new HttpError(409, "USE_TEAM_PAGE", "This person is a Venderly admin. Remove them on the Team page.");
    }

    const isUsed = await hasHistory(tx, admin);
    if (isUsed && !admin.isActive) {
      throw new HttpError(
        409,
        "ADMIN_ALREADY_SWITCHED_OFF",
        "This account is already switched off. It has history, so it is kept and its email stays in use."
      );
    }

    if (admin.isActive && !mayRemoveLastAdmin) {
      const others = await tx.staff.count({
        where: { clubId, role: "ADMIN", isActive: true, id: { not: staffId }, email: { not: SUPER_ADMIN_EMAIL } }
      });
      if (others === 0) {
        throw new HttpError(409, "LAST_CLUB_ADMIN", "This is the club's only active admin. Confirm that you want to remove them.");
      }
    }

    const outcome: RemovalOutcome = isUsed ? "switched_off" : "deleted";
    if (isUsed) await tx.staff.update({ where: { id: staffId }, data: { isActive: false } });
    else await tx.staff.delete({ where: { id: staffId } });
    await tx.platformAuditLog.create({
      data: {
        actorStaffId,
        action: "club.admin.removed",
        targetType: "staff",
        targetId: staffId,
        metadata: { clubId, slug: admin.club.slug, adminEmail: admin.email, outcome }
      }
    });
    return outcome;
  });
