import type { PgBoss } from "pg-boss";
import type { Mailer } from "@/server/email/mailer";
import { QUEUES } from "./boss";
import type { EmailJob } from "./queue";

export async function startEmailWorker(boss: PgBoss, mailer: Mailer): Promise<void> {
  await boss.work<EmailJob>(QUEUES.email, async (jobs) => {
    for (const job of jobs) {
      const { expiresAt, ...message } = job.data;
      if (Date.parse(expiresAt) <= Date.now()) {
        // Returning completes the job: the link in it no longer works.
        console.log("email expired, not sent", { id: job.id, kind: message.kind });
        continue;
      }
      try {
        await mailer.send(message);
      } catch (err) {
        // Codes only: an SMTP error message can quote the recipient or the message.
        const { code, responseCode } = err as { code?: string; responseCode?: number };
        const { id, retryCount } = job;
        console.error("email send failed", { id, kind: message.kind, retryCount, code, responseCode });
        throw err; // pg-boss retries it
      }
    }
  });
}
