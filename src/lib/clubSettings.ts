import type { Prisma } from "@prisma/client";
import type { MembershipType } from "./pricing";

/** The list is only ever written through createPricingSchema, or as [] by the migration. */
export const withMembershipTypes = <T extends { membershipTypes: Prisma.JsonValue }>(settings: T) => ({
  ...settings,
  membershipTypes: settings.membershipTypes as MembershipType[]
});
