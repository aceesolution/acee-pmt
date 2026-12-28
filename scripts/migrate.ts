import "dotenv/config";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, db } from "@/db/client";
import { errorSummary } from "@/server/jobs/error-summary";

/**
 * Applies the migrations in production. `drizzle-kit migrate` does the same, but exits without
 * saying what failed.
 */
async function main() {
  await migrate(db, { migrationsFolder: "drizzle" });
  console.log("migrations applied");
}

main()
  .catch((err) => {
    console.error("migrations failed", errorSummary(err));
    process.exitCode = 1;
  })
  .finally(() => closeDb());
