import type { GuestCounts, GuestPass } from "./api";

export const NO_GUESTS: GuestCounts = { adults: 0, children: 0 };

export const countGuests = ({ adults, children }: GuestCounts): number => adults + children;

/** "2 adult, 1 child". A kind with none is left out. */
export const describeGuestCounts = ({ adults, children }: GuestCounts): string =>
  [adults > 0 ? `${adults} adult` : null, children > 0 ? `${children} child` : null].filter(Boolean).join(", ") || "None";

export const countAvailablePasses = (passes: GuestPass[]): GuestCounts => {
  const count = (kind: GuestPass["ticketType"]) =>
    passes.filter(({ ticketType, status }) => ticketType === kind && status === "available").length;
  return { adults: count("adult"), children: count("child") };
};

/** Never more guests than there are passes for, also after another tablet used some. */
export const limitGuests = (guests: GuestCounts, available: GuestCounts): GuestCounts => ({
  adults: Math.min(guests.adults, available.adults),
  children: Math.min(guests.children, available.children)
});

/** "Ana, Ben and 2 guests" */
export const describeWhoCameIn = (names: string[], guests: GuestCounts): string => {
  const guestCount = countGuests(guests);
  const all = guestCount > 0 ? [...names, guestCount === 1 ? "1 guest" : `${guestCount} guests`] : names;
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}`;
};
