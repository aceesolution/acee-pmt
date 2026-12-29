import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { teamBoardPool?: Pool };

function createPool(): Pool {
  const created = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    connectionTimeoutMillis: 5000,
  });
  // Without a listener, an error on an idle client (database restart, network drop) kills the process.
  created.on("error", (err) => console.error(err.message));
  return created;
}

// The pool connects lazily on the first query, so importing this file during `next build` is safe.
export const pool = globalForDb.teamBoardPool ?? createPool();
if (process.env.NODE_ENV !== "production") globalForDb.teamBoardPool = pool;

export const db = drizzle(pool, { schema });

// Drizzle's own version never releases the connection when `begin` fails, so each network drop at that
// moment would use up one of the pool's places until the process restarts.
db.transaction = async (run, config) => {
  const client = await pool.connect();
  // The pool stops listening while a connection is in use, and an unheard error kills the process.
  // Whatever the transaction does next on a lost connection fails, so there is nothing to do here.
  const ignore = () => {};
  client.on("error", ignore);
  try {
    return await drizzle(client, { schema }).transaction(run, config);
  } finally {
    client.release();
    client.off("error", ignore);
  }
};

export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbExecutor = Db | Tx;

export async function closeDb(): Promise<void> {
  await pool.end();
  globalForDb.teamBoardPool = undefined;
}
