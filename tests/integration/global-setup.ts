import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { execFileSync } from "node:child_process";
import { TEST_DATABASE_NAME } from "./helpers/test-database";

let container: StartedPostgreSqlContainer | undefined;

export async function setup() {
  container = await new PostgreSqlContainer("postgres:16-alpine")
    .withDatabase(TEST_DATABASE_NAME)
    .start();
  process.env.DATABASE_URL = container.getConnectionUri();
  process.env.APP_URL = "http://localhost:3000";
  process.env.BETTER_AUTH_SECRET = "integration-test-secret-integration-test";
  process.env.SMTP_HOST = "localhost";
  process.env.SMTP_PORT = "1025";
  process.env.MAIL_FROM = "Team Board <noreply@test.local>";
  execFileSync("pnpm", ["drizzle-kit", "migrate"], { stdio: "inherit", env: process.env });
}

export async function teardown() {
  await container?.stop();
}
