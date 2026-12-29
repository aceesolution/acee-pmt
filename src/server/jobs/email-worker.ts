import type { JobResult, PgBoss } from "pg-boss";
import type { Mailer } from "@/server/email/mailer";
import { QUEUES } from "./boss";
import type { EmailJob } from "./queue";

type SmtpError = { code?: string; command?: string; responseCode?: number; response?: string };

/**
 * The mail server said that the address itself is bad: 5.1.1, 5.1.2, 5.1.3, 5.1.6 or 5.1.10 (RFC 3463, RFC 7505).
 * Any other refusal, such as "554 5.7.1 Relay access denied", can come from settings that an administrator can fix.
 */
const isBadAddress = ({ command, response = "" }: SmtpError) =>
  command === "RCPT TO" && /^5\d\d[ -]5\.1\.(?:[1236]|10)\b/.test(response);

const WORK_OPTIONS = { includeMetadata: true, perJobResults: true } as const;

export async function startEmailWorker(boss: PgBoss, mailer: Mailer): Promise<void> {
  await boss.work<EmailJob, void, typeof WORK_OPTIONS>(QUEUES.email, WORK_OPTIONS, async (jobs) => {
    const results: JobResult[] = [];
    for (const { id, data, retryCount, retryLimit } of jobs) {
      const { expiresAt, ...message } = data;
      if (Date.parse(expiresAt) <= Date.now()) {
        console.log("email expired, not sent", { id, kind: message.kind });
        results.push({ id, status: "completed" }); // the link in it no longer works
        continue;
      }
      try {
        await mailer.send(message, id);
        results.push({ id, status: "completed" });
      } catch (err) {
        // Codes only: an SMTP error message can quote the recipient or the message.
        const { code, responseCode } = err as SmtpError;
        const details = { id, kind: message.kind, retryCount, code, responseCode };
        const badAddress = isBadAddress(err as SmtpError);
        if (badAddress || retryCount >= retryLimit) console.error("email given up, will not be sent", details);
        else console.error("email send failed", details);
        // pg-boss retries "failed" until the last retry is used, and never retries "deadletter".
        results.push({ id, status: badAddress ? "deadletter" : "failed" });
      }
    }
    return results;
  });
}
