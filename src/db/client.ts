import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { teamBoardPool?: Pool };

// The pool connects lazily on the first query, so importing this file during `next build` is safe.
export const pool =
  globalForDb.teamBoardPool ?? new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
if (process.env.NODE_ENV !== "production") globalForDb.teamBoardPool = pool;

export const db = drizzle(pool, { schema });

export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbExecutor = Db | Tx;

export async function closeDb(): Promise<void> {
  await pool.end();
  globalForDb.teamBoardPool = undefined;
}
