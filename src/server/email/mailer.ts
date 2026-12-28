import nodemailer from "nodemailer";
import { env } from "@/lib/env";
import type { EmailMessage } from "./templates";

/** `id` stays the same when a message is sent again, so that a mail system can drop the second copy. */
export type Mailer = { send(message: EmailMessage, id: string): Promise<void> };

/**
 * The limit for one send as a whole. The timeouts below cover single steps and silence only, so
 * without it a slow server could hold a send for longer than the queue's expireInSeconds.
 */
export const SEND_TIMEOUT_MS = 120_000;

export function createSmtpMailer(): Mailer {
  const e = env();
  const transport = nodemailer.createTransport({
    host: e.SMTP_HOST,
    port: e.SMTP_PORT,
    secure: e.SMTP_SECURE,
    // Without this, nodemailer goes on unencrypted when the server does not offer STARTTLS.
    requireTLS: !e.SMTP_SECURE && Boolean(e.SMTP_USER),
    // nodemailer waits minutes by default, which would hold up the queue and a worker shutdown.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
    auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD } : undefined,
  });
  // The domain is in the From address anyway. nodemailer's own default is a new id for each attempt.
  const domain = e.MAIL_FROM.match(/@([^\s<>@]+)>?\s*$/)?.[1] ?? "team-board.invalid";
  return {
    async send(message, id) {
      // A variable, because @types/nodemailer does not know `signal` yet.
      const options = {
        from: e.MAIL_FROM,
        ...message,
        messageId: `<${id}@${domain}>`,
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      };
      await transport.sendMail(options);
    },
  };
}
