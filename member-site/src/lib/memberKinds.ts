/*
 * The words the dashboard uses, copied from src/lib/household.ts because the site is built apart.
 * tests/memberSite/memberSite.test.ts checks that both say the same.
 */
const KIND_LABELS: Record<string, string> = { adult: "Adult", child: "Child", babysitter: "Babysitter" };

/** What a person is, as a label. Any other kind keeps its own word, as on the dashboard. */
export const describeKind = (kind: string): string => KIND_LABELS[kind] ?? kind;

/** Goes by the kind the server sent, never by age: the club counts children up to 20. */
export const isChild = ({ kind }: { kind: string }): boolean => kind === "child";
