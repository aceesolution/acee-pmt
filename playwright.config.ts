import { defineConfig, devices } from "@playwright/test";
import { E2E_PORT, e2eEnv } from "./tests/e2e/env";

const ci = Boolean(process.env.CI);

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  // The dev server compiles each page on its first visit.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: ci ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: e2eEnv.APP_URL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm dev --port ${E2E_PORT}`,
    // Not the health check: it needs the database, and a missing one must reach the seed, which says so.
    url: `${e2eEnv.APP_URL}/login`,
    env: e2eEnv,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
