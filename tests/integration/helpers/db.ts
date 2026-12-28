import { sql } from "drizzle-orm";
import { db, pool } from "@/db/client";
import { TEST_DATABASE_NAME } from "./test-database";

/**
 * Empties every table in the public schema. Migrations live in the `drizzle` schema and are untouched.
 * Refuses to run against any database but the Testcontainers one started by global-setup.
 */
export async function resetDb(target = pool): Promise<void> {
  const client = await target.connect();
  try {
    // Ask the live connection, not DATABASE_URL, and truncate on that same connection.
    const current = await client.query<{ name: string }>("select current_database() as name");
    const { name } = current.rows[0];
    if (name !== TEST_DATABASE_NAME) {
      throw new Error(`Refusing to truncate database "${name}": expected "${TEST_DATABASE_NAME}"`);
    }
    const { rows } = await client.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public'",
    );
    if (rows.length === 0) return;
    const tables = rows.map((r) => `"${r.tablename}"`).join(", ");
    await client.query(`truncate ${tables} restart identity cascade`);
  } finally {
    client.release();
  }
}

/** Makes `operation` on `table` fail inside the database while `run` is running. */
export async function whileWritesFail<T>(table: "sessions" | "accounts", operation: "insert" | "update", run: () => Promise<T>) {
  await db.execute(sql`create function test_reject_write() returns trigger language plpgsql
    as $$ begin raise exception 'rejected by test'; end $$`);
  try {
    await db.execute(
      sql.raw(`create trigger test_reject_write before ${operation} on ${table}
        for each row execute function test_reject_write()`),
    );
    return await run();
  } finally {
    await db.execute(sql`drop function test_reject_write() cascade`);
  }
}
