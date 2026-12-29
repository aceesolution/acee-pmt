import { sql } from "drizzle-orm";
import type { PoolClient } from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { db, pool } from "@/db/client";

const BACKEND = sql<{ pid: number }>`select pg_backend_pid() as pid`;

/** Drops the network connection of the next client the pool hands out, before its first query. */
function dropNextConnection() {
  pool.once("acquire", (client: PoolClient) => {
    (client as unknown as { connection: { stream: { destroy(): void } } }).connection.stream.destroy();
  });
}

afterEach(() => pool.removeAllListeners("acquire"));

describe("a transaction whose connection is lost", () => {
  it("gives its place in the pool back when it cannot begin", async () => {
    await db.execute(BACKEND);
    const before = pool.totalCount - pool.idleCount;
    dropNextConnection();
    await expect(db.transaction(async (tx) => tx.execute(BACKEND))).rejects.toThrow();
    await expect.poll(() => pool.totalCount - pool.idleCount).toBe(before);
  });

  it("fails without stopping the process when the database ends it between two queries", async () => {
    const lost = db.transaction(async (tx) => {
      const { rows } = await tx.execute(BACKEND);
      await db.execute(sql`select pg_terminate_backend(${rows[0].pid})`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      await tx.execute(BACKEND);
    });
    await expect(lost).rejects.toThrow();
    expect(pool.totalCount - pool.idleCount).toBe(0);
    expect((await db.transaction(async (tx) => tx.execute(BACKEND))).rows).toHaveLength(1);
  });
});
