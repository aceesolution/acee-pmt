import { Pool } from "pg";
import { e2eEnv } from "./env";

/** Runs SQL in the test database, for what the app itself cannot be made to do. */
export async function query(sql: string) {
  const pool = new Pool({ connectionString: e2eEnv.DATABASE_URL });
  try {
    await pool.query(sql);
  } finally {
    await pool.end();
  }
}
