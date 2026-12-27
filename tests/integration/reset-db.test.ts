import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";

describe("resetDb", () => {
  let other: Pool;

  beforeAll(async () => {
    // Another database on the same throwaway Testcontainers server.
    const url = new URL(process.env.DATABASE_URL!);
    url.pathname = "/postgres";
    other = new Pool({ connectionString: url.toString() });
    await other.query("create table keep_me (id int)");
    await other.query("insert into keep_me values (1)");
  });

  afterAll(async () => {
    await other.query("drop table keep_me");
    await other.end();
  });

  it("refuses to truncate a database that global-setup did not create", async () => {
    await expect(resetDb(other)).rejects.toThrow(/Refusing to truncate database "postgres"/);

    const { rows } = await other.query("select id from keep_me");
    expect(rows).toHaveLength(1);
  });
});
