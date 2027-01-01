/** Households that signed up through the registration form, whose people were listed as adults, children and babysitters. */
export const REGISTRATION_SOURCE = "ghl_registration";

export type MemberKind = "adult" | "child" | "babysitter";
export type EntryRefusal = "Awaiting payment" | "Needs review by the office" | "Membership not active";

type KindDetails = { source: string; relationship: string; age: number | null };
type EntryDetails = { source: string; status: string; paymentStatus: string };

const KIND_LABELS: Record<MemberKind, string> = { adult: "Adult", child: "Child", babysitter: "Babysitter" };

/*
 * frontend/src/lib/household.ts is a copy, because the two are built apart. Change both together:
 * tests/lib/household.test.ts runs both.
 */

/** Null for a household that did not come from the registration form. */
const readRegisteredKind = ({ source, relationship, age }: KindDetails): MemberKind | null => {
  if (source !== REGISTRATION_SOURCE) return null;
  if (relationship === "babysitter") return "babysitter";
  // The registration form gives an age for children only.
  return age === null ? "adult" : "child";
};

/** The kind of member. A household from elsewhere keeps the relationship it was saved with. */
export const getMemberKind = (person: KindDetails): string => readRegisteredKind(person) ?? person.relationship;

/** "Adult", "Child, 12" or "Babysitter". A household from elsewhere keeps its own words, such as "self · 44". */
export const describeMember = (person: KindDetails): string => {
  const kind = readRegisteredKind(person);
  if (kind === null) return person.age === null ? person.relationship : `${person.relationship} · ${person.age}`;
  return kind === "child" ? `${KIND_LABELS.child}, ${person.age}` : KIND_LABELS[kind];
};

/** A kind sent by the server, as a label. */
export const describeKind = (kind: string): string => (kind in KIND_LABELS ? KIND_LABELS[kind as MemberKind] : kind);

/** Whether guest passes are single adult and child passes here. Every other household has one plain number of them. */
export const usesSinglePasses = (source: string): boolean => source === REGISTRATION_SOURCE;

/** Why a household may not enter, or null when it may. */
export const getEntryRefusal = ({ source, status, paymentStatus }: EntryDetails): EntryRefusal | null => {
  if (status === "ACTIVE") return null;
  if (source === REGISTRATION_SOURCE && paymentStatus === "awaiting_payment") return "Awaiting payment";
  if (source === REGISTRATION_SOURCE && paymentStatus === "needs_review") return "Needs review by the office";
  return "Membership not active";
};
