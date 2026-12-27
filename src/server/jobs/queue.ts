import type { SendOptions } from "pg-boss";
import type { EmailKind, EmailMessage } from "@/server/email/templates";
import { QUEUES, getBoss } from "./boss";

export type EmailJob = EmailMessage & { expiresAt: string };

// How long the link in each kind of email stays valid. Retrying for longer is pointless.
const LIFETIME_SECONDS: Record<EmailKind, number> = {
  reset: 60 * 60,
  invite: 7 * 24 * 60 * 60,
};

const SEND_OPTIONS: Record<EmailKind, SendOptions> = {
  reset: { retryLimit: 12, retryDelayMax: 5 * 60 },
  invite: { retryLimit: 30, retryDelayMax: 60 * 60 },
};

/** Queues an email; the worker sends it, retrying with exponential backoff from 30 s. */
export async function enqueueEmail(message: EmailMessage): Promise<void> {
  const boss = await getBoss();
  const lifetime = LIFETIME_SECONDS[message.kind];
  // pg-boss restarts the retention period at each retry and does not check it when fetching,
  // so the worker needs its own deadline.
  const job: EmailJob = { ...message, expiresAt: new Date(Date.now() + lifetime * 1000).toISOString() };
  await boss.send(QUEUES.email, job, {
    ...SEND_OPTIONS[message.kind],
    retryDelay: 30,
    retryBackoff: true,
    retentionSeconds: lifetime,
  });
}
