import { execFile } from "node:child_process";
import { Client } from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { pool } from "@/db/client";

const DATABASE = "teamboard_migrate_script";

afterEach(async () => {
  await pool.query(`drop database if exists ${DATABASE} with (force)`);
});

/** Runs the real script with only DATABASE_URL set, as the migrate service in compose.yaml does. */
function migrate(databaseUrl: string) {
  const env = { PATH: process.env.PATH, DATABASE_URL: databaseUrl } as unknown as NodeJS.ProcessEnv;
  return new Promise<{ code: unknown; output: string }>((resolve) => {
    execFile(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env, timeout: 30_000 }, (err, stdout, stderr) => {
      resolve({ code: err ? (err.code ?? "killed") : 0, output: stdout + stderr });
    });
  });
}

describe("scripts/migrate.ts", () => {
  it("creates the app's tables and pg-boss's own, and can run again", async () => {
    await pool.query(`create database ${DATABASE}`);
    const url = new URL(process.env.DATABASE_URL!);
    url.pathname = `/${DATABASE}`;

    for (let run = 0; run < 2; run++) {
      const { code, output } = await migrate(url.href);
      expect(output).toContain("migrations applied");
      expect(code).toBe(0);
    }

    // Not a Pool: its end() returns before the connection is closed, and dropping the database then cuts it off.
    const migrated = new Client({ connectionString: url.href });
    await migrated.connect();
    try {
      const { rows } = await migrated.query("select to_regclass('public.teams') as app, to_regclass('pgboss.job') as jobs");
      expect(rows).toEqual([{ app: "teams", jobs: "pgboss.job" }]);
    } finally {
      await migrated.end();
    }
  });
});
