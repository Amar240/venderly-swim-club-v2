import { NEW_YORK_TIME_ZONE } from "./timezone";

const MEMBERSHIP_ID_CHARACTERS = 8;

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const longDate = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: NEW_YORK_TIME_ZONE });

/** The short reference a family can read out to the office, such as "GC27-1A2B3C4D". */
export const buildRegistrationReference = (seasonYear: number, membershipId: string): string => {
  const season = String(seasonYear % 100).padStart(2, "0");
  const id = membershipId.replace(/[^A-Za-z0-9]/g, "").slice(0, MEMBERSHIP_ID_CHARACTERS);
  return `GC${season}-${id}`.toUpperCase();
};

export type ReceiptDetails = {
  clubName: string;
  seasonYear: number;
  membershipType: string;
  adults: number | null;
  children: number | null;
  babysitters: number;
  totalCents: number;
  payments: { amountCents: number; paidAt: Date }[];
};

const countOf = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** "2 adults and 1 child", or "2 adults, 3 children and 1 babysitter" when there is one. */
const describePeople = (adults: number, children: number, babysitters: number): string => {
  const adultCount = countOf(adults, "adult", "adults");
  const childCount = countOf(children, "child", "children");
  return babysitters > 0
    ? `${adultCount}, ${childCount} and ${countOf(babysitters, "babysitter", "babysitters")}`
    : `${adultCount} and ${childCount}`;
};

/** What a family registered for and has paid, in plain words. */
export const buildRegistrationReceipt = ({
  clubName,
  seasonYear,
  membershipType,
  adults,
  children,
  babysitters,
  totalCents,
  payments
}: ReceiptDetails): { subject: string; body: string } => {
  const people =
    adults === null || children === null ? [] : [`It covers ${describePeople(adults, children, babysitters)}.`];
  const paid = payments.map(
    ({ amountCents, paidAt }) => `You paid ${dollars.format(amountCents / 100)} on ${longDate.format(paidAt)}.`
  );

  return {
    subject: `${seasonYear} ${clubName} registration`,
    body: [
      `Your membership for the ${seasonYear} season is "${membershipType}".`,
      ...people,
      `The total is ${dollars.format(totalCents / 100)}.`,
      ...(paid.length > 0 ? paid : ["We have not confirmed a payment yet."])
    ].join(" ")
  };
};
