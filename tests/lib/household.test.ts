import { describe, expect, it } from "vitest";
import * as screens from "../../frontend/src/lib/household";
import * as server from "../../src/lib/household";

const source = "ghl_registration";

describe.each([
  ["on the server", server],
  ["on the screens", screens]
])("households %s", (_where, { describeKind, describeMember, getEntryRefusal, getMemberKind, usesSinglePasses }) => {
  it.each([
    [{ relationship: "self", age: null }, "adult", "Adult"],
    [{ relationship: "family_member", age: null }, "adult", "Adult"],
    [{ relationship: "family_member", age: 12 }, "child", "Child, 12"],
    [{ relationship: "family_member", age: 0 }, "child", "Child, 0"],
    [{ relationship: "babysitter", age: null }, "babysitter", "Babysitter"],
    [{ relationship: "babysitter", age: 17 }, "babysitter", "Babysitter"]
  ])("tells what kind of member a registered person is: %o", (person, kind, label) => {
    expect(getMemberKind({ ...person, source })).toBe(kind);
    expect(describeMember({ ...person, source })).toBe(label);
  });

  it("keeps the labels of a household from elsewhere", () => {
    const parent = { source: "ghl_signup", relationship: "self", age: null };
    const son = { source: "ghl_signup", relationship: "son", age: 12 };
    expect(getMemberKind(parent)).toBe("self");
    expect(describeMember(parent)).toBe("self");
    expect(getMemberKind(son)).toBe("son");
    expect(describeMember(son)).toBe("son · 12");
  });

  it("uses adult and child guest passes only for households from the registration form", () => {
    expect(["ghl_registration", "ghl_signup", "test_seed", "demo_import"].map(usesSinglePasses)).toEqual([true, false, false, false]);
  });

  it("names a kind the server sent", () => {
    expect(["adult", "child", "babysitter", "son"].map(describeKind)).toEqual(["Adult", "Child", "Babysitter", "son"]);
  });

  it.each([
    [{ source, status: "ACTIVE", paymentStatus: "paid" }, null],
    // Signed up again with changes after paying. The membership stays active, so they may enter.
    [{ source, status: "ACTIVE", paymentStatus: "needs_review" }, null],
    [{ source, status: "INACTIVE", paymentStatus: "awaiting_payment" }, "Awaiting payment"],
    [{ source, status: "INACTIVE", paymentStatus: "needs_review" }, "Needs review by the office"],
    [{ source, status: "SUSPENDED", paymentStatus: "paid" }, "Membership not active"],
    [{ source: "ghl_signup", status: "EXPIRED", paymentStatus: "awaiting_payment" }, "Membership not active"]
  ])("says why a household may not enter: %o", (household, refusal) => {
    expect(getEntryRefusal(household)).toBe(refusal);
  });
});
