import type { PgBoss } from "pg-boss";
import type { Mailer } from "@/server/email/mailer";
import type { EmailMessage } from "@/server/email/templates";
import { QUEUES } from "./boss";

export async function startEmailWorker(boss: PgBoss, mailer: Mailer): Promise<void> {
  await boss.work<EmailMessage>(QUEUES.email, async (jobs) => {
    for (const job of jobs) {
      await mailer.send(job.data);
    }
  });
}
