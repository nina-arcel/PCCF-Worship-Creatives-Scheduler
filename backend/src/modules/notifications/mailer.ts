import nodemailer from "nodemailer";
import { httpError } from "../shared/http.js";

// Providers limit how many people one message can go to.
const RECIPIENTS_PER_MESSAGE = 50;

export type Email = { to: string[]; subject: string; text: string };

/** Reads a setting, forgiving spaces and quotes picked up when pasting it. */
const setting = (name: string) =>
  (process.env[name] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();

export function mailSettings() {
  const host = setting("SMTP_HOST");
  const user = setting("SMTP_USER");
  const pass = setting("SMTP_PASS");
  const sender = setting("EMAIL_FROM");
  return {
    host,
    port: Number(setting("SMTP_PORT")) || 587,
    user,
    // Google shows app passwords in groups of four, but the spaces aren't part of them.
    pass: /(^|\.)(gmail|googlemail)\.com$/i.test(host) ? pass.replace(/\s/g, "") : pass,
    // A sender with only a name, or none, uses the account's own address.
    from: sender.includes("@") ? sender
      : user.includes("@") ? { name: sender || "PCCF Scheduler", address: user }
      : "",
  };
}

export function emailConfigured() {
  const { host, from } = mailSettings();
  return Boolean(host && from);
}

/** What stops email from being sent, in words a leader can act on. */
export function mailProblems() {
  const { host, user, pass, from } = mailSettings();
  return [
    !host && "SMTP_HOST is missing",
    !user && "SMTP_USER is missing",
    !pass && "SMTP_PASS is missing",
    host && user && !from && "EMAIL_FROM needs an email address",
  ].filter((problem) => typeof problem === "string" && problem !== "") as string[];
}

/** Explains a failed send without exposing the provider's raw reply. */
export function explainMailError(error: unknown) {
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  if (code === "EAUTH" || code === "ENOAUTH") {
    return "The email provider rejected the sign-in. Check SMTP_USER, and use an app password for SMTP_PASS, not the normal password";
  }
  if (["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ETLS", "ECONNREFUSED", "ENOTFOUND"].includes(code)) {
    return "The email provider could not be reached. Check SMTP_HOST and SMTP_PORT";
  }
  if (code === "EENVELOPE") {
    return "The email provider refused the sender or recipient address. Check EMAIL_FROM";
  }
  return "The email could not be sent. Check the email settings";
}

/** Sends one plain-text email. Several recipients are hidden from each other. */
export async function sendEmail({ to, subject, text }: Email) {
  const recipients = [...new Set(to.filter(Boolean))];
  if (recipients.length === 0) return;
  const { host, port, user, pass, from } = mailSettings();
  if (!host || !from) throw httpError(503, "Email is not set up yet");

  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    auth: user ? { user, pass } : undefined,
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
