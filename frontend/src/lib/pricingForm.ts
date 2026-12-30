import { z } from "zod";
import type { PricingInput } from "./api";

const MAX_PRICE_CENTS = 1_000_000;

/** "$1,240" becomes 124000 cents. Null when it is not an amount in dollars and cents. */
export const parseDollars = (text: string): number | null => {
  const match = /^\$?\s*(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  // Read as whole dollars and whole cents, because decimals such as 19.99 * 100 do not come out exact.
  return Number(match[1].replace(/,/g, "")) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
};

/** 124000 cents becomes "$1,240". Cents show only when there are some. */
export const formatDollars = (cents: number): string =>
  (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2
  });

const parseWhole = (text: string): number | null => (/^\d+$/.test(text.trim()) ? Number(text) : null);

const textField = (parse: (text: string) => number | null, min: number, max: number, message: string) =>
  z.string().transform((text, context) => {
    const value = parse(text);
    if (value !== null && value >= min && value <= max) return value;
    context.addIssue({ code: "custom", message });
    return z.NEVER;
  });

const price = () =>
  textField(parseDollars, 0, MAX_PRICE_CENTS, "Enter a price from $0 to $10,000, like $250 or $12.50.");

/** Same limits as src/handlers/clubSettings.ts. The server still checks everything. */
export const createPricingFormSchema = (thisYear: number) =>
  z.object({
    seasonYear: textField(parseWhole, thisYear, thisYear + 2, `Enter a year from ${thisYear} to ${thisYear + 2}.`),
    adultPriceCents: price(),
    childPriceCents: price(),
    childMaxAge: textField(parseWhole, 0, 25, "Enter a whole number from 0 to 25."),
    maxMembers: textField(parseWhole, 1, 20, "Enter a whole number from 1 to 20."),
    babysitterPriceCents: price(),
    babysitterLimit: textField(parseWhole, 0, 5, "Enter a whole number from 0 to 5."),
    guestPassAdultCents: price(),
    guestPassChildCents: price()
  });

/** What is typed in each field. Prices are in dollars here, and become cents when the form is read. */
export type PricingFormValues = Record<keyof PricingInput, string>;

const isPriceField = (field: string): boolean => field.endsWith("Cents");

const FIELDS = Object.keys(createPricingFormSchema(0).shape) as (keyof PricingInput)[];

export const toFormValues = (pricing: PricingInput | null): PricingFormValues =>
  Object.fromEntries(
    FIELDS.map((field) => {
      if (!pricing) return [field, ""];
      return [field, isPriceField(field) ? formatDollars(pricing[field]) : String(pricing[field])];
    })
  ) as PricingFormValues;

/** How many fields differ from what was saved. "250" and "$250.00" are the same price. */
export const countChanges = (typed: PricingFormValues, saved: PricingFormValues): number => {
  const read = (field: keyof PricingInput, text: string) =>
    (isPriceField(field) ? parseDollars(text) : parseWhole(text)) ?? text.trim();
  return FIELDS.filter((field) => read(field, typed[field]) !== read(field, saved[field])).length;
};

/** The prices the worked example needs, or null while one of them is missing or not valid. */
export const readExampleRules = (typed: PricingFormValues) => {
  const { adultPriceCents, childPriceCents, childMaxAge, maxMembers, babysitterPriceCents, babysitterLimit } =
    createPricingFormSchema(0).shape;
  const result = z
    .object({ adultPriceCents, childPriceCents, childMaxAge, maxMembers, babysitterPriceCents, babysitterLimit })
    .safeParse(typed);
  return result.success ? result.data : null;
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** "2 adults, 2 children and 1 babysitter pass" */
export const describeHousehold = (adults: number, children: number, babysitters: number): string => {
  const parts = [
    adults > 0 && plural(adults, "adult", "adults"),
    children > 0 && plural(children, "child", "children"),
    babysitters > 0 && plural(babysitters, "babysitter pass", "babysitter passes")
  ].filter((part): part is string => part !== false);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : (parts[0] ?? "");
};
