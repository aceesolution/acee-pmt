import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { register } from "@/instrumentation";

const settings = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  APP_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "x".repeat(32),
  SMTP_HOST: "localhost",
  SMTP_PORT: "1025",
  MAIL_FROM: "noreply@localhost",
};

beforeEach(() => {
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function start() {
  const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await register();
  return { exit, output: error.mock.calls.flat().join("\n") };
}

// Only the exit ends the server: Next.js logs an error thrown from `register` and keeps running.
it("ends the web server when a setting is wrong, and names it without its value", async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", "too-short");
  const { exit, output } = await start();
  expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  expect(output).toContain("BETTER_AUTH_SECRET");
  expect(output).not.toContain("too-short");
});

it("lets the web server start when all settings are valid", async () => {
  const { exit, output } = await start();
  expect(exit).not.toHaveBeenCalled();
  expect(output).toBe("");
});
