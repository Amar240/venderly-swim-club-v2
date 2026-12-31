import { z } from "zod";

const SLUG_MAX_LENGTH = 50;

// Same limits as src/handlers/platform.ts. The server still checks everything.
const nameSchema = (what: string) =>
  z
    .string()
    .trim()
    .min(2, `Enter ${what} with at least 2 characters.`)
    .max(100, `Shorten ${what} to 100 characters or fewer.`);

export const inviteAdminSchema = z.object({
  adminName: nameSchema("the admin's name"),
  adminEmail: z.string().trim().toLowerCase().email("Enter a full email address, like name@example.com.")
});

export const inviteTeamMemberSchema = z.object({
  name: nameSchema("the name"),
  email: inviteAdminSchema.shape.adminEmail
});

export type InviteTeamMemberValues = z.infer<typeof inviteTeamMemberSchema>;

export const createClubSchema = inviteAdminSchema.extend({
  name: nameSchema("the club name"),
  slug: z
    .string()
    .trim()
    .min(3, "Enter a slug with at least 3 characters.")
    .max(SLUG_MAX_LENGTH, `Shorten the slug to ${SLUG_MAX_LENGTH} characters or fewer.`)
    .regex(/^[a-z0-9-]+$/, "Use only lowercase letters, numbers and hyphens."),
  ghlLocationId: z.string().trim().optional()
});

export type InviteAdminValues = z.infer<typeof inviteAdminSchema>;
export type CreateClubValues = z.infer<typeof createClubSchema>;

/** "St. José Swim Club" becomes "st-jose-swim-club". */
export const suggestSlug = (clubName: string): string =>
  clubName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/^-+|-+$/g, "");

type FieldConflict = { field: "slug" | "adminEmail" | "ghlLocationId"; message: string };

/** Finds the field a 409 answer is about, so the message can sit beside it. */
export const getFieldConflict = (errorCode: string | undefined): FieldConflict | null => {
  if (errorCode === "CLUB_SLUG_TAKEN") {
    return { field: "slug", message: "Another club already uses this slug. Choose a different one." };
  }
  if (errorCode === "STAFF_EMAIL_TAKEN") {
    return { field: "adminEmail", message: "This email already belongs to a staff member. Use a different one." };
  }
  if (errorCode === "GHL_LOCATION_TAKEN") {
    return { field: "ghlLocationId", message: "Another club already uses this location ID. Check it and try again." };
  }
  return null;
};
