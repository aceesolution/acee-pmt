import { PgBoss, type QueueOptions } from "pg-boss";
import { env } from "@/lib/env";
import { errorSummary } from "./error-summary";

export const QUEUES = { email: "email" } as const;

// Email jobs hold live password-reset and invite links, which are otherwise stored only as hashes,
// so finished jobs (completed or failed for good) must not stay for pg-boss's default 7 days.
//
// A job that is still active after expireInSeconds counts as failed and is retried. That is how the
// job of a killed worker comes back, so the limit is just above the mailer's SEND_TIMEOUT_MS (120 s).
const QUEUE_OPTIONS: Record<keyof typeof QUEUES, QueueOptions> = {
  email: { deleteAfterSeconds: 60 * 60, expireInSeconds: 150 },
};

// Kept on globalThis outside production so a dev reload does not leave the old instance running.
const globalForBoss = globalThis as unknown as { teamBoardBoss?: { starting?: Promise<PgBoss> } };
const cache = globalForBoss.teamBoardBoss ?? {};
if (process.env.NODE_ENV !== "production") globalForBoss.teamBoardBoss = cache;

async function startBoss(): Promise<PgBoss> {
  // pg-boss only runs its cleanup once a day by default, which would outlast the limit above.
  const boss = new PgBoss({ connectionString: env().DATABASE_URL, maintenanceIntervalSeconds: 60 });
  boss.on("error", (err) => console.error("pg-boss error", errorSummary(err)));
  try {
    await boss.start();
    for (const [key, name] of Object.entries(QUEUES)) {
      const options = QUEUE_OPTIONS[key as keyof typeof QUEUES];
      // createQueue leaves an existing queue as it is, so updateQueue applies the options to it.
      await boss.createQueue(name, options);
      await boss.updateQueue(name, options);
    }
  } catch (err) {
    // Close whatever did start; the start error is the one worth reporting.
    await boss.stop().catch((stopErr) => console.error("pg-boss stop failed", errorSummary(stopErr)));
    throw err;
  }
  return boss;
}

/** One started pg-boss instance per process, with every queue created. */
export function getBoss(): Promise<PgBoss> {
  cache.starting ??= startBoss().catch((err) => {
    cache.starting = undefined; // so that the next call tries again
    throw err;
  });
  return cache.starting;
}

export async function stopBoss(): Promise<void> {
  const pending = cache.starting;
  if (!pending) return;
  cache.starting = undefined;
  // A failed start has already cleaned up, and its error went to whoever called getBoss().
  const boss = await pending.catch(() => undefined);
  await boss?.stop();
}
