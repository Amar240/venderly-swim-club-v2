import { describe, expect, it } from "vitest";
import { buildMemberEmail } from "../../src/lib/memberEmailText";

const details = {
  kind: "welcome" as const,
  clubName: "Graylyn Crest Swim Club",
  firstName: "Pat",
  reference: "GC27-1A2B3C4D",
  address: "https://members.example.com/my-graylyn#SMH1.token",
  contactEmail: "office@example.com"
};

describe("the emails that bring a family its link", () => {
  it("welcomes the family with its link, its reference and the club's contact address", () => {
    const { subject, html, text } = buildMemberEmail(details);

    expect(subject).toBe("Welcome to Graylyn Crest Swim Club: your My Graylyn link");
    for (const body of [html, text]) {
      for (const part of ["Hi Pat,", details.address, details.reference, "private to your household", details.contactEmail]) {
        expect(body).toContain(part);
      }
      expect(body).not.toContain("$");
    }
    expect(html.match(/<a href="https:/g)).toHaveLength(1);
  });

  it("does not greet a family that asked for its link as a new member", () => {
    const { subject, html } = buildMemberEmail({ ...details, kind: "link_requested" });
    expect(subject).toBe("Graylyn Crest Swim Club: your My Graylyn link");
    expect(html).not.toContain("Welcome");
    expect(html).toContain(details.address);
  });

  it("sends families to the office when the club has no contact address", () => {
    const { html, text } = buildMemberEmail({ ...details, contactEmail: null });
    expect(html).not.toContain("mailto:");
    expect(text).toContain("Contact the club office.");
  });

  it("escapes names, because families type them", () => {
    const { html } = buildMemberEmail({ ...details, firstName: "<b>Pat</b>", clubName: "Sun & Swim" });
    expect(html).toContain("Hi &lt;b&gt;Pat&lt;/b&gt;,");
    expect(html).toContain("Sun &amp; Swim");
  });
});
