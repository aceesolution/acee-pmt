import type { EmailMessage } from "@/server/email/templates";
import { QUEUES, getBoss } from "./boss";

/** Queues an email; the worker sends it, retrying 5 times with exponential backoff from 30 s. */
export async function enqueueEmail(message: EmailMessage): Promise<void> {
  const boss = await getBoss();
  await boss.send(QUEUES.email, message, { retryLimit: 5, retryDelay: 30, retryBackoff: true });
}
