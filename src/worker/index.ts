import "dotenv/config";
import { createSmtpMailer } from "@/server/email/mailer";
import { getBoss, stopBoss } from "@/server/jobs/boss";
import { startEmailWorker } from "@/server/jobs/email-worker";
import { errorSummary } from "@/server/jobs/error-summary";
import { createShutdown } from "./shutdown";

let stopping = false;

async function main() {
  const shutdown = createShutdown(stopBoss, (code) => process.exit(code));
  const onSignal = () => {
    stopping = true;
    void shutdown();
  };
  // Before anything starts, because a stop can come while the database is still being reached.
  process.on("SIGTERM", onSignal);
  process.on("SIGINT", onSignal);

  const boss = await getBoss();
  if (stopping) return;
  await startEmailWorker(boss, createSmtpMailer());
  if (!stopping) console.log("worker ready");
}

main().catch((err) => {
  if (stopping) return; // the stop made the start fail, or no longer needs it; shutdown() exits
  console.error("worker failed to start", errorSummary(err));
  process.exit(1);
});
