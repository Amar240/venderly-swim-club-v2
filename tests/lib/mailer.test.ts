import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sesSendMock = vi.hoisted(() => vi.fn());

vi.mock("@aws-sdk/client-sesv2", () => ({
  SESv2Client: class {
    public send = sesSendMock;
  },
  SendEmailCommand: class {
    public constructor(public input: unknown) {}
  }
}));

import { sendMail } from "../../src/lib/mailer";

const mail = { to: "owner@example.com", subject: "Hello", text: "Plain", html: "<p>Rich</p>" };

describe("sendMail", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sends text and HTML from the configured address to the recipient", async () => {
    vi.stubEnv("SES_FROM_ADDRESS", "noreply@example.com");

    await sendMail(mail);

    expect(sesSendMock).toHaveBeenCalledTimes(1);
    expect(sesSendMock.mock.calls[0]?.[0]).toMatchObject({
      input: {
        FromEmailAddress: "noreply@example.com",
        Destination: { ToAddresses: ["owner@example.com"] },
        Content: {
          Simple: {
            Subject: { Data: "Hello" },
            Body: { Text: { Data: "Plain" }, Html: { Data: "<p>Rich</p>" } }
          }
        }
      }
    });
  });

  it("fails without calling SES when the from address is missing", async () => {
    vi.stubEnv("SES_FROM_ADDRESS", "");

    await expect(sendMail(mail)).rejects.toThrow("SES_FROM_ADDRESS is not set");
    expect(sesSendMock).not.toHaveBeenCalled();
  });
});
