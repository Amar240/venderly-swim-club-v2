import type { Prisma } from "@prisma/client";

/**
 * The source of a check-in that holds only guests. It has no person, and it must not be counted as one.
 * A missing person is not enough to tell: a member's old check-ins lose theirs when the member is deleted.
 */
export const GUESTS_ONLY_SOURCE = "gate_guests";

export const isGuestGroup = ({ source }: { source?: string }): boolean => source === GUESTS_ONLY_SOURCE;

type Name = { firstName: string; lastName: string };

/** "Reyes Family", after the account holder, who comes first. */
export const nameHousehold = ([accountHolder]: Name[]): string =>
  `${accountHolder ? accountHolder.lastName || accountHolder.firstName : "Unknown"} Family`;

/** "Reyes Family guests" */
export const nameGuestGroup = (membership: { persons: Name[] } | null | undefined): string =>
  `${nameHousehold(membership?.persons ?? [])} guests`;

/** What nameGuestGroup needs. */
export const accountHolderFirst = {
  orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  take: 1,
  select: { firstName: true, lastName: true }
} satisfies Prisma.Membership$personsArgs;
