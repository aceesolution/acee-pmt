import { execFile } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { db, pool } from "@/db/client";
import { account, user } from "@/db/schema";
import { z } from "@/server/http/zod";
import { TEST_DATABASE_NAME } from "./helpers/test-database";
import { createUser, signIn } from "./helpers/users";

const PASSWORD = "first-admin-password";

type Options = { email?: string; name?: string; password?: string; extra?: string[] };

/** Runs the real script. `undefined` leaves the option, or ADMIN_PASSWORD, out. */
function createAdmin(options: Options = {}) {
  const defaults = { email: "admin@example.com", name: "Dev Admin", password: PASSWORD, extra: [] };
  const { email, name, password, extra } = { ...defaults, ...options };
  const args = ["--import", "tsx", "scripts/create-admin.ts"];
  if (email !== undefined) args.push("--email", email);
  if (name !== undefined) args.push("--name", name);
  args.push(...extra);

  // Never the dev database: the child gets the test database, and reads no .env.
  if (!process.env.DATABASE_URL?.endsWith(`/${TEST_DATABASE_NAME}`)) throw new Error("not the test database");
  const env = { ...process.env, DOTENV_PATH: "/dev/null", ADMIN_PASSWORD: password };

  return new Promise<{ code: number | string; stdout: string; stderr: string }>((resolve) => {
    execFile(process.execPath, args, { env, timeout: 20_000 }, (err, stdout, stderr) => {
      resolve({ code: err ? (err.code ?? "killed") : 0, stdout, stderr });
    });
  });
}

const users = () => db.select().from(user);

/** A well-formed address: only its length can make it unacceptable. */
const emailOfLength = (length: number) =>
  `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(length - 197)}.com`;

async function expectRejected(options: Options, message: string) {
  const result = await createAdmin(options);
  expect(result.stderr).toContain(message);
  expect(result.code).toBe(1);
  expect(result.stdout).toBe("");
  const password = "password" in options ? options.password : PASSWORD;
  if (password) expect(result.stderr).not.toContain(password);
  expect(await users()).toEqual([]);
}

describe("create-admin", () => {
  it("creates an active admin with no team who can sign in", async () => {
    const result = await createAdmin({ email: " Admin@Example.com " });

    const [created, ...others] = await users();
    expect(others).toEqual([]);
    expect(created).toMatchObject({
      email: "admin@example.com",
      name: "Dev Admin",
      role: "admin",
      teamId: null,
      active: true,
    });
    expect(result).toEqual({
      code: 0,
      stdout: `Created admin admin@example.com (${created.id}).\n`,
      stderr: "",
    });
    await expect(signIn("admin@example.com", PASSWORD)).resolves.toBeTruthy();
  });

  it("removes the spaces around the name", async () => {
    expect((await createAdmin({ name: "  Dev Admin  " })).code).toBe(0);
    expect(await users()).toMatchObject([{ name: "Dev Admin" }]);
  });

  it("accepts a name of 80 characters", async () => {
    const name = "a".repeat(80);
    expect((await createAdmin({ name })).code).toBe(0);
    expect(await users()).toMatchObject([{ name }]);
  });

  it.each([10, 128])("accepts a password of %i characters", async (length) => {
    const password = "p".repeat(length);
    const result = await createAdmin({ password });
    expect(result.code).toBe(0);
    expect(result.stdout + result.stderr).not.toContain(password);
    await expect(signIn("admin@example.com", password)).resolves.toBeTruthy();
  });

  it.each(["email", "name"])("shows the usage when --%s is missing", async (option) => {
    await expectRejected({ [option]: undefined }, "Usage: pnpm create-admin --email");
  });

  it.each([
    ["a stray argument", "typed-secret-value"],
    ["an unknown option", "--password=typed-secret-value"],
  ])("shows the usage for %s without repeating it", async (_, argument) => {
    const result = await createAdmin({ extra: [argument] });

    expect(result.stdout + result.stderr).not.toContain("typed-secret-value");
    expect(result).toEqual({
      code: 1,
      stdout: "",
      stderr: 'Usage: pnpm create-admin --email you@company.com --name "Your Name"\n',
    });
    expect(await users()).toEqual([]);
  });

  it("rejects an address that is not an email", async () => {
    await expectRejected({ email: "not-an-email" }, "not-an-email is not a valid email address.");
  });

  it("accepts an email of 254 characters", async () => {
    const email = emailOfLength(254);
    expect(email).toHaveLength(254);
    expect((await createAdmin({ email })).code).toBe(0);
    await expect(signIn(email, PASSWORD)).resolves.toBeTruthy();
  });

  it("rejects an email of 255 characters", async () => {
    const email = emailOfLength(255);
    expect(email).toHaveLength(255);
    expect(z.email().safeParse(email).success).toBe(true);
    await expectRejected({ email }, "is not a valid email address.");
  });

  it.each([
    ["a blank name", "   ", "Enter a name"],
    ["a name of 81 characters", "a".repeat(81), "Use 80 characters or fewer"],
    ["a name with a line break", "Dev\nAdmin", "Remove line breaks"],
  ])("rejects %s", async (_, name, message) => {
    await expectRejected({ name }, message);
  });

  it.each([9, 129])("rejects a password of %i characters", async (length) => {
    await expectRejected({ password: "p".repeat(length) }, "Password must be 10 to 128 characters.");
  });

  it("asks for ADMIN_PASSWORD instead of waiting when there is no terminal", async () => {
    await expectRejected({ password: undefined }, "Set ADMIN_PASSWORD");
  });

  it.each([
    ["an email that already has an account", "admin@example.com"],
    ["an email that differs only in case from an account", "ADMIN@Example.com"],
  ])("refuses %s", async (_, email) => {
    await createUser({ email: "admin@example.com" });
    const before = { users: await users(), accounts: await db.select().from(account) };

    const result = await createAdmin({ email });

    expect(result).toEqual({ code: 1, stdout: "", stderr: "A user with admin@example.com already exists.\n" });
    expect({ users: await users(), accounts: await db.select().from(account) }).toEqual(before);
  });

  it("reports an account that appears while it is being created", async () => {
    const other = await pool.connect();
    try {
      // Uncommitted, so the script's lookup does not see it and its insert has to wait for it.
      await other.query("begin");
      await other.query("insert into users (name, email) values ('Other', 'admin@example.com')");
      const running = createAdmin();
      await vi.waitFor(
        async () => {
          const { rowCount } = await pool.query(
            "select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
          );
          expect(rowCount).toBe(1);
        },
        { timeout: 15_000, interval: 50 },
      );
      await other.query("commit");

      expect(await running).toEqual({
        code: 1,
        stdout: "",
        stderr: "A user with admin@example.com already exists.\n",
      });
    } finally {
      // Does nothing after the commit.
      await other.query("rollback");
      other.release();
    }
    expect(await users()).toMatchObject([{ name: "Other" }]);
  });

  it("keeps the password and its hash out of the output when the insert fails", async () => {
    // The account insert is the one that carries the hash.
    await pool.query(`
      create function refuse_account() returns trigger language plpgsql
        as $$ begin raise exception 'accounts are refused'; end $$;
      create trigger refuse_account before insert on accounts for each row execute function refuse_account();
    `);
    try {
      const result = await createAdmin();

      expect(result.code).toBe(1);
      expect(result.stderr).toContain("create-admin failed");
      expect(result.stderr).toContain("accounts are refused");
      const output = result.stdout + result.stderr;
      expect(output).not.toContain(PASSWORD);
      // A scrypt hash is "salt:key" in hex.
      expect(output).not.toMatch(/[0-9a-f]{32}:[0-9a-f]{32}/);
      expect(await users()).toEqual([]);
    } finally {
      await pool.query("drop function refuse_account() cascade");
    }
  });
});
