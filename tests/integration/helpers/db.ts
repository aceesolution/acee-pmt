import { pool } from "@/db/client";

/** Empties every table in the public schema. Migrations live in the `drizzle` schema and are untouched. */
export async function resetDb(): Promise<void> {
  const { rows } = await pool.query<{ tablename: string }>(
    "select tablename from pg_tables where schemaname = 'public'",
  );
  if (rows.length === 0) return;
  const tables = rows.map((r) => `"${r.tablename}"`).join(", ");
  await pool.query(`truncate ${tables} restart identity cascade`);
}
