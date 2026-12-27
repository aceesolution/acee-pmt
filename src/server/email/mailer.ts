import nodemailer from "nodemailer";
import { env } from "@/lib/env";
import type { EmailMessage } from "./templates";

export type Mailer = { send(message: EmailMessage): Promise<void> };

export function createSmtpMailer(): Mailer {
  const e = env();
  const transport = nodemailer.createTransport({
    host: e.SMTP_HOST,
    port: e.SMTP_PORT,
    secure: e.SMTP_SECURE,
    auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD } : undefined,
  });
  return {
    async send(message) {
      await transport.sendMail({ from: e.MAIL_FROM, ...message });
    },
  };
}
