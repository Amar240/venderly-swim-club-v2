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
  totalCents: number;
  payments: { amountCents: number; paidAt: Date }[];
};

const countOf = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** What a family registered for and has paid, in plain words. */
export const buildRegistrationReceipt = ({
  clubName,
  seasonYear,
  membershipType,
  adults,
  children,
  totalCents,
  payments
}: ReceiptDetails): { subject: string; body: string } => {
  const people =
    adults === null || children === null
      ? []
      : [`It covers ${countOf(adults, "adult", "adults")} and ${countOf(children, "child", "children")}.`];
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
