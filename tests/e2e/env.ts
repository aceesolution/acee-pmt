// Everything the e2e run is configured with. It is shared by the web server, the seed and the worker.
export const E2E_PORT = 3100;
const APP_URL = `http://localhost:${E2E_PORT}`;

export const MAILPIT_URL = process.env.MAILPIT_URL ?? "http://localhost:8025";

/**
 * Every variable the app reads is set here, also the empty ones: neither Next nor dotenv replaces a
 * variable that is already set, so nothing from the developer's .env gets into the run.
 */
export const e2eEnv: Record<string, string> = {
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://teamboard:teamboard@localhost:5432/teamboard_e2e",
  APP_URL,
  BETTER_AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-e2e-secret",
  // Mail goes only to the machine whose Mailpit the tests read.
  SMTP_HOST: new URL(MAILPIT_URL).hostname,
  SMTP_PORT: process.env.E2E_SMTP_PORT ?? "1025",
  SMTP_SECURE: "false",
  SMTP_USER: "",
  SMTP_PASSWORD: "",
  MAIL_FROM: "Team Board <noreply@e2e.local>",
  // The worker loads .env through dotenv; this gives it an empty file instead.
  DOTENV_CONFIG_PATH: "/dev/null",
  // next.config.ts: build into a folder of its own, so that your own `pnpm dev` can keep running.
  E2E_RUN: "1",
  NEXT_TELEMETRY_DISABLED: "1",
};

export const TEAM_NAME = "Development";
export const ADMIN = { email: "admin@e2e.local", password: "e2e-admin-password", name: "E2E Admin" };
