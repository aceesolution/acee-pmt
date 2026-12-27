import "dotenv/config";
import { createSmtpMailer } from "@/server/email/mailer";
import { getBoss, stopBoss } from "@/server/jobs/boss";
import { startEmailWorker } from "@/server/jobs/email-worker";
import { createShutdown } from "./shutdown";

async function main() {
  const boss = await getBoss();
  await startEmailWorker(boss, createSmtpMailer());
  console.log("worker ready");

  const shutdown = createShutdown(stopBoss, (code) => process.exit(code));
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
