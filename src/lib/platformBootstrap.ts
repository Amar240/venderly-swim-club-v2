import { Prisma } from "@prisma/client";
import { z } from "zod";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { createUnusablePinHash } from "./staffPins";

const HOME_CLUB = { name: "Venderly", slug: "venderly", isInternal: true };
// Any fixed number works, as long as nothing else in this database locks the same one.
const BOOTSTRAP_LOCK = 720_301;

const settingsSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  name: z
    .string()
    .trim()
    .max(100)
    .regex(/^\P{Cc}*$/u)
    .transform((name) => name || "Venderly admin")
});

type Outcome = "created" | "admin_exists" | "email_taken" | "club_unusable";

const createFirstAdmin = async (admin: { email: string; name: string }): Promise<Outcome> => {
  const passwordHash = await createUnusablePinHash();

  return prisma.$transaction(async (tx) => {
    // Servers starting together take turns here, so the second one sees the first one's admin.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BOOTSTRAP_LOCK}::bigint)`;

    if (await tx.staff.findFirst({ where: { isPlatformAdmin: true }, select: { id: true } })) return "admin_exists";
    // Raw because Prisma's case-insensitive match reads "_" in an address as "any character".
    const sameEmail = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM staff WHERE lower(email) = ${admin.email} LIMIT 1`;
    if (sameEmail.length > 0) return "email_taken";

    const existingClub = await tx.club.findUnique({
      where: { slug: HOME_CLUB.slug },
      select: { id: true, isInternal: true, isActive: true }
    });
    // A customer's club must never get a Venderly admin, and nobody can sign in to a closed one.
    if (existingClub && !(existingClub.isInternal && existingClub.isActive)) return "club_unusable";

    const club = existingClub ?? (await tx.club.create({ data: HOME_CLUB, select: { id: true } }));
    const staff = await tx.staff.create({
      data: { ...admin, clubId: club.id, role: "ADMIN", isPlatformAdmin: true, passwordHash },
      select: { id: true }
    });
    await tx.platformAuditLog.create({
      data: {
        actorStaffId: staff.id,
        action: "platform.bootstrap",
        targetType: "staff",
        targetId: staff.id,
        metadata: { slug: HOME_CLUB.slug, clubCreated: !existingClub }
      }
    });
    return "created";
  });
};

/** Creates the first Venderly admin from the environment. Never throws, so it cannot stop the server. */
export const bootstrapPlatformAdmin = async (appMode = process.env.APP_MODE): Promise<void> => {
  if (appMode === "demo" || !process.env.PLATFORM_BOOTSTRAP_EMAIL?.trim()) return;

  const settings = settingsSchema.safeParse({
    email: process.env.PLATFORM_BOOTSTRAP_EMAIL,
    name: process.env.PLATFORM_BOOTSTRAP_NAME ?? ""
  });
  if (!settings.success) {
    const setting = settings.error.issues[0]?.path[0] === "name" ? "NAME" : "EMAIL";
    logger.warn(`Platform bootstrap skipped: PLATFORM_BOOTSTRAP_${setting} is not valid`);
    return;
  }

  try {
    const outcome = await createFirstAdmin(settings.data);
    if (outcome === "created") {
      logger.info("Platform bootstrap created the first Venderly admin");
    } else if (outcome === "admin_exists") {
      logger.info("Platform bootstrap skipped: a Venderly admin already exists");
    } else if (outcome === "email_taken") {
      logger.warn("Platform bootstrap skipped: a staff member already uses PLATFORM_BOOTSTRAP_EMAIL");
    } else {
      logger.warn('Platform bootstrap skipped: the club with the slug "venderly" is a customer club or is closed');
    }
  } catch (error) {
    // Database error messages can contain the email address, so log only the type and code.
    logger.error("Platform bootstrap failed", {
      reason: error instanceof Error ? error.name : "Unknown error",
      code: error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined
    });
  }
};
