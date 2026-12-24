import nodemailer from "nodemailer";
import { httpError } from "../shared/http.js";

// Providers limit how many people one message can go to.
const RECIPIENTS_PER_MESSAGE = 50;

export type Email = { to: string[]; subject: string; text: string };

export const emailConfigured = () => Boolean(process.env.SMTP_HOST && process.env.EMAIL_FROM);

/** Sends one plain-text email. Several recipients are hidden from each other. */
export async function sendEmail({ to, subject, text }: Email) {
  const recipients = [...new Set(to.filter(Boolean))];
  if (recipients.length === 0) return;
  const from = process.env.EMAIL_FROM;
  if (!emailConfigured() || !from) throw httpError(503, "Email is not set up yet");

  const port = Number(process.env.SMTP_PORT) || 587;
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" }
      : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  try {
    for (let start = 0; start < recipients.length; start += RECIPIENTS_PER_MESSAGE) {
      const batch = recipients.slice(start, start + RECIPIENTS_PER_MESSAGE);
      await transport.sendMail({
        from,
        ...(recipients.length === 1 ? { to: batch } : { to: from, bcc: batch }),
        subject,
        text,
      });
    }
  } finally {
    transport.close();
  }
}
