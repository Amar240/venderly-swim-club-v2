import { z } from "zod";
import type { PricingInput } from "./api";
import { normalizeTypeName, type PricingRules } from "./pricing";

const MAX_PRICE_CENTS = 1_000_000;
export const MAX_MEMBERSHIP_TYPES = 8;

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

/** Always with cents, "$902.00", for money that was really paid. */
export const formatPaidDollars = (cents: number): string =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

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

const TYPE_NAME_MESSAGE = "Enter a name of 1 to 80 characters.";

const membershipType = z.object({
  name: z.string().trim().min(1, TYPE_NAME_MESSAGE).max(80, TYPE_NAME_MESSAGE),
  bondCents: price(),
  trial: z.boolean()
});

const membershipTypes = z
  .array(membershipType)
  .min(1)
  .max(MAX_MEMBERSHIP_TYPES)
  .superRefine((types, context) => {
    const names = types.map(({ name }) => normalizeTypeName(name));
    names.forEach((name, index) => {
      if (names.indexOf(name) === index) return;
      context.addIssue({
        code: "custom",
        path: [index, "name"],
        message: "Another type has this name. Enter a different one."
      });
    });
  });

/** Same limits as src/handlers/clubSettings.ts. The server still checks everything. */
export const createPricingFormSchema = (thisYear: number) =>
  z.object({
    seasonYear: textField(parseWhole, thisYear, thisYear + 2, `Enter a year from ${thisYear} to ${thisYear + 2}.`),
    firstMemberCents: price(),
    additionalMemberCents: price(),
    maxAdults: textField(parseWhole, 1, 6, "Enter a whole number from 1 to 6."),
    maxChildren: textField(parseWhole, 0, 12, "Enter a whole number from 0 to 12."),
    childMaxAge: textField(parseWhole, 0, 25, "Enter a whole number from 0 to 25."),
    membershipTypes,
    ownerNowCents: price(),
    babysitterPriceCents: price(),
    babysitterLimit: textField(parseWhole, 0, 5, "Enter a whole number from 0 to 5."),
    adultAsChildFeeCents: price(),
    guestPassAdultCents: price(),
    guestPassChildCents: price()
  });

type TextFieldName = Exclude<keyof PricingInput, "membershipTypes">;
export type MembershipTypeValues = { name: string; bondCents: string; trial: boolean };

/** What is typed in each field. Prices are in dollars here, and become cents when the form is read. */
export type PricingFormValues = Record<TextFieldName, string> & { membershipTypes: MembershipTypeValues[] };

export const BLANK_MEMBERSHIP_TYPE: MembershipTypeValues = { name: "", bondCents: "", trial: false };

const isPriceField = (field: string): boolean => field.endsWith("Cents");

const TEXT_FIELDS = Object.keys(createPricingFormSchema(0).omit({ membershipTypes: true }).shape) as TextFieldName[];

export const toFormValues = (pricing: PricingInput | null): PricingFormValues => {
  const texts = Object.fromEntries(
    TEXT_FIELDS.map((field) => {
      if (!pricing) return [field, ""];
      return [field, isPriceField(field) ? formatDollars(pricing[field]) : String(pricing[field])];
    })
  ) as Record<TextFieldName, string>;
  const types = (pricing?.membershipTypes ?? []).map(({ name, bondCents, trial }) => ({
    name,
    bondCents: formatDollars(bondCents),
    trial
  }));
  // At least one type is needed, so an empty list starts with a row to fill in.
  return { ...texts, membershipTypes: types.length > 0 ? types : [BLANK_MEMBERSHIP_TYPE] };
};

const countTypeChanges = (typed: MembershipTypeValues[], saved: MembershipTypeValues[]): number => {
  const read = ({ name, bondCents, trial }: MembershipTypeValues) =>
    JSON.stringify([name.trim(), parseDollars(bondCents) ?? bondCents.trim(), trial]);
  const now = typed.map(read);
  const before = saved.map(read);
  const added = now.filter((type) => !before.includes(type)).length;
  const gone = before.filter((type) => !now.includes(type)).length;
  // An edited row is both added and gone, and counts once. A new order or a repeated row is one change.
  return Math.max(added, gone) || (now.join() === before.join() ? 0 : 1);
};

/**
 * How many fields differ from what was saved, with each membership type counted as one field.
 * "250" and "$250.00" are the same price.
 */
export const countChanges = (typed: PricingFormValues, saved: PricingFormValues): number => {
  const read = (field: TextFieldName, text: string) =>
    (isPriceField(field) ? parseDollars(text) : parseWhole(text)) ?? text.trim();
  const changedTexts = TEXT_FIELDS.filter((field) => read(field, typed[field]) !== read(field, saved[field]));
  return changedTexts.length + countTypeChanges(typed.membershipTypes, saved.membershipTypes);
};

const exampleSchema = createPricingFormSchema(0).pick({
  firstMemberCents: true,
  additionalMemberCents: true,
  maxAdults: true,
  maxChildren: true,
  ownerNowCents: true,
  babysitterPriceCents: true,
  babysitterLimit: true
});

/**
 * The prices the worked example needs, or null while one of them is missing or not valid. A
 * membership type that is still being typed is left out, so the example stays while a row is added.
 */
export const readExampleRules = (typed: PricingFormValues): PricingRules | null => {
  const result = exampleSchema.safeParse(typed);
  const types = typed.membershipTypes.flatMap((row) => membershipType.safeParse(row).data ?? []);
  return result.success && types.length > 0 ? { ...result.data, membershipTypes: types } : null;
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** "2 adults, 2 children and 1 babysitter" */
export const describeHousehold = (adults: number, children: number, babysitters: number): string => {
  const parts = [
    adults > 0 && plural(adults, "adult", "adults"),
    children > 0 && plural(children, "child", "children"),
    babysitters > 0 && plural(babysitters, "babysitter", "babysitters")
  ].filter((part): part is string => part !== false);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : (parts[0] ?? "");
};
