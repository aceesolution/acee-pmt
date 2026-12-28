import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, db, pool } from "@/db/client";
import { teams } from "@/db/schema";
import { errorSummary } from "@/server/jobs/error-summary";
import { createUserWithPassword } from "@/server/users/credentials";
import { ADMIN, TEAM_NAME } from "../tests/e2e/env";

/** Migrates, empties and seeds the e2e database. */
async function main() {
  // Before anything is changed, ask the live connection: DATABASE_URL can be overridden.
  const current = await pool.query<{ name: string }>("select current_database() as name");
  const { name } = current.rows[0];
  if (!name.endsWith("_e2e")) {
    throw new Error(`Refusing to reset database "${name}": its name must end with "_e2e"`);
  }

  await migrate(db, { migrationsFolder: "drizzle" });
  const { rows } = await pool.query<{ tablename: string }>("select tablename from pg_tables where schemaname = 'public'");
  await db.execute(sql.raw(`truncate ${rows.map((r) => `"${r.tablename}"`).join(", ")} restart identity cascade`));
  // Email jobs left by an interrupted run would be sent in this one. The worker recreates the schema.
  await db.execute(sql`drop schema if exists pgboss cascade`);

  await db.insert(teams).values({ name: TEAM_NAME });
  await createUserWithPassword(db, { ...ADMIN, role: "admin", teamId: null });
  console.log("e2e database seeded");
}

main()
  .catch((err) => {
    // Never the whole error: it can carry the password hash or connection details.
    console.error("e2e seed failed", errorSummary(err));
    process.exitCode = 1;
  })
  .finally(() => closeDb());
