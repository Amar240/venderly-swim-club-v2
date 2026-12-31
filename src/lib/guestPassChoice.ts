export type GuestCounts = { adults: number; children: number };
export type TicketType = "adult" | "child";
type AvailablePass = { id: string; ticketType: string; createdAt: Date };

export const NO_GUESTS: GuestCounts = { adults: 0, children: 0 };

export const countGuests = ({ adults, children }: GuestCounts): number => adults + children;

export const countByKind = (passes: { ticketType: string }[]): GuestCounts => ({
  adults: passes.filter(({ ticketType }) => ticketType === "adult").length,
  children: passes.filter(({ ticketType }) => ticketType === "child").length
});

/** The passes to use, oldest first within each kind. Null when there are not enough of a kind. */
export const chooseGuestPasses = (available: AvailablePass[], guests: GuestCounts): string[] | null => {
  // Passes granted together have the same date, so the id keeps the order fixed.
  const oldestFirst = [...available].sort(
    (first, second) => first.createdAt.getTime() - second.createdAt.getTime() || first.id.localeCompare(second.id)
  );
  const choose = (kind: TicketType, count: number): string[] =>
    oldestFirst.filter(({ ticketType }) => ticketType === kind).slice(0, count).map(({ id }) => id);

  const chosen = [...choose("adult", guests.adults), ...choose("child", guests.children)];
  return chosen.length === countGuests(guests) ? chosen : null;
};

const describeLeft = (left: number, kind: TicketType): string => {
  if (left === 0) return `No ${kind} guest passes are left.`;
  return left === 1 ? `Only 1 ${kind} guest pass is left.` : `Only ${left} ${kind} guest passes are left.`;
};

/** Says how many passes are left of each kind there are too few of. */
export const describeShortage = (available: GuestCounts, guests: GuestCounts): string =>
  [
    guests.adults > available.adults ? describeLeft(available.adults, "adult") : null,
    guests.children > available.children ? describeLeft(available.children, "child") : null
  ]
    .filter((message) => message !== null)
    .join(" ");
