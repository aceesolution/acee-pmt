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
      await mailer.send(message);
    }
  });
}
