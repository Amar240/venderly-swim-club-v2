import { describe, expect, it } from "vitest";
import { readMemberList } from "../../src/lib/registrationMembers";
import { registrationDelivery } from "../helpers/registrationSample";

const sampleList = registrationDelivery()["Membership Members"];

const readSample = {
  payer: { firstName: "Pat", lastName: "Sample" },
  otherAdults: [{ firstName: "Jo", lastName: "Sample", phone: "3025550102" }],
  children: [
    { firstName: "Ari", lastName: "Sample", age: 12 },
    { firstName: "Bea", lastName: "Sample", age: 11 }
  ],
  babysitters: [{ firstName: "Kim", lastName: "Helper" }],
  counts: { adults: 2, children: 2, babysitters: 1 },
  problems: []
};

describe("readMemberList", () => {
  it("reads every person in the sample", () => {
    expect(readMemberList(sampleList)).toEqual(readSample);
  });

  it("reads the same list from a single line, and with Windows line ends", () => {
    expect(readMemberList(sampleList.replace(/\n/g, "; "))).toEqual(readSample);
    expect(readMemberList(sampleList.replace(/\n/g, "\r\n"))).toEqual(readSample);
  });

  it.each([
    ["Jo Sample", { firstName: "Jo", lastName: "Sample", phone: null }],
    ["Jo Sample, Jr", { firstName: "Jo Sample,", lastName: "Jr", phone: null }],
    ["Jo Sample, 12345", { firstName: "Jo Sample,", lastName: "12345", phone: null }],
    ["Sample, Jo, +1 (302) 555-0102", { firstName: "Sample,", lastName: "Jo", phone: "+1 (302) 555-0102" }],
    ["Mary Ann Sample", { firstName: "Mary Ann", lastName: "Sample", phone: null }],
    ["Jo", { firstName: "Jo", lastName: "", phone: null }]
  ])("reads the adult line %j from its end", (text, adult) => {
    expect(readMemberList(`Adult 1: Pat Sample (paying)\nAdult 2: ${text}`)).toMatchObject({
      otherAdults: [adult],
      problems: []
    });
  });

  it("keeps a comma inside a child's name", () => {
    expect(readMemberList("Adult 1: Pat Sample (paying)\nChild 1: Ari Sample, Jr, age 9")).toMatchObject({
      children: [{ firstName: "Ari Sample,", lastName: "Jr", age: 9 }],
      problems: []
    });
  });

  it.each([
    ["Child 1: ?, age 9", ["missing_name"]],
    ["Child 1: Ari Sample, age ?", ["missing_age"]],
    ["Child 1: Ari Sample", ["missing_age"]],
    ["Child 1: ?, age ?", ["missing_name", "missing_age"]],
    ["Adult 2: ?", ["missing_name"]],
    ["Adult 2: ?, 3025550102", ["missing_name"]],
    ["Babysitter: ?", ["missing_name"]],
    ["Grandparent: Lee Sample", ["unknown_line"]]
  ])("reports %j and still returns the people it could read", (line, problems) => {
    const list = readMemberList(`Adult 1: Pat Sample (paying)\n${line}\nChild 2: Bea Sample, age 11`);

    expect(list.problems).toEqual(problems);
    expect(list.payer).toEqual({ firstName: "Pat", lastName: "Sample" });
    expect(list.children).toEqual([{ firstName: "Bea", lastName: "Sample", age: 11 }]);
  });

  it("counts a person whose name is missing", () => {
    expect(readMemberList("Adult 1: Pat Sample (paying)\nChild 1: ?, age 9").counts.children).toBe(1);
  });

  it("needs exactly one Adult 1 line", () => {
    expect(readMemberList("Adult 2: Jo Sample").problems).toEqual(["no_adult_1"]);
    expect(readMemberList("Adult 1: Pat Sample (paying)\nAdult 1: Jo Sample").problems).toEqual(["several_adult_1"]);
  });
});
