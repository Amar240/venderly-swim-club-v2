import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sendMailMock, loggerMock } = vi.hoisted(() => ({
  sendMailMock: vi.fn(),
  loggerMock: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));

vi.mock("../../src/lib/mailer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/mailer")>()),
  sendMail: sendMailMock
}));
vi.mock("../../src/lib/logger", () => ({ logger: loggerMock }));

import { buildAdminInviteEmail, buildTeamInviteEmail, sendAdminInvite } from "../../src/lib/adminInvite";

const invite = {
  staffId: "staff_1",
  adminName: "Pat Lee",
  adminEmail: "pat@example.com",
  clubName: "Graylyn Crest",
  inviterName: "Sam Host"
};

describe("admin invite email", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("DASHBOARD_URL", "https://sandbox.example.com/");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("says who invited them, to which club, and links to the plain login page", () => {
    const mail = buildAdminInviteEmail(invite);

    expect(mail.to).toBe("pat@example.com");
    expect(mail.subject).toContain("Graylyn Crest");
    for (const body of [mail.text, mail.html]) {
      expect(body).toContain("Sam Host invited you to manage Graylyn Crest");
      expect(body.match(/https?:[^\s"<]+/g)?.every((url) => url === "https://sandbox.example.com/login")).toBe(true);
    }
  });

  it("escapes names in the HTML body", () => {
    const { html } = buildAdminInviteEmail({ ...invite, clubName: '<a href="https://bad.example">Club</a>' });

    expect(html).not.toContain('<a href="https://bad.example">');
    expect(html).toContain("&lt;a href=&quot;https://bad.example&quot;&gt;");
  });

  it("sends to the invited admin and reports success", async () => {
    await expect(sendAdminInvite(invite)).resolves.toBe(true);
    expect(sendMailMock).toHaveBeenCalledWith(expect.objectContaining({ to: "pat@example.com" }));
  });

  it("reports failure without logging the email address", async () => {
    sendMailMock.mockRejectedValue(new Error("Email address is not verified: pat@example.com"));

    await expect(sendAdminInvite(invite)).resolves.toBe(false);
    expect(loggerMock.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(loggerMock.error.mock.calls)).not.toContain("pat@example.com");
  });

  it.each([
    ["", "DASHBOARD_URL is not set"],
    ["sandbox.example.com", "DASHBOARD_URL is not a valid URL"]
  ])("does not send when DASHBOARD_URL is %j", async (dashboardUrl, reason) => {
    vi.stubEnv("DASHBOARD_URL", dashboardUrl);

    await expect(sendAdminInvite(invite)).resolves.toBe(false);
    expect(sendMailMock).not.toHaveBeenCalled();
    expect(loggerMock.error).toHaveBeenCalledWith("Admin invite email failed", { staffId: "staff_1", reason });
  });
});

describe("buildTeamInviteEmail", () => {
  it("says what the access allows, how to sign in, and escapes names", () => {
    vi.stubEnv("DASHBOARD_URL", "https://sandbox.example.com");
    const mail = buildTeamInviteEmail({ staffId: "1", name: "Ryan", email: "ryan@example.com", inviterName: "<b>Sam</b>" });
    vi.unstubAllEnvs();

    expect(mail).toMatchObject({ to: "ryan@example.com", subject: "You're invited to the Venderly team" });
    expect(mail.text).toContain("can read registrations for every club");
    expect(mail.text).toContain("You will create a password the first time:\nhttps://sandbox.example.com/login");
    expect(mail.html).toContain("&lt;b&gt;Sam&lt;/b&gt;");
  });
});
