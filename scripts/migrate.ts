import "dotenv/config";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { PgBoss } from "pg-boss";
import { closeDb, db } from "@/db/client";
import { errorSummary } from "@/server/jobs/error-summary";

/**
 * Applies the migrations in production. `drizzle-kit migrate` does the same, but exits without
 * saying what failed.
 *
 * pg-boss brings its own tables up to date when it starts. Doing that here means that a failure
 * shows before the old version is replaced.
 */
async function main() {
  await migrate(db, { migrationsFolder: "drizzle" });
  // Not getBoss(), which needs every setting: the migrate service has only DATABASE_URL.
  const boss = new PgBoss({ connectionString: process.env.DATABASE_URL, supervise: false, schedule: false });
  boss.on("error", (err) => console.error("pg-boss error", errorSummary(err)));
  try {
    await boss.start();
  } finally {
    await boss.stop();
  }
  console.log("migrations applied");
}

main()
  .catch((err) => {
    console.error("migrations failed", errorSummary(err));
    process.exitCode = 1;
  })
  .finally(() => closeDb());
