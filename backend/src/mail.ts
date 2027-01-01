import nodemailer from "nodemailer";
import { prod } from "./config.js";

export function mailProvider() {
  if (prod && !process.env.SMTP_FROM) return null;
  if (process.env.RESEND_API_KEY) return "Resend";
  if (process.env.SMTP_HOST) return "SMTP";
  return null;
}

export async function sendMail(to: string, subject: string, text: string) {
  const provider = mailProvider();
  const message = {
    from: process.env.SMTP_FROM || "Fresh Shope <shop@localhost>",
    to,
    subject,
    text,
  };
  if (provider === "Resend") {
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + process.env.RESEND_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(10000),
    });
    if (!result.ok) throw Error("Email provider rejected the message.");
    return;
  }
  if (provider !== "SMTP") throw Error("Email provider missing.");
  const port = Number(process.env.SMTP_PORT || 587);
  await nodemailer
    .createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: prod,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
    })
    .sendMail(message);
}
