import { describe, expect, it } from "vitest";
import { pool } from "@/db/client";

describe("database migrations", () => {
  it("creates every M1 table", async () => {
    const { rows } = await pool.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' order by tablename",
    );
    expect(rows.map((r) => r.tablename)).toEqual([
      "accounts",
      "activity",
      "board_stars",
      "boards",
      "cards",
      "columns",
      "invites",
      "projects",
      "sessions",
      "teams",
      "users",
      "verifications",
    ]);
  });
});
