import { describe, expect, it } from "vitest";
import { hashRegistration, parseMoneyToCents, readRegistration, type Registration } from "../../src/lib/registrationPayload";
import { registrationDelivery } from "../helpers/registrationSample";

const read = (changes: Record<string, unknown> = {}): Registration => {
  const result = readRegistration(registrationDelivery(changes));
  if ("unreadableField" in result) throw new Error(`Could not read ${result.unreadableField}`);
  return result.registration;
};

describe("parseMoneyToCents", () => {
  it.each([
    ["902.00", 90_200],
    ["902", 90_200],
    ["902.5", 90_250],
    ["0.29", 29],
    ["1.15", 115]
  ])("reads %j", (text, cents) => {
    expect(parseMoneyToCents(text)).toBe(cents);
  });

  it.each(["1,002.00", "-5", "9.999", "", "$5", "5.", ".5", "1e3"])("refuses %j", (text) => {
    expect(parseMoneyToCents(text)).toBeNull();
  });
});

describe("readRegistration", () => {
  it("reads the sample and nothing from its other fields", () => {
    expect(readRegistration(registrationDelivery())).toEqual({
      registration: {
        contactId: "SAMPLEcontactId00001",
        email: "pat.sample@example.com",
        firstName: "Pat",
        lastName: "Sample",
        phone: "+13025550101",
        addressStreet: "100 Example Street",
        addressCity: "Wilmington",
        addressState: "Delaware",
        addressPostalCode: "19810",
        addressCountry: "US",
        typeName: "New member, trial year",
        ownerNow: false,
        membersText: registrationDelivery()["Membership Members"],
        adultCount: 2,
        childCount: 2,
        totalCents: 90_200,
        plan: "Pay in full",
        dueTodayCents: 90_200,
        schedule: [{ date: "2026-12-30", cents: 90_200 }],
        paymentTermsUnreadable: false
      }
    });
  });

  it.each([
    "contact_id",
    "email",
    "Membership Type",
    "Membership Members",
    "Adult Count",
    "Child Count",
    "Calculated Total"
  ])("names %s when it is missing or blank", (field) => {
    expect(readRegistration(registrationDelivery({ [field]: undefined }))).toEqual({ unreadableField: field });
    expect(readRegistration(registrationDelivery({ [field]: " " }))).toEqual({ unreadableField: field });
  });

  it("names the location id when it is missing", () => {
    expect(readRegistration(registrationDelivery({ location: {} }))).toEqual({ unreadableField: "location.id" });
  });

  it("falls back to the full name, and names the missing part when there is none", () => {
    expect(read({ first_name: "", last_name: "", full_name: "Mary Ann Sample" })).toMatchObject({
      firstName: "Mary Ann",
      lastName: "Sample"
    });
    expect(readRegistration(registrationDelivery({ first_name: "", full_name: "" }))).toEqual({ unreadableField: "first_name" });
    expect(readRegistration(registrationDelivery({ last_name: "", full_name: "" }))).toEqual({ unreadableField: "last_name" });
  });

  it("never repeats a malformed value", () => {
    const result = readRegistration(registrationDelivery({ "Calculated Total": "1,002.00" }));
    expect(result).toEqual({ unreadableField: "Calculated Total" });
  });

  it("reads JSON numbers the same as text", () => {
    const numbers = { "Adult Count": 2, "Child Count": 2, "Calculated Total": 902, "Due Today": 902 };
    expect(read(numbers)).toEqual(read());
    expect(hashRegistration(read(numbers))).toBe(hashRegistration(read()));
    expect(read({ "Child Count": 0, "Calculated Total": 902.5, "Due Today": 0.29 })).toMatchObject({
      childCount: 0,
      totalCents: 90_250,
      dueTodayCents: 29
    });
  });

  it.each([
    ["Adult Count", 2.5],
    ["Child Count", -1],
    ["Calculated Total", 9.999],
    ["Calculated Total", -5],
    ["Calculated Total", 1e21],
    ["Calculated Total", null],
    ["Adult Count", true]
  ])("refuses %s as %j", (field, value) => {
    expect(readRegistration(registrationDelivery({ [field]: value }))).toEqual({ unreadableField: field });
  });

  it("marks a Due Today number it cannot read", () => {
    expect(read({ "Due Today": 9.999 })).toMatchObject({ dueTodayCents: null, paymentTermsUnreadable: true });
  });

  it("reads part owner now from the end of the membership type", () => {
    expect(read({ "Membership Type": "New member, trial year + part owner now" })).toMatchObject({
      typeName: "New member, trial year",
      ownerNow: true
    });
  });

  it("reads a schedule of several payments", () => {
    expect(read({ "Payment Schedule": "2026-12-30 = 451.00\n2027-01-30 = 451.00" }).schedule).toEqual([
      { date: "2026-12-30", cents: 45_100 },
      { date: "2027-01-30", cents: 45_100 }
    ]);
  });

  it("does without the optional fields", () => {
    const optional = ["phone", "address1", "city", "state", "postal_code", "country", "Payment Plan", "Due Today", "Payment Schedule"];
    expect(read(Object.fromEntries(optional.map((field) => [field, undefined])))).toMatchObject({
      phone: null,
      addressStreet: null,
      plan: null,
      dueTodayCents: null,
      schedule: [],
      paymentTermsUnreadable: false
    });
  });

  it("marks payment terms it cannot read", () => {
    expect(read({ "Due Today": "1,002.00" }).paymentTermsUnreadable).toBe(true);
    expect(read({ "Payment Schedule": "tomorrow = 902.00" }).paymentTermsUnreadable).toBe(true);
  });
});

describe("hashRegistration", () => {
  it("changes with a field intake reads, and only then", () => {
    const hash = hashRegistration(read());
    expect(hashRegistration(read({ "Basket 1": "2", tags: "swim" }))).toBe(hash);
    expect(hashRegistration(read({ "Child Count": "3" }))).not.toBe(hash);
  });
});
