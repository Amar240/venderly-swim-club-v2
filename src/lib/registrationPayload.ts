import { createHash } from "node:crypto";
import { z } from "zod";
import { splitEntries, splitMemberName } from "./registrationMembers";

export type ScheduledPayment = { date: string; cents: number };

export type Registration = {
  contactId: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  addressStreet: string | null;
  addressCity: string | null;
  addressState: string | null;
  addressPostalCode: string | null;
  addressCountry: string | null;
  typeName: string;
  ownerNow: boolean;
  membersText: string;
  adultCount: number;
  childCount: number;
  totalCents: number;
  plan: string | null;
  dueTodayCents: number | null;
  schedule: ScheduledPayment[];
  /** "Due Today" or "Payment Schedule" was filled in, but not in a form we can read. */
  paymentTermsUnreadable: boolean;
};

const OWNER_NOW = / \+ part owner now$/i;

/** Reads "902.00" as 90200. Works on the text, because a float can be a cent off. */
export const parseMoneyToCents = (text: string): number | null => {
  const [, dollars, cents = ""] = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text.trim()) ?? [];
  return dollars === undefined ? null : Number(dollars) * 100 + Number(cents.padEnd(2, "0"));
};

const parseSchedule = (text: string): ScheduledPayment[] | null => {
  const payments: ScheduledPayment[] = [];
  for (const entry of splitEntries(text)) {
    const [, date, amount = ""] = /^(\d{4}-\d{2}-\d{2}) = (\S+)$/.exec(entry) ?? [];
    const cents = parseMoneyToCents(amount);
    if (date === undefined || cents === null) return null;
    payments.push({ date, cents });
  }
  return payments;
};

const neededText = z.string().trim().min(1);
const optionalText = z.unknown().transform((value) => (typeof value === "string" && value.trim() ? value.trim() : null));
/** The captured delivery holds these as text. A JSON number means the same. */
const textOrNumber = z.union([z.string(), z.number()]).transform((value) => String(value).trim());
const optionalTextOrNumber = z.unknown().transform((value) => {
  const read = textOrNumber.safeParse(value);
  return read.success && read.data ? read.data : null;
});
const count = textOrNumber.pipe(z.string().regex(/^\d{1,3}$/).transform(Number));
const money = textOrNumber.transform((text, ctx) => {
  const cents = parseMoneyToCents(text);
  if (cents !== null) return cents;
  ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Not an amount of money" });
  return z.NEVER;
});

/** Only the fields intake uses. The other keys are blank fields of the account's other forms. */
const deliverySchema = z.object({
  location: z.object({ id: neededText }),
  contact_id: neededText,
  email: z.string().trim().email(),
  first_name: optionalText,
  last_name: optionalText,
  full_name: optionalText,
  "Membership Type": neededText,
  "Membership Members": neededText,
  "Adult Count": count,
  "Child Count": count,
  "Calculated Total": money,
  phone: optionalText,
  address1: optionalText,
  city: optionalText,
  state: optionalText,
  postal_code: optionalText,
  country: optionalText,
  "Payment Plan": optionalText,
  "Due Today": optionalTextOrNumber,
  "Payment Schedule": optionalText
});

/** Returns the registration, or the name of the first field that is missing or malformed. Never its value. */
export const readRegistration = (payload: unknown): { registration: Registration } | { unreadableField: string } => {
  const parsed = deliverySchema.safeParse(payload);
  if (!parsed.success) return { unreadableField: parsed.error.issues[0].path.join(".") || "body" };
  const delivery = parsed.data;

  const { first_name: firstName, last_name: lastName, full_name: fullName } = delivery;
  if (!fullName && !(firstName && lastName)) return { unreadableField: firstName ? "last_name" : "first_name" };
  const name = firstName && lastName ? { firstName, lastName } : splitMemberName(fullName ?? "");

  const dueToday = delivery["Due Today"];
  const dueTodayCents = dueToday === null ? null : parseMoneyToCents(dueToday);
  const schedule = parseSchedule(delivery["Payment Schedule"] ?? "");

  return {
    registration: {
      contactId: delivery.contact_id,
      email: delivery.email,
      ...name,
      phone: delivery.phone,
      addressStreet: delivery.address1,
      addressCity: delivery.city,
      addressState: delivery.state,
      addressPostalCode: delivery.postal_code,
      addressCountry: delivery.country,
      typeName: delivery["Membership Type"].replace(OWNER_NOW, ""),
      ownerNow: OWNER_NOW.test(delivery["Membership Type"]),
      membersText: delivery["Membership Members"],
      adultCount: delivery["Adult Count"],
      childCount: delivery["Child Count"],
      totalCents: delivery["Calculated Total"],
      plan: delivery["Payment Plan"],
      dueTodayCents,
      schedule: schedule ?? [],
      paymentTermsUnreadable: (dueToday !== null && dueTodayCents === null) || schedule === null
    }
  };
};

/** Tells a repeated delivery from a changed one. readRegistration always builds the keys in the same order. */
export const hashRegistration = (registration: Registration): string =>
  createHash("sha256").update(JSON.stringify(registration)).digest("hex");
