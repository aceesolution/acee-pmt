import "dotenv/config";
import { createSmtpMailer } from "@/server/email/mailer";
import { getBoss, stopBoss } from "@/server/jobs/boss";
import { startEmailWorker } from "@/server/jobs/email-worker";

async function main() {
  const boss = await getBoss();
  await startEmailWorker(boss, createSmtpMailer());
  console.log("worker ready");

  const shutdown = async () => {
    console.log("worker stopping");
    await stopBoss();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
