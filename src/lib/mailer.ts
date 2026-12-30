import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";

const SEND_TIMEOUT_MS = 10_000;

export type Mail = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

/** A missing setting. The message names the setting only, so it is safe to log. */
export class MailerConfigError extends Error {}

/** Sends one email through SES, with the same region and from-address as the weekly digest. */
export const sendMail = async ({ to, subject, text, html }: Mail): Promise<void> => {
  const fromAddress = process.env.SES_FROM_ADDRESS;
  if (!fromAddress) throw new MailerConfigError("SES_FROM_ADDRESS is not set");

  const client = new SESv2Client({ region: process.env.AWS_REGION ?? "us-east-2" });
  await client.send(
    new SendEmailCommand({
      FromEmailAddress: fromAddress,
      Destination: { ToAddresses: [to] },
      Content: {
        Simple: {
          Subject: { Data: subject },
          Body: { Text: { Data: text }, Html: { Data: html } }
        }
      }
    }),
    { abortSignal: AbortSignal.timeout(SEND_TIMEOUT_MS) }
  );
};
