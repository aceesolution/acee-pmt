import { sql } from "drizzle-orm";
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as AUTH_GET } from "@/app/api/auth/[...all]/route";
import { GET as getMe } from "@/app/api/v1/me/route";
import { db } from "@/db/client";
import { account, session, verification } from "@/db/schema";
import { getAuth } from "@/server/auth/auth";
import { authPost, requestResetToken } from "./helpers/auth-http";
import { whileWritesFail } from "./helpers/db";
import { call } from "./helpers/http";
import { createUser, signIn } from "./helpers/users";

vi.mock("@/server/jobs/queue", () => ({ enqueueEmail: vi.fn() }));

const EMAIL = "leak.check@test.local";
const NEW_PASSWORD = "brand-new-password";

afterEach(() => {
  vi.restoreAllMocks();
});

/** Captures everything written to the console or straight to stdout and stderr. */
function captureOutput() {
  const written: string[] = [];
  for (const method of ["log", "info", "warn", "error", "debug", "trace"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => {
      written.push(args.map((a) => (typeof a === "string" ? a : inspect(a, { depth: 20 }))).join(" "));
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, "write").mockImplementation((chunk) => {
      written.push(String(chunk));
      return true;
    });
  }
  return () => written.join("\n");
}

/** A signed-in user, and every secret about them that a failing query could carry. */
async function signedInUser() {
  const user = await createUser({ email: EMAIL });
  const { cookie } = await signIn(user.email, user.password);
  const [{ token }] = await db.select().from(session);
  const [{ password: hash }] = await db.select().from(account);
  const secrets = [token, hash!, user.password, NEW_PASSWORD, EMAIL, decodeURIComponent(cookie.split("=")[1])];
  return { user, cookie, secrets };
}

/** Makes every query on `table` fail while `run` is running. */
async function whileTableIsMissing<T>(table: "sessions" | "users", run: () => Promise<T>) {
  await db.execute(sql.raw(`alter table ${table} rename to ${table}_hidden`));
  try {
    return await run();
  } finally {
    await db.execute(sql.raw(`alter table ${table}_hidden rename to ${table}`));
  }
}

function expectNoSecrets(output: string, secrets: string[]) {
  for (const secret of secrets) expect(output).not.toContain(secret);
  expect(output).not.toContain("params:");
  // A password hash (salt:key) and a token hash.
  expect(output).not.toMatch(/[0-9a-f]{32}:[0-9a-f]{64}|[0-9a-f]{64}/);
}

describe("logging when the database fails under Better Auth", () => {
  it("keeps the password hash and reset token out of a failed password reset", async () => {
    const { user, secrets } = await signedInUser();
    const token = await requestResetToken(user.email);
    const output = captureOutput();

    const res = await whileWritesFail("accounts", "update", () =>
      authPost("/reset-password", { token, newPassword: NEW_PASSWORD }),
    );

    expect(res.status).toBe(500);
    expect(output()).toContain("rejected by test");
    expectNoSecrets(output(), [...secrets, token]);
  });

  it("keeps the session token out of a failed sign-in", async () => {
    const { user, secrets } = await signedInUser();
    const output = captureOutput();

    const res = await whileWritesFail("sessions", "insert", () =>
      authPost("/sign-in/email", { email: user.email, password: user.password }),
    );

    expect(res.status).toBe(500);
    expect(output()).toContain("rejected by test");
    expectNoSecrets(output(), secrets);
  });

  it("keeps the email address out of a sign-in that cannot look the user up", async () => {
    const { user, secrets } = await signedInUser();
    const output = captureOutput();

    const res = await whileTableIsMissing("users", () =>
      authPost("/sign-in/email", { email: user.email, password: user.password }),
    );

    expect(res.status).toBe(500);
    expect(output()).toContain('relation "users" does not exist');
    expectNoSecrets(output(), secrets);
  });

  it.each([
    ["GET /api/auth/get-session", (cookie: string) => call(AUTH_GET, { path: "/api/auth/get-session", headers: { cookie } })],
    ["GET /api/v1/me", (cookie: string) => call(getMe, { headers: { cookie } })],
  ])("keeps the session token out of a failed %s", async (_label, request) => {
    const { cookie, secrets } = await signedInUser();
    const output = captureOutput();

    const res = await whileTableIsMissing("sessions", () => request(cookie));

    expect(res.status).toBe(500);
    expect(output()).toContain('relation "sessions" does not exist');
    expectNoSecrets(output(), secrets);
  });

  it("summarises errors that are nested inside another log argument", async () => {
    const { logger } = await getAuth().$context;
    const output = captureOutput();
    const failed = await db
      .insert(verification)
      .values({ id: "not-a-uuid", identifier: "secret-identifier", value: "secret-value", expiresAt: new Date() })
      .then(
        () => undefined,
        (err: unknown) => err,
      );

    logger.error("something failed", { attempts: [{ error: failed }] });

    expect(output()).toContain("invalid input syntax");
    expect(output()).not.toContain("secret-identifier");
    expect(output()).not.toContain("secret-value");
  });
});

describe("text from a request in Better Auth's own log lines", () => {
  it("cannot start a new line, send terminal codes or fill the log", async () => {
    const lines = vi.spyOn(console, "error").mockImplementation(() => {});
    const redirectTo = `https://evil.test/\n[Better Auth] forged\u001b[2J\u2028${"x".repeat(5000)}`;

    const res = await authPost("/request-password-reset", { email: EMAIL, redirectTo });

    expect(res.status).toBe(403);
    const line = lines.mock.calls.map((args) => args.join(" ")).find((text) => text.includes("evil.test"));
    expect(line).toContain("forged");
    expect(line).not.toMatch(/[\p{Cc}\p{Zl}\p{Zp}]/u);
    expect(line!.length).toBeLessThan(400);
  });

  it("is also cleaned inside an object", async () => {
    const { logger } = await getAuth().$context;
    const lines = vi.spyOn(console, "error").mockImplementation(() => {});
    logger.error("something failed", { path: `/a\nb${"x".repeat(5000)}` });
    const { path } = lines.mock.calls[0].at(-1) as { path: string };
    expect(path).toMatch(/^\/a b/);
    expect(path.length).toBeLessThan(400);
  });
});

// Errors are now thrown out of Better Auth rather than handled in it, which must not change these.
describe("ordinary Better Auth errors", () => {
  it("answers a wrong password with 401 and logs no error", async () => {
    const user = await createUser({ email: EMAIL });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await authPost("/sign-in/email", { email: user.email, password: "wrong-password" });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" });
    expect(error).not.toHaveBeenCalled();
  });

  it("answers too many sign-ins with 429", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const attempt = () => authPost("/sign-in/email", { email: EMAIL, password: "wrong-password" });
    for (let i = 0; i < 10; i++) expect((await attempt()).status).toBe(401);
    const res = await attempt();
    expect(res.status).toBe(429);
    expect(res.body.message).toBe("Too many requests. Please try again later.");
  });

  it("answers an unknown reset token with 400", async () => {
    const res = await authPost("/reset-password", { token: "unknown", newPassword: NEW_PASSWORD });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: "INVALID_TOKEN", message: "Invalid token" });
  });
});
