export type MemberName = { firstName: string; lastName: string };
export type ListedAdult = MemberName & { phone: string | null };
export type ListedChild = MemberName & { age: number };

export type MemberListProblem = "missing_name" | "missing_age" | "unknown_line" | "no_adult_1" | "several_adult_1";

export type MemberList = {
  /** The person on the "Adult 1" line, who is the one paying. */
  payer: MemberName | null;
  /** Adults after the first. */
  otherAdults: ListedAdult[];
  children: ListedChild[];
  babysitters: MemberName[];
  /** People listed under each label, including those whose name or age could not be read. */
  counts: { adults: number; children: number; babysitters: number };
  /** Empty when the whole list was read. */
  problems: MemberListProblem[];
};

/** One entry per line, or per "; " when the text is a single line. */
export const splitEntries = (text: string): string[] =>
  text
    .trim()
    .split(/[\r\n]/.test(text.trim()) ? /[\r\n]+/ : /; /)
    .map((entry) => entry.trim())
    .filter(Boolean);

/** The last word is the last name. A one-word name is a first name. */
export const splitMemberName = (fullName: string): MemberName => {
  const words = fullName.trim().split(/\s+/);
  return words.length === 1
    ? { firstName: words[0], lastName: "" }
    : { firstName: words.slice(0, -1).join(" "), lastName: words[words.length - 1] };
};

const readName = (text: string): MemberName | null => {
  const name = text.trim();
  return name === "" || name === "?" ? null : splitMemberName(name);
};

const isPhone = (text: string): boolean => /^[\d\s+\-().]+$/.test(text) && text.replace(/\D/g, "").length >= 7;

const splitPhone = (text: string): { name: string; phone: string | null } => {
  const comma = text.lastIndexOf(",");
  const phone = text.slice(comma + 1).trim();
  return comma >= 0 && isPhone(phone) ? { name: text.slice(0, comma), phone } : { name: text, phone: null };
};

/**
 * Reads the form's "Membership Members" text. Whatever cannot be read is reported as a problem, so
 * a person is never dropped without a trace. Problems never hold the text itself.
 */
export const readMemberList = (text: string): MemberList => {
  const list: MemberList = {
    payer: null,
    otherAdults: [],
    children: [],
    babysitters: [],
    counts: { adults: 0, children: 0, babysitters: 0 },
    problems: []
  };
  let firstAdults = 0;

  for (const entry of splitEntries(text)) {
    const [, label, number, details] = /^(?:(Adult|Child) (\d+)|Babysitter):(.*)$/.exec(entry) ?? [];

    if (details === undefined) {
      list.problems.push("unknown_line");
    } else if (label === "Adult") {
      list.counts.adults += 1;
      const isFirst = Number(number) === 1;
      if (isFirst) firstAdults += 1;

      const { name: nameText, phone } = splitPhone(isFirst ? details.replace(/\s*\(paying\)\s*$/, "") : details);
      const name = readName(nameText);
      if (!name) list.problems.push("missing_name");
      else if (isFirst) list.payer ??= name;
      else list.otherAdults.push({ ...name, phone });
    } else if (label === "Child") {
      list.counts.children += 1;
      const [, nameText, ageText] = /^(.*), age\s+(\S+)$/.exec(details.trim()) ?? [];
      const name = readName(nameText ?? details);
      const age = /^\d{1,3}$/.test(ageText ?? "") ? Number(ageText) : null;
      if (!name) list.problems.push("missing_name");
      if (age === null) list.problems.push("missing_age");
      if (name && age !== null) list.children.push({ ...name, age });
    } else {
      list.counts.babysitters += 1;
      const name = readName(details);
      if (name) list.babysitters.push(name);
      else list.problems.push("missing_name");
    }
  }

  if (firstAdults === 0) list.problems.push("no_adult_1");
  if (firstAdults > 1) list.problems.push("several_adult_1");
  return list;
};
