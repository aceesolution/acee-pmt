import { sql } from "drizzle-orm";
import { expect } from "vitest";
import { db, pool } from "@/db/client";
import { boards, cards, columns, projects, teams } from "@/db/schema";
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

/** Waits until `count` database connections are blocked on a lock. */
export async function waitForBlocked(count: number) {
  await expect
    .poll(async () => {
      const { rows } = await db.execute(
        sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
      );
      return rows.length;
    })
    .toBe(count);
}

/** A team written straight to the database, so that it needs no admin. */
export async function insertTeam(name: string) {
  const [team] = await db.insert(teams).values({ name }).returning();
  return team;
}

/** A board written straight to the database, without lists. */
export async function insertBoard(teamId: string, createdBy: string, values: Partial<typeof boards.$inferInsert> = {}) {
  const [board] = await db.insert(boards).values({ name: "Website", ...values, teamId, createdBy }).returning();
  return board;
}

/** A list written straight to the database. */
export async function insertColumn(boardId: string, name: string, position: string, values: Partial<typeof columns.$inferInsert> = {}) {
  const [column] = await db.insert(columns).values({ ...values, boardId, name, position }).returning();
  return column;
}

/** A card written straight to the database. */
export async function insertCard(
  list: typeof columns.$inferSelect,
  createdBy: string,
  values: Partial<typeof cards.$inferInsert> = {},
) {
  const [card] = await db
    .insert(cards)
    .values({ title: "Fix login", position: "a0", ...values, boardId: list.boardId, columnId: list.id, createdBy })
    .returning();
  return card;
}

export async function insertProject(teamId: string, values: Partial<typeof projects.$inferInsert> = {}) {
  const [project] = await db.insert(projects).values({ name: "Shop", clientName: "Acme", ...values, teamId }).returning();
  return project;
}
