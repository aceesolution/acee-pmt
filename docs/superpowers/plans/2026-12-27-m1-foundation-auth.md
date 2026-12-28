# M1: Foundation, Auth, Invites, Users, Teams, Projects — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A running Team Board server and web app where an admin invites staff by email, staff accept the invite and log in (web with cookies, Flutter with bearer tokens), and admins manage users, teams and client projects through a documented `/api/v1` API.

**Architecture:** One Next.js 16 app (App Router, Node runtime) serves the web UI and the REST API under `/api/v1`. Better Auth handles email/password sessions under `/api/auth`. PostgreSQL holds all data; pg-boss (also in PostgreSQL) queues emails, which a separate worker process sends over SMTP. Every API route goes through one `handler()` wrapper that does auth, CSRF origin checks, Zod validation and the shared error format. Zod schemas also generate the OpenAPI document the Flutter developer uses.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS 4, PostgreSQL 16, Drizzle ORM 0.45 + drizzle-kit 0.31, `pg` 8, Better Auth 1.7 (+ bearer plugin), pg-boss 12, Zod 4, @asteasolutions/zod-to-openapi 9, Nodemailer 11, Vitest 5, @testcontainers/postgresql 12, Playwright 1.66, tsx 4, Docker Compose, Mailpit (dev email).

**Spec:** `docs/superpowers/specs/2026-12-27-team-board-design.md` (milestone M1 in section 8).

**Out of scope for M1** (later milestone plans): boards, lists, cards (M2–M3), live events, notifications, push, `app_settings` and `device_tokens` tables (M4), search and shortcuts (M5).

---

## Conventions used in every task

- Package manager: **pnpm**. Node 24.
- Import alias `@/` → `src/`.
- All app code imports Zod from `@/server/http/zod` (never directly from `zod`), so `.openapi()` is always available.
- Validation failures return HTTP **422** `VALIDATION_FAILED`.
- Commits: one Conventional Commits subject line, no body, no trailers (see the repo's commit conventions). Stage paths explicitly; never `git add -A`.
- Integration tests run against a real PostgreSQL started by Testcontainers (Docker must be running).

## File structure

```
compose.dev.yaml                     dev Postgres + Mailpit
docker/postgres/init.sql             creates the e2e database
tsconfig.e2e.json                    lets the e2e dev server leave tsconfig.json alone
Dockerfile, compose.yaml             production images (web, worker) + Postgres
.env.production.example              production settings, without values
deploy/nginx/teamboard.conf          reverse proxy example
drizzle.config.ts
drizzle/                             generated SQL migrations
openapi/openapi.json                 generated, committed API contract
docs/api-guide.md                    guide for the Flutter developer
scripts/
  create-admin.ts                    bootstrap the first admin
  migrate.ts                         applies migrations in production, also those of pg-boss
  generate-openapi.ts                writes openapi/openapi.json
  e2e-seed.ts                        resets the e2e database
src/
  instrumentation.ts                 runs once when the web server starts
  instrumentation-node.ts            stops it when a setting is wrong
  lib/
    env.ts                           validated environment (lazy)
    roles.ts                         roles, labels, roleRequiresTeam
    admin-changes.ts                 what the admin pages send, ask and format
    app-errors.ts                    expired session and log-out failures
    password-policy.ts               length limits, the forms' password check
    single-line-name.ts              shared rule for one-line names
    auth-client.ts                   Better Auth browser client
    api-client.ts                    fetch wrapper for /api/v1 (browser)
    auth-messages.ts                 what the auth pages say for each failure
  db/
    client.ts                        pg Pool + Drizzle instance, Tx types
    errors.ts                        unique violation helper
    by-name.ts                       sort order for names
    schema/columns.ts                timestamps, roleEnum
    schema/teams.ts
    schema/auth.ts                   users, sessions, accounts, verifications
    schema/invites.ts
    schema/projects.ts
    schema/index.ts
  server/
    http/zod.ts                      Zod extended with .openapi()
    http/id-schema.ts                idSchema for ids sent by clients
    http/errors.ts                   ApiError + error responses
    http/handler.ts                  route wrapper
    http/body.ts                     64 KB limit on request bodies
    http/rate-limit.ts               in-memory limiter + clientIp
    http/openapi.ts                  registry + documentRoute helper
    http/openapi-document.ts         builds the OpenAPI document
    permissions/permissions.ts       can / assertCan
    auth/auth.ts                     Better Auth instance (lazy)
    auth/bearer.ts                   isBearerRequest
    auth/session.ts                  getSessionUser
    auth/active-admin.ts             re-check of the admin inside a write
    auth/guards.ts                   requireUser, requireAdmin (pages)
    auth/email-limits.ts             per-email sign-in and reset limits
    email/templates.ts               invite + reset emails
    email/mailer.ts                  SMTP mailer
    jobs/boss.ts                     pg-boss singleton + queue names
    jobs/queue.ts                    enqueueEmail
    jobs/error-summary.ts            what is safe to log from an error
    jobs/email-worker.ts             email job handler
    teams/{schemas,service,openapi}.ts
    projects/{schemas,service,openapi}.ts
    invites/{token,schemas,service,accept-limiter,openapi}.ts
    users/{credentials,schemas,service,openapi}.ts
    health/openapi.ts
  worker/index.ts                    worker process entry
  worker/shutdown.ts                 run-once signal handling
  components/ui.tsx                  shared form UI
  app/
    api/auth/[...all]/route.ts
    api/v1/health/route.ts
    api/v1/openapi.json/route.ts
    api/v1/docs/route.ts
    api/v1/me/route.ts
    api/v1/users/route.ts
    api/v1/users/[id]/route.ts
    api/v1/teams/route.ts
    api/v1/teams/[id]/route.ts
    api/v1/projects/route.ts
    api/v1/projects/[id]/route.ts
    api/v1/invites/route.ts
    api/v1/invites/[id]/route.ts
    api/v1/invites/accept/route.ts
    login/{layout,page,login-form}.tsx
    forgot-password/{layout,page}.tsx
    reset-password/{layout,page,reset-form}.tsx
    invite/[token]/{layout,page}.tsx
    (app)/{layout,page}.tsx
    (app)/{announcer,app-nav,session-refresh,sign-out-button}.tsx, use-action.ts
    (app)/admin/layout.tsx, create-team-first.tsx
    (app)/admin/users/{page,invite-form,pending-invites,users-list,confirm-dialog}.tsx
    (app)/admin/teams/{page,teams-manager}.tsx
    (app)/admin/projects/{page,projects-manager}.tsx
tests/
  unit/...                           pure logic, no database
  integration/
    global-setup.ts                  starts Postgres, runs migrations
    setup.ts                         truncates tables between tests
    helpers/{db,test-database,users,http}.ts
    *.test.ts
  e2e/
    env.ts, global-setup.ts, mailpit.ts, users.ts, pages.ts, {auth,admin}.spec.ts
playwright.config.ts
vitest.config.mts
.github/workflows/ci.yml
```

---

### Task 1: Scaffold the Next.js project

**Files:**
- Create: whole Next.js scaffold, `.env.example`, `compose.dev.yaml`, `docker/postgres/init.sql`
- Modify: `.gitignore`, `package.json`, `next.config.ts`

- [ ] **Step 1: Generate the scaffold in a temporary folder and move it in**

The repo already has `docs/` and `.git`, so scaffold beside it and copy:

```bash
cd /Users/bishalsunuwar/office-code/service-workflow
pnpm create next-app@16 .scaffold --ts --tailwind --eslint --app --src-dir \
  --import-alias "@/*" --use-pnpm --disable-git --no-agent-feedback --yes
rsync -a .scaffold/ ./
rm -rf .scaffold
```

Expected: `package.json`, `src/app/`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs` now exist at the repo root.

- [ ] **Step 2: Install dependencies**

```bash
pnpm add drizzle-orm@0.45 pg@8 better-auth@1.7 @better-auth/drizzle-adapter@1.7 \
  pg-boss@12 zod@4 @asteasolutions/zod-to-openapi@9 nodemailer@11 dotenv
pnpm add -D drizzle-kit@0.31 @types/pg @types/nodemailer vitest@5 \
  @testcontainers/postgresql@12 @playwright/test@1 tsx@4
```

- [ ] **Step 3: Replace the `scripts` block in `package.json`**

```json
"scripts": {
  "dev": "next dev",
  "build": "next build",
  "lint": "eslint",
  "typecheck": "tsc --noEmit",
  "test": "vitest run",
  "test:unit": "vitest run --project unit",
  "test:integration": "vitest run --project integration",
  "test:e2e": "playwright test",
  "db:generate": "drizzle-kit generate",
  "db:migrate": "drizzle-kit migrate",
  "worker": "tsx src/worker/index.ts",
  "create-admin": "tsx scripts/create-admin.ts",
  "openapi:generate": "tsx scripts/generate-openapi.ts"
}
```

- [ ] **Step 4: Set standalone output in `next.config.ts`**

```ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
};

export default nextConfig;
```

- [ ] **Step 5: Create `compose.dev.yaml`**

```yaml
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: teamboard
      POSTGRES_PASSWORD: teamboard
      POSTGRES_DB: teamboard
    ports:
      - "127.0.0.1:5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
      - ./docker/postgres/init.sql:/docker-entrypoint-initdb.d/init.sql:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U teamboard"]
      interval: 2s
      timeout: 3s
      retries: 30
  mailpit:
    image: axllent/mailpit:latest
    ports:
      - "127.0.0.1:1025:1025"
      - "127.0.0.1:8025:8025"
volumes:
  pgdata:
```

- [ ] **Step 6: Create `docker/postgres/init.sql`**

```sql
CREATE DATABASE teamboard_e2e OWNER teamboard;
```

- [ ] **Step 7: Create `.env.example` and a local `.env`**

`.env.example`:

```dotenv
DATABASE_URL=postgres://teamboard:teamboard@localhost:5432/teamboard
APP_URL=http://localhost:3000
BETTER_AUTH_SECRET=change-me-to-a-random-string-of-at-least-32-characters
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_SECURE=false
SMTP_USER=
SMTP_PASSWORD=
MAIL_FROM="Team Board <noreply@localhost>"
```

```bash
cp .env.example .env
sed -i '' "s|change-me-to-a-random-string-of-at-least-32-characters|$(openssl rand -base64 48 | tr -d '\n')|" .env
```

- [ ] **Step 8: Make sure `.env.example` is committed but `.env` is not**

Append to `.gitignore`:

```gitignore
!.env.example
/test-results/
/playwright-report/
```

Run: `git check-ignore .env && ! git check-ignore .env.example && echo ok`
Expected: prints `.env` then `ok`.

- [ ] **Step 9: Start dev services and the app once**

```bash
docker compose -f compose.dev.yaml up -d --wait
pnpm dev
```

Expected: `http://localhost:3000` shows the Next.js starter page; `http://localhost:8025` shows Mailpit. Stop `pnpm dev` with Ctrl+C.

- [ ] **Step 10: Commit**

```bash
git add .gitignore .env.example compose.dev.yaml docker/ package.json pnpm-lock.yaml \
  next.config.ts tsconfig.json eslint.config.mjs postcss.config.mjs next-env.d.ts \
  src/ public/ README.md AGENTS.md CLAUDE.md 2>/dev/null
git status --short   # confirm nothing unexpected is left unstaged
git commit -m 'chore: scaffold next.js app with dev postgres and mailpit'
```

(Some of the listed files may not exist in this create-next-app version; `git add` of a missing path fails, so drop any path it complains about and re-run.)

---

### Task 2: Validated environment

**Files:**
- Create: `src/lib/env.ts`, `src/instrumentation.ts`, `src/instrumentation-node.ts`
- Test: `tests/unit/lib/env.test.ts`, `tests/unit/instrumentation.test.ts`
- Create: `vitest.config.mts`

- [ ] **Step 1: Create `vitest.config.mts`**

```ts
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const alias = { "@": fileURLToPath(new URL("./src", import.meta.url)) };

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        resolve: { alias },
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
          globalSetup: ["tests/integration/global-setup.ts"],
          setupFiles: ["tests/integration/setup.ts"],
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
```

- [ ] **Step 2: Write the failing test `tests/unit/lib/env.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { parseEnv } from "@/lib/env";

const valid = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  APP_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "x".repeat(32),
  SMTP_HOST: "localhost",
  SMTP_PORT: "1025",
  MAIL_FROM: "Team Board <noreply@localhost>",
};

describe("parseEnv", () => {
  it("parses a valid environment and applies defaults", () => {
    const env = parseEnv(valid);
    expect(env.SMTP_PORT).toBe(1025);
    expect(env.SMTP_SECURE).toBe(false);
    expect(env.SMTP_USER).toBeUndefined();
  });

  it("treats empty SMTP credentials as missing", () => {
    const env = parseEnv({ ...valid, SMTP_USER: "", SMTP_PASSWORD: "" });
    expect(env.SMTP_USER).toBeUndefined();
    expect(env.SMTP_PASSWORD).toBeUndefined();
  });

  it("parses SMTP_SECURE=true", () => {
    expect(parseEnv({ ...valid, SMTP_SECURE: "true" }).SMTP_SECURE).toBe(true);
  });

  it("rejects a short auth secret and names the variable", () => {
    expect(() => parseEnv({ ...valid, BETTER_AUTH_SECRET: "short" })).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(() => parseEnv({ ...valid, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
  });

  it("rejects an APP_URL without an http protocol", () => {
    expect(() => parseEnv({ ...valid, APP_URL: "localhost:3000" })).toThrow(/APP_URL/);
  });

  it("normalises APP_URL to its origin", () => {
    expect(parseEnv({ ...valid, APP_URL: "http://localhost:3000/" }).APP_URL).toBe("http://localhost:3000");
  });

  it("refuses an http APP_URL in production unless the host is this machine", () => {
    const production = { ...valid, NODE_ENV: "production" };
    for (const APP_URL of ["http://board.example.com", "http://localhost.example.com", "http://192.168.1.5:3000"]) {
      expect(() => parseEnv({ ...production, APP_URL }), APP_URL).toThrow(/https[\s\S]*APP_URL/);
    }
    for (const APP_URL of ["https://board.example.com", "http://localhost:3000", "http://127.0.0.1:3000"]) {
      expect(parseEnv({ ...production, APP_URL }).APP_URL).toBe(APP_URL);
    }
    expect(() => parseEnv({ ...valid, APP_URL: "http://board.example.com", NODE_ENV: "development" })).not.toThrow();
  });

  it("names every wrong variable and never shows a value", () => {
    const wrong = Object.fromEntries([...Object.keys(valid), "SMTP_SECURE"].map((name) => [name, "leak"]));
    wrong.SMTP_HOST = wrong.MAIL_FROM = "";
    let message = "";
    try {
      parseEnv(wrong);
    } catch (err) {
      message = (err as Error).message;
    }
    for (const name of Object.keys(wrong)) expect(message).toContain(name);
    expect(message).not.toContain("leak");
  });

  it("rejects a DATABASE_URL that is not postgres", () => {
    expect(() => parseEnv({ ...valid, DATABASE_URL: "mysql://u:p@localhost:3306/db" })).toThrow(/DATABASE_URL/);
  });

  it("rejects the placeholder secret from .env.example", () => {
    const placeholder = "change-me-to-a-random-string-of-at-least-32-characters";
    expect(() => parseEnv({ ...valid, BETTER_AUTH_SECRET: placeholder })).toThrow(/openssl rand -base64 48/);
  });

  it("rejects an SMTP user without a password", () => {
    expect(() => parseEnv({ ...valid, SMTP_USER: "mailer" })).toThrow(/SMTP_USER and SMTP_PASSWORD/);
  });

  it("rejects an SMTP password without a user", () => {
    expect(() => parseEnv({ ...valid, SMTP_PASSWORD: "secret" })).toThrow(/SMTP_USER and SMTP_PASSWORD/);
  });

  it("accepts SMTP credentials given together", () => {
    const env = parseEnv({ ...valid, SMTP_USER: "mailer", SMTP_PASSWORD: "secret" });
    expect(env.SMTP_USER).toBe("mailer");
    expect(env.SMTP_PASSWORD).toBe("secret");
  });

  it("rejects an SMTP_PORT above 65535", () => {
    expect(() => parseEnv({ ...valid, SMTP_PORT: "99999" })).toThrow(/SMTP_PORT/);
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `pnpm test:unit tests/unit/lib/env.test.ts`
Expected: FAIL — cannot resolve `@/lib/env`.

- [ ] **Step 4: Implement `src/lib/env.ts`**

```ts
import { z } from "zod";

const emptyToUndefined = (v: unknown) => (v === "" ? undefined : v);

/** Passwords and session tokens must not cross a network unencrypted. */
function isHttpsOrLocal(url: string): boolean {
  const { protocol, hostname } = new URL(url);
  return protocol === "https:" || ["localhost", "127.0.0.1"].includes(hostname);
}

const schema = z
  .object({
    NODE_ENV: z.string().optional(),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    APP_URL: z.url({ protocol: /^https?$/ }).transform((v) => new URL(v).origin),
    BETTER_AUTH_SECRET: z
      .string()
      .min(32)
      .refine((v) => !v.startsWith("change-me"), {
        message: "Replace the placeholder, for example with the output of `openssl rand -base64 48`",
      }),
    SMTP_HOST: z.string().min(1),
    SMTP_PORT: z.coerce.number().int().positive().max(65535),
    SMTP_SECURE: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    SMTP_USER: z.preprocess(emptyToUndefined, z.string().optional()),
    SMTP_PASSWORD: z.preprocess(emptyToUndefined, z.string().optional()),
    MAIL_FROM: z.string().min(1),
  })
  .refine((v) => Boolean(v.SMTP_USER) === Boolean(v.SMTP_PASSWORD), {
    path: ["SMTP_PASSWORD"],
    message: "Set both SMTP_USER and SMTP_PASSWORD, or neither",
  })
  .refine((v) => v.NODE_ENV !== "production" || isHttpsOrLocal(v.APP_URL), {
    path: ["APP_URL"],
    message: "Use https in production; http is only for localhost and 127.0.0.1",
  });

export type Env = z.infer<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

let cached: Env | undefined;

/** Validated environment, read on first use (not at import, so `next build` works without secrets). */
export function env(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
```

This file imports `zod` directly on purpose: it has no OpenAPI schemas and is also loaded by scripts.

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test:unit tests/unit/lib/env.test.ts`
Expected: 15 passed.

- [ ] **Step 5b: Check the settings when the web server starts**

A thrown error does not stop Next.js, so the check ends the process itself. `next build` does not run it. Write the test `tests/unit/instrumentation.test.ts` first:

```ts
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
```

Then `src/instrumentation.ts`:

```ts
/** Next.js runs this once when the server starts, but not during `next build`, which has no settings. */
export async function register(): Promise<void> {
  // The app has no Edge code, but Next.js compiles this file for Edge too, where process.exit is missing.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { checkSettings } = await import("./instrumentation-node");
    checkSettings();
  }
}
```

And `src/instrumentation-node.ts`:

```ts
import { env } from "@/lib/env";

/** Ends the process with a readable message when a setting is missing or wrong. */
export function checkSettings(): void {
  try {
    env();
  } catch (err) {
    console.error((err as Error).message);
    // Next.js would log a thrown error and keep running, with every request failing.
    process.exit(1);
  }
}
```

Run: `pnpm test:unit tests/unit/instrumentation.test.ts`
Expected: 2 passed.

- [ ] **Step 6: Commit**

```bash
git add vitest.config.mts src/lib/env.ts src/instrumentation.ts src/instrumentation-node.ts tests/unit/lib/env.test.ts tests/unit/instrumentation.test.ts
git commit -m 'feat(env): validated lazy environment config'
```

---

### Task 3: Roles and password policy

**Files:**
- Create: `src/lib/roles.ts`, `src/lib/password-policy.ts`
- Test: `tests/unit/lib/roles.test.ts`

- [ ] **Step 1: Write the failing test `tests/unit/lib/roles.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { roleLabels, roleRequiresTeam, roles } from "@/lib/roles";

describe("roles", () => {
  it("lists the four roles in order", () => {
    expect(roles).toEqual(["admin", "team_lead", "member", "front_desk"]);
  });

  it("has a label for every role", () => {
    for (const role of roles) expect(roleLabels[role]).toBeTruthy();
  });

  it("requires a team only for team leads and members", () => {
    expect(roleRequiresTeam("team_lead")).toBe(true);
    expect(roleRequiresTeam("member")).toBe(true);
    expect(roleRequiresTeam("admin")).toBe(false);
    expect(roleRequiresTeam("front_desk")).toBe(false);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:unit tests/unit/lib/roles.test.ts`
Expected: FAIL — cannot resolve `@/lib/roles`.

- [ ] **Step 3: Implement `src/lib/roles.ts`**

```ts
export const roles = ["admin", "team_lead", "member", "front_desk"] as const;
export type Role = (typeof roles)[number];

export const roleLabels: Record<Role, string> = {
  admin: "Admin",
  team_lead: "Team lead",
  member: "Member",
  front_desk: "Front desk",
};

export function roleRequiresTeam(role: Role): boolean {
  return role === "team_lead" || role === "member";
}
```

- [ ] **Step 4: Implement `src/lib/password-policy.ts`**

```ts
export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test:unit tests/unit/lib/roles.test.ts`
Expected: 3 passed.

- [ ] **Step 6: Commit**

```bash
git add src/lib/roles.ts src/lib/password-policy.ts tests/unit/lib/roles.test.ts
git commit -m 'feat(roles): role list, labels and team requirement'
```

---

### Task 4: Database schema, client and first migration

**Files:**
- Create: `drizzle.config.ts`, `src/db/client.ts`, `src/db/errors.ts`, `src/db/schema/{columns,teams,auth,invites,projects,index}.ts`, `drizzle/*` (generated)
- Create: `tests/integration/global-setup.ts`, `tests/integration/setup.ts`, `tests/integration/helpers/{db,test-database}.ts`
- Test: `tests/integration/{db,invites-schema,email-case,team-deletion,reset-db}.test.ts`, `tests/unit/db/errors.test.ts`

- [ ] **Step 1: Create `src/db/schema/columns.ts`**

```ts
import { pgEnum, timestamp } from "drizzle-orm/pg-core";
import { roles } from "@/lib/roles";

export const roleEnum = pgEnum("role", roles);

export const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};
```

- [ ] **Step 2: Create `src/db/schema/teams.ts`**

```ts
import { pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "./columns";

export const teams = pgTable("teams", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  ...timestamps,
});
```

- [ ] **Step 3: Create `src/db/schema/auth.ts`**

Better Auth finds these tables by the export names `user`, `session`, `account`, `verification`, and their fields by the JS property names below. Do not rename them.

```ts
import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { roleEnum, timestamps } from "./columns";
import { teams } from "./teams";

export const user = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    role: roleEnum("role").notNull().default("member"),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "restrict" }),
    active: boolean("active").notNull().default(true),
    timeZone: text("time_zone"),
    ...timestamps,
  },
  (t) => [check("users_email_lowercase", sql`${t.email} = lower(${t.email})`)],
);

export const session = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

export const account = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (t) => [index("accounts_user_id_idx").on(t.userId)],
);

export const verification = pgTable(
  "verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);
```

- [ ] **Step 4: Create `src/db/schema/invites.ts`**

```ts
import { sql } from "drizzle-orm";
import { check, pgTable, text, timestamp, uuid, uniqueIndex } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { roleEnum, timestamps } from "./columns";
import { teams } from "./teams";

export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    role: roleEnum("role").notNull(),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "restrict" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    invitedBy: uuid("invited_by")
      .notNull()
      .references(() => user.id),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("invites_pending_email_unique").on(t.email).where(sql`accepted_at is null`),
    check("invites_email_lowercase", sql`${t.email} = lower(${t.email})`),
  ],
);
```

- [ ] **Step 5: Create `src/db/schema/projects.ts`**

```ts
import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { timestamps } from "./columns";
import { teams } from "./teams";

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    clientName: text("client_name").notNull(),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id),
    defaultAssigneeId: uuid("default_assignee_id").references(() => user.id, {
      onDelete: "set null",
    }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("projects_team_id_idx").on(t.teamId)],
);
```

- [ ] **Step 6: Create `src/db/schema/index.ts`**

```ts
export * from "./columns";
export * from "./teams";
export * from "./auth";
export * from "./invites";
export * from "./projects";
```

- [ ] **Step 7: Create `src/db/client.ts`**

```ts
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { teamBoardPool?: Pool };

function createPool(): Pool {
  const created = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    connectionTimeoutMillis: 5000,
  });
  // Without a listener, an error on an idle client (database restart, network drop) kills the process.
  created.on("error", (err) => console.error(err.message));
  return created;
}

// The pool connects lazily on the first query, so importing this file during `next build` is safe.
export const pool = globalForDb.teamBoardPool ?? createPool();
if (process.env.NODE_ENV !== "production") globalForDb.teamBoardPool = pool;

export const db = drizzle(pool, { schema });

export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbExecutor = Db | Tx;

export async function closeDb(): Promise<void> {
  await pool.end();
  globalForDb.teamBoardPool = undefined;
}
```

- [ ] **Step 8: Write the failing unit test `tests/unit/db/errors.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { isUniqueViolation } from "@/db/errors";

describe("database error helpers", () => {
  it("detects a unique violation on the error itself", () => {
    expect(isUniqueViolation({ code: "23505" })).toBe(true);
  });

  it("detects a unique violation wrapped by Drizzle in `cause`", () => {
    expect(isUniqueViolation({ cause: { code: "23505" } })).toBe(true);
  });

  it("returns false for other errors and non-objects", () => {
    expect(isUniqueViolation(new Error("boom"))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });

  it("matches a named constraint on the error or its cause", () => {
    expect(isUniqueViolation({ code: "23505", constraint: "a_unique" }, "a_unique")).toBe(true);
    expect(isUniqueViolation({ cause: { code: "23505", constraint: "a_unique" } }, "a_unique")).toBe(true);
  });

  it("returns false when a different or unknown constraint failed", () => {
    expect(isUniqueViolation({ cause: { code: "23505", constraint: "b_unique" } }, "a_unique")).toBe(false);
    expect(isUniqueViolation({ code: "23505" }, "a_unique")).toBe(false);
  });

  it("returns false for a named constraint that failed for another reason", () => {
    expect(isUniqueViolation({ code: "23514", constraint: "a_unique" }, "a_unique")).toBe(false);
  });
});
```

- [ ] **Step 9: Run it to verify it fails**

Run: `pnpm test:unit tests/unit/db/errors.test.ts`
Expected: FAIL — cannot resolve `@/db/errors`.

- [ ] **Step 10: Implement `src/db/errors.ts`**

```ts
type PgError = { code?: unknown; constraint?: unknown };

/** The pg error itself, or the one Drizzle wraps in `cause`. */
function pgError(err: unknown): PgError | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const e = err as PgError & { cause?: PgError };
  if (typeof e.code === "string") return e;
  if (typeof e.cause?.code === "string") return e.cause;
  return undefined;
}

/** With `constraint`, true only if that constraint is the one that failed. */
export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  const e = pgError(err);
  return e?.code === "23505" && (constraint === undefined || e.constraint === constraint);
}
```

- [ ] **Step 11: Run it to verify it passes**

Run: `pnpm test:unit tests/unit/db/errors.test.ts`
Expected: 6 passed.

- [ ] **Step 12: Create `drizzle.config.ts`**

```ts
import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL! },
});
```

`dotenv` does not override variables that are already set, so tests and CI can pass their own `DATABASE_URL`.

- [ ] **Step 13: Generate and apply the migration**

```bash
pnpm db:generate --name init
pnpm db:migrate
```

Expected: `drizzle/0000_init.sql` is created and contains `CREATE TYPE "public"."role"`, `CREATE TABLE "users"`, `"sessions"`, `"accounts"`, `"verifications"`, `"teams"`, `"invites"`, `"projects"`. It also contains the unique index `invites_pending_email_unique`, the checks `users_email_lowercase` and `invites_email_lowercase`, and `ON DELETE restrict` on `users.team_id` and `invites.team_id`. `db:migrate` finishes without errors.

- [ ] **Step 14: Create `tests/integration/helpers/test-database.ts` and `tests/integration/global-setup.ts`**

```ts
/** Only global-setup creates a database with this name; resetDb truncates nothing else. */
export const TEST_DATABASE_NAME = "teamboard_vitest_throwaway";
```


```ts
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
```

- [ ] **Step 15: Create `tests/integration/helpers/db.ts`**

```ts
import { sql } from "drizzle-orm";
import { expect } from "vitest";
import { db, pool } from "@/db/client";
import { teams } from "@/db/schema";
import { TEST_DATABASE_NAME } from "./test-database";

/**
 * Empties every table in the public schema. Migrations live in the `drizzle` schema and are untouched.
 * Refuses to run against any database but the Testcontainers one started by global-setup.
 */
export async function resetDb(target = pool): Promise<void> {
  const client = await target.connect();
  try {
    // Ask the live connection, not DATABASE_URL, and truncate on that same connection.
    const current = await client.query<{ name: string }>("select current_database() as name");
    const { name } = current.rows[0];
    if (name !== TEST_DATABASE_NAME) {
      throw new Error(`Refusing to truncate database "${name}": expected "${TEST_DATABASE_NAME}"`);
    }
    const { rows } = await client.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public'",
    );
    if (rows.length === 0) return;
    const tables = rows.map((r) => `"${r.tablename}"`).join(", ");
    await client.query(`truncate ${tables} restart identity cascade`);
  } finally {
    client.release();
  }
}

/** Makes `operation` on `table` fail inside the database while `run` is running. */
export async function whileWritesFail<T>(table: "sessions" | "accounts", operation: "insert" | "update", run: () => Promise<T>) {
  await db.execute(sql`create function test_reject_write() returns trigger language plpgsql
    as $$ begin raise exception 'rejected by test'; end $$`);
  try {
    await db.execute(
      sql.raw(`create trigger test_reject_write before ${operation} on ${table}
        for each row execute function test_reject_write()`),
    );
    return await run();
  } finally {
    await db.execute(sql`drop function test_reject_write() cascade`);
  }
}

/** Waits until `count` database connections are blocked on a lock. */
export async function waitForBlocked(count: number) {
  await expect
    .poll(async () => {
      const { rows } = await db.execute(
        sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
      );
      return rows.length;
    })
    .toBe(count);
}

/** A team written straight to the database, so that it needs no admin. */
export async function insertTeam(name: string) {
  const [team] = await db.insert(teams).values({ name }).returning();
  return team;
}
```

- [ ] **Step 16: Create `tests/integration/setup.ts`**

```ts
import { afterAll, beforeEach } from "vitest";
import { closeDb } from "@/db/client";
import { resetDb } from "./helpers/db";

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await closeDb();
});
```

- [ ] **Step 17: Write the integration tests**

`tests/integration/db.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { pool } from "@/db/client";

describe("database migrations", () => {
  it("creates every M1 table", async () => {
    const { rows } = await pool.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' order by tablename",
    );
    expect(rows.map((r) => r.tablename)).toEqual([
      "accounts",
      "invites",
      "projects",
      "sessions",
      "teams",
      "users",
      "verifications",
    ]);
  });
});
```

`tests/integration/invites-schema.test.ts`:

```ts
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { isUniqueViolation } from "@/db/errors";
import { invites, user } from "@/db/schema";

async function createInviter(): Promise<string> {
  const [row] = await db.insert(user).values({ name: "Admin", email: "admin@test.local" }).returning();
  return row.id;
}

function invite(invitedBy: string, tokenHash: string) {
  return db.insert(invites).values({
    email: "new@test.local",
    role: "front_desk",
    tokenHash,
    invitedBy,
    expiresAt: new Date(Date.now() + 60_000),
  });
}

describe("pending invites", () => {
  it("rejects a second pending invite for the same email", async () => {
    const inviter = await createInviter();
    await invite(inviter, "first");

    const error = await invite(inviter, "second").then(
      () => undefined,
      (err: unknown) => err,
    );

    expect(isUniqueViolation(error, "invites_pending_email_unique")).toBe(true);
    expect(isUniqueViolation(error, "invites_token_hash_unique")).toBe(false);
  });

  it("allows a new invite once the first is accepted", async () => {
    const inviter = await createInviter();
    await invite(inviter, "first");
    await db.update(invites).set({ acceptedAt: new Date() }).where(eq(invites.tokenHash, "first"));

    await invite(inviter, "second");

    expect(await db.select().from(invites)).toHaveLength(2);
  });
});
```

`tests/integration/email-case.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { invites, user } from "@/db/schema";

describe("email case", () => {
  it("rejects a user email that is not lowercase", async () => {
    await expect(db.insert(user).values({ name: "A", email: "A@test.local" })).rejects.toMatchObject({
      cause: { constraint: "users_email_lowercase" },
    });
  });

  it("rejects an invite email that is not lowercase", async () => {
    const [inviter] = await db.insert(user).values({ name: "A", email: "a@test.local" }).returning();

    await expect(
      db.insert(invites).values({
        email: "New@test.local",
        role: "front_desk",
        tokenHash: "hash",
        invitedBy: inviter.id,
        expiresAt: new Date(Date.now() + 60_000),
      }),
    ).rejects.toMatchObject({ cause: { constraint: "invites_email_lowercase" } });
  });
});
```

`tests/integration/team-deletion.test.ts`:

```ts
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { invites, projects, teams, user } from "@/db/schema";

async function createTeam(): Promise<string> {
  const [team] = await db.insert(teams).values({ name: "Development" }).returning();
  return team.id;
}

const deleteTeam = (id: string) => db.delete(teams).where(eq(teams.id, id));

describe("team deletion", () => {
  it("is refused while a user belongs to the team", async () => {
    const teamId = await createTeam();
    await db.insert(user).values({ name: "M", email: "m@test.local", teamId });

    await expect(deleteTeam(teamId)).rejects.toMatchObject({
      cause: { code: "23503", constraint: "users_team_id_teams_id_fk" },
    });
  });

  it("is refused while an invite points at the team", async () => {
    const teamId = await createTeam();
    const [inviter] = await db.insert(user).values({ name: "A", email: "a@test.local" }).returning();
    await db.insert(invites).values({
      email: "new@test.local",
      role: "member",
      teamId,
      tokenHash: "hash",
      invitedBy: inviter.id,
      expiresAt: new Date(Date.now() + 60_000),
    });

    await expect(deleteTeam(teamId)).rejects.toMatchObject({
      cause: { code: "23503", constraint: "invites_team_id_teams_id_fk" },
    });
  });

  it("is refused while a project belongs to the team", async () => {
    const teamId = await createTeam();
    await db.insert(projects).values({ name: "Website", clientName: "Acme", teamId });

    await expect(deleteTeam(teamId)).rejects.toMatchObject({
      cause: { code: "23503", constraint: "projects_team_id_teams_id_fk" },
    });
  });
});
```

`tests/integration/reset-db.test.ts`:

```ts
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
```

- [ ] **Step 18: Run the integration test**

Run: `pnpm test:integration`
Expected: Testcontainers pulls `postgres:16-alpine` (first run only), migrations apply, 8 passed.

- [ ] **Step 19: Commit**

```bash
git add drizzle.config.ts drizzle/ src/db/ tests/unit/db/ tests/integration/
git commit -m 'feat(db): m1 schema, client and integration test harness'
```

---

### Task 5: Extended Zod, API errors and rate limiter

**Files:**
- Create: `src/server/http/zod.ts`, `src/server/http/errors.ts`, `src/server/http/rate-limit.ts`
- Test: `tests/unit/http/errors.test.ts`, `tests/unit/http/rate-limit.test.ts`

- [ ] **Step 1: Create `src/server/http/zod.ts`**

```ts
import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

extendZodWithOpenApi(z);

export { z };
```

- [ ] **Step 2: Write the failing test `tests/unit/http/errors.test.ts`**

```ts
import { describe, expect, it, vi } from "vitest";
import { ApiError, errorResponse } from "@/server/http/errors";

describe("errorResponse", () => {
  it("maps each code to its HTTP status", () => {
    const cases = [
      ["UNAUTHENTICATED", 401],
      ["FORBIDDEN", 403],
      ["NOT_FOUND", 404],
      ["CONFLICT", 409],
      ["PAYLOAD_TOO_LARGE", 413],
      ["VALIDATION_FAILED", 422],
      ["RATE_LIMITED", 429],
      ["INTERNAL", 500],
    ] as const;
    for (const [code, status] of cases) {
      expect(errorResponse(new ApiError(code, "x")).status).toBe(status);
    }
  });

  it("returns the shared error body", async () => {
    const res = errorResponse(new ApiError("CONFLICT", "Already exists", { field: "name" }));
    expect(await res.json()).toEqual({
      error: { code: "CONFLICT", message: "Already exists", details: { field: "name" } },
    });
  });

  it("hides the message of unexpected errors", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = errorResponse(new Error("database password is hunter2"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error.code).toBe("INTERNAL");
    expect(JSON.stringify(body)).not.toContain("hunter2");
    spy.mockRestore();
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `pnpm test:unit tests/unit/http/errors.test.ts`
Expected: FAIL — cannot resolve `@/server/http/errors`.

- [ ] **Step 4: Implement `src/server/http/errors.ts`**

```ts
export const errorCodes = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION_FAILED",
  "CONFLICT",
  "RATE_LIMITED",
  "PAYLOAD_TOO_LARGE",
  "INTERNAL",
] as const;
export type ErrorCode = (typeof errorCodes)[number];

export const statusByCode: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 422,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  INTERNAL: 500,
};

export class ApiError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }

  get status(): number {
    return statusByCode[this.code];
  }
}

export function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) {
    return Response.json(
      { error: { code: err.code, message: err.message, details: err.details } },
      { status: err.status },
    );
  }
  console.error(err);
  return Response.json(
    { error: { code: "INTERNAL", message: "Something went wrong", details: {} } },
    { status: 500 },
  );
}
```

- [ ] **Step 5: Run it to verify it passes**

Run: `pnpm test:unit tests/unit/http/errors.test.ts`
Expected: 3 passed.

- [ ] **Step 6: Write the failing test `tests/unit/http/rate-limit.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { ApiError } from "@/server/http/errors";
import { clientIp, createRateLimiter } from "@/server/http/rate-limit";

describe("createRateLimiter", () => {
  it("allows up to max hits in a window, then throws RATE_LIMITED", () => {
    const limiter = createRateLimiter({ max: 2, windowMs: 1000 });
    limiter.check("ip", 0);
    limiter.check("ip", 10);
    expect(() => limiter.check("ip", 20)).toThrow(ApiError);
    try {
      limiter.check("ip", 20);
    } catch (e) {
      expect((e as ApiError).code).toBe("RATE_LIMITED");
      expect((e as ApiError).details.retryAfterSeconds).toBe(1);
    }
  });

  it("starts a new window after windowMs", () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 1000 });
    limiter.check("ip", 0);
    expect(() => limiter.check("ip", 1000)).not.toThrow();
  });

  it("tracks keys separately", () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 1000 });
    limiter.check("a", 0);
    expect(() => limiter.check("b", 0)).not.toThrow();
  });
});

describe("clientIp", () => {
  it("uses the first x-forwarded-for address", () => {
    const req = new Request("http://x", { headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2" } });
    expect(clientIp(req)).toBe("1.1.1.1");
  });

  it("falls back to x-real-ip, then 'unknown'", () => {
    expect(clientIp(new Request("http://x", { headers: { "x-real-ip": "3.3.3.3" } }))).toBe("3.3.3.3");
    expect(clientIp(new Request("http://x"))).toBe("unknown");
  });
});
```

- [ ] **Step 7: Run it to verify it fails**

Run: `pnpm test:unit tests/unit/http/rate-limit.test.ts`
Expected: FAIL — cannot resolve `@/server/http/rate-limit`.

- [ ] **Step 8: Implement `src/server/http/rate-limit.ts`**

```ts
import { ApiError } from "./errors";

type Bucket = { count: number; resetAt: number };

/** Fixed-window, in-memory limiter. Fine for a single app process; state resets on restart. */
export function createRateLimiter({ max, windowMs }: { max: number; windowMs: number }) {
  const buckets = new Map<string, Bucket>();
  return {
    check(key: string, now: number = Date.now()): void {
      const bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return;
      }
      if (bucket.count >= max) {
        throw new ApiError("RATE_LIMITED", "Too many attempts. Try again later.", {
          retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000),
        });
      }
      bucket.count += 1;
    },
    reset(): void {
      buckets.clear();
    },
  };
}

/** Nginx sets X-Forwarded-For / X-Real-IP; see deploy/nginx/teamboard.conf. */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.headers.get("x-real-ip") || "unknown";
}
```

- [ ] **Step 9: Run it to verify it passes**

Run: `pnpm test:unit tests/unit/http/rate-limit.test.ts`
Expected: 5 passed.

- [ ] **Step 10: Commit**

```bash
git add src/server/http/ tests/unit/http/
git commit -m 'feat(api): error format, extended zod and rate limiter'
```

---

### Task 6: Permissions

**Files:**
- Create: `src/server/permissions/permissions.ts`
- Test: `tests/unit/permissions/permissions.test.ts`

M1 only has organisation actions. M2 adds board and card actions to the same table.

- [ ] **Step 1: Write the failing test `tests/unit/permissions/permissions.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import type { Role } from "@/lib/roles";
import { ApiError } from "@/server/http/errors";
import { type Action, assertCan, can } from "@/server/permissions/permissions";

const actor = (role: Role) => ({ id: "u1", role, teamId: null });

// Expected result for every role × action. Order: admin, team_lead, member, front_desk.
const matrix: Record<Action, [boolean, boolean, boolean, boolean]> = {
  "users.view": [true, true, true, true],
  "users.manage": [true, false, false, false],
  "invites.manage": [true, false, false, false],
  "teams.view": [true, true, true, true],
  "teams.manage": [true, false, false, false],
  "projects.view": [true, true, true, true],
  "projects.manage": [true, false, false, false],
};
const order: Role[] = ["admin", "team_lead", "member", "front_desk"];

describe("can", () => {
  for (const [action, expected] of Object.entries(matrix) as [Action, boolean[]][]) {
    order.forEach((role, i) => {
      it(`${role} ${expected[i] ? "can" : "cannot"} ${action}`, () => {
        expect(can(actor(role), action)).toBe(expected[i]);
      });
    });
  }
});

describe("assertCan", () => {
  it("throws FORBIDDEN when not allowed", () => {
    expect(() => assertCan(actor("member"), "users.manage")).toThrow(ApiError);
  });

  it("does nothing when allowed", () => {
    expect(() => assertCan(actor("admin"), "users.manage")).not.toThrow();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:unit tests/unit/permissions/permissions.test.ts`
Expected: FAIL — cannot resolve `@/server/permissions/permissions`.

- [ ] **Step 3: Implement `src/server/permissions/permissions.ts`**

```ts
import type { Role } from "@/lib/roles";
import { ApiError } from "@/server/http/errors";

export type Actor = { id: string; role: Role; teamId: string | null };

export type Action =
  | "users.view"
  | "users.manage"
  | "invites.manage"
  | "teams.view"
  | "teams.manage"
  | "projects.view"
  | "projects.manage";

const anyone = () => true;
const isAdmin = (a: Actor) => a.role === "admin";

const rules: Record<Action, (actor: Actor) => boolean> = {
  "users.view": anyone,
  "users.manage": isAdmin,
  "invites.manage": isAdmin,
  "teams.view": anyone,
  "teams.manage": isAdmin,
  "projects.view": anyone,
  "projects.manage": isAdmin,
};

export function can(actor: Actor, action: Action): boolean {
  return rules[action](actor);
}

export function assertCan(actor: Actor, action: Action): void {
  if (!can(actor, action)) {
    throw new ApiError("FORBIDDEN", "You don't have permission to do this");
  }
}
```

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm test:unit tests/unit/permissions/permissions.test.ts`
Expected: 30 passed.

- [ ] **Step 5: Commit**

```bash
git add src/server/permissions/ tests/unit/permissions/
git commit -m 'feat(permissions): role permission table for m1 actions'
```

---

### Task 7: Email templates, mailer, job queue and worker

**Files:**
- Create: `src/server/email/templates.ts`, `src/server/email/mailer.ts`, `src/server/jobs/error-summary.ts`, `src/server/jobs/boss.ts`, `src/server/jobs/queue.ts`, `src/server/jobs/email-worker.ts`, `src/worker/shutdown.ts`, `src/worker/index.ts`
- Test: `tests/unit/email/templates.test.ts`, `tests/unit/email/mailer.test.ts`, `tests/unit/worker/shutdown.test.ts`, `tests/integration/boss.test.ts`, `tests/integration/email-worker.test.ts`, `tests/integration/worker-shutdown.test.ts`

- [ ] **Step 1: Write the failing test `tests/unit/email/templates.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { inviteEmail, resetPasswordEmail } from "@/server/email/templates";

describe("inviteEmail", () => {
  it("includes the link in text and html, addressed to the invitee", () => {
    const msg = inviteEmail({ to: "a@x.com", inviterName: "Sita", url: "http://app/invite/abc" });
    expect(msg.to).toBe("a@x.com");
    expect(msg.kind).toBe("invite");
    expect(msg.subject).toContain("Team Board");
    expect(msg.text).toContain("http://app/invite/abc");
    expect(msg.html).toContain('href="http://app/invite/abc"');
  });

  it("escapes HTML in the inviter's name", () => {
    const msg = inviteEmail({ to: "a@x.com", inviterName: "<b>Bob</b>", url: "http://app/i/1" });
    expect(msg.html).not.toContain("<b>Bob</b>");
    expect(msg.html).toContain("&lt;b&gt;Bob&lt;/b&gt;");
  });
});

describe("resetPasswordEmail", () => {
  it("includes the link and says it expires in 1 hour", () => {
    const msg = resetPasswordEmail({ to: "a@x.com", name: "Ram", url: "http://app/reset?token=t" });
    expect(msg.kind).toBe("reset");
    expect(msg.text).toContain("http://app/reset?token=t");
    expect(msg.text).toContain("1 hour");
  });

  it("escapes HTML in the name", () => {
    const msg = resetPasswordEmail({ to: "a@x.com", name: "<b>Bob</b>", url: "http://app/reset?token=t" });
    expect(msg.html).not.toContain("<b>Bob</b>");
    expect(msg.html).toContain("&lt;b&gt;Bob&lt;/b&gt;");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:unit tests/unit/email/templates.test.ts`
Expected: FAIL, cannot resolve `@/server/email/templates`.

- [ ] **Step 3: Implement `src/server/email/templates.ts`**

`kind` decides how long delivery is retried (see `queue.ts`).

```ts
export type EmailKind = "reset" | "invite";
export type EmailMessage = { kind: EmailKind; to: string; subject: string; text: string; html: string };

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function layout(bodyHtml: string): string {
  return `<!doctype html><html><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#111">${bodyHtml}</body></html>`;
}

export function inviteEmail(input: { to: string; inviterName: string; url: string }): EmailMessage {
  const inviter = escapeHtml(input.inviterName);
  const url = escapeHtml(input.url);
  return {
    kind: "invite",
    to: input.to,
    subject: "You're invited to Team Board",
    text: `${input.inviterName} invited you to Team Board.\n\nCreate your account: ${input.url}\n\nThis link expires in 7 days.`,
    html: layout(
      `<p>${inviter} invited you to Team Board.</p><p><a href="${url}">Create your account</a></p><p>This link expires in 7 days.</p>`,
    ),
  };
}

export function resetPasswordEmail(input: { to: string; name: string; url: string }): EmailMessage {
  const name = escapeHtml(input.name);
  const url = escapeHtml(input.url);
  return {
    kind: "reset",
    to: input.to,
    subject: "Reset your Team Board password",
    text: `Hi ${input.name},\n\nReset your password: ${input.url}\n\nThis link expires in 1 hour. If you didn't ask for this, ignore this email.`,
    html: layout(
      `<p>Hi ${name},</p><p><a href="${url}">Reset your password</a></p><p>This link expires in 1 hour. If you didn't ask for this, ignore this email.</p>`,
    ),
  };
}
```

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm test:unit tests/unit/email/templates.test.ts`
Expected: 3 passed.

- [ ] **Step 5: Write the failing test `tests/unit/email/mailer.test.ts`**

```ts
import { createServer, type AddressInfo, type Server } from "node:net";
import nodemailer from "nodemailer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let server: Server | undefined;

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "postgres://u:p@localhost:5432/db");
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_SECRET", "unit-test-secret-unit-test-secret-unit");
  vi.stubEnv("SMTP_HOST", "localhost");
  vi.stubEnv("SMTP_PORT", "1025");
  vi.stubEnv("SMTP_SECURE", "false");
  vi.stubEnv("SMTP_USER", "");
  vi.stubEnv("SMTP_PASSWORD", "");
  vi.stubEnv("MAIL_FROM", "Team Board <noreply@test.local>");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  server?.close();
  server = undefined;
});

/** Loaded again each time, because env() keeps the first settings it reads. */
async function createSmtpMailer() {
  vi.resetModules();
  return (await import("@/server/email/mailer")).createSmtpMailer();
}

function stubLogin() {
  vi.stubEnv("SMTP_USER", "mail-user");
  vi.stubEnv("SMTP_PASSWORD", "mail-password");
}

const message = { kind: "reset" as const, to: "a@x.com", subject: "Hi", text: "Hello", html: "<p>Hello</p>" };

/** An SMTP server without encryption that offers a login. Resolves to everything it receives. */
async function plainSmtpServer({ greeting = "220 ready\r\n" } = {}) {
  const received: string[] = [];
  server = createServer((socket) => {
    let inData = false;
    socket.on("error", () => {});
    if (greeting) socket.write(greeting);
    socket.on("data", (chunk) => {
      const text = chunk.toString();
      received.push(text);
      if (inData) {
        if (!received.join("").endsWith("\r\n.\r\n")) return;
        inData = false;
        socket.write("250 accepted\r\n");
      } else if (text.startsWith("EHLO")) socket.write("250-test\r\n250 AUTH PLAIN LOGIN\r\n");
      else if (text.startsWith("AUTH")) socket.write("235 welcome\r\n");
      else if (text.startsWith("DATA")) {
        inData = true;
        socket.write("354 go on\r\n");
      } else socket.write("250 ok\r\n");
    });
  });
  const listening = server;
  await new Promise<void>((resolve) => listening.listen(0, "127.0.0.1", resolve));
  vi.stubEnv("SMTP_HOST", "127.0.0.1");
  vi.stubEnv("SMTP_PORT", String((listening.address() as AddressInfo).port));
  return received;
}

describe("createSmtpMailer", () => {
  it("gives up on an SMTP server that does not answer", async () => {
    const createTransport = vi.spyOn(nodemailer, "createTransport");

    await createSmtpMailer();

    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000 }),
    );
  });

  it.each([true, false])("passes the login and SMTP_SECURE=%s from the settings", async (secure) => {
    stubLogin();
    vi.stubEnv("SMTP_SECURE", String(secure));
    const createTransport = vi.spyOn(nodemailer, "createTransport");

    await createSmtpMailer();

    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ secure, auth: { user: "mail-user", pass: "mail-password" } }),
    );
  });

  it("sends nothing private to a server that takes a login but offers no encryption", async () => {
    stubLogin();
    const received = await plainSmtpServer();

    await expect((await createSmtpMailer()).send(message, "job-1")).rejects.toMatchObject({ code: expect.any(String) });

    expect(received.join("")).not.toMatch(/AUTH|MAIL FROM|Hello/);
  });

  it("sends without encryption when there is no login, as to a local Mailpit", async () => {
    const received = await plainSmtpServer();

    await (await createSmtpMailer()).send(message, "job-1");

    expect(received.join("")).toContain("Hello");
  });

  it.each(["Team Board <noreply@test.local>", "noreply@test.local"])(
    "gives every attempt of a job the same Message-ID, from %s",
    async (from) => {
      vi.stubEnv("MAIL_FROM", from);
      const received = await plainSmtpServer();
      const mailer = await createSmtpMailer();

      await mailer.send(message, "job-1");
      await mailer.send(message, "job-1");

      expect(received.join("").match(/^Message-ID: .*$/gim)).toEqual([
        "Message-ID: <job-1@test.local>",
        "Message-ID: <job-1@test.local>",
      ]);
    },
  );

  it("ends a send that takes too long as a whole", async () => {
    await plainSmtpServer({ greeting: "" });
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => realTimeout(100));

    await expect((await createSmtpMailer()).send(message, "job-1")).rejects.toMatchObject({ code: "EABORT" });

    expect(timeout).toHaveBeenCalledWith(120_000);
  });
});
```

- [ ] **Step 6: Run it to verify it fails**

Run: `pnpm test:unit tests/unit/email/mailer.test.ts`
Expected: FAIL, cannot resolve `@/server/email/mailer`.

- [ ] **Step 7: Implement `src/server/email/mailer.ts`**

```ts
import nodemailer from "nodemailer";
import { env } from "@/lib/env";
import type { EmailMessage } from "./templates";

/** `id` stays the same when a message is sent again, so that a mail system can drop the second copy. */
export type Mailer = { send(message: EmailMessage, id: string): Promise<void> };

/**
 * The limit for one send as a whole. The timeouts below cover single steps and silence only, so
 * without it a slow server could hold a send for longer than the queue's expireInSeconds.
 */
export const SEND_TIMEOUT_MS = 120_000;

export function createSmtpMailer(): Mailer {
  const e = env();
  const transport = nodemailer.createTransport({
    host: e.SMTP_HOST,
    port: e.SMTP_PORT,
    secure: e.SMTP_SECURE,
    // Without this, nodemailer goes on unencrypted when the server does not offer STARTTLS.
    requireTLS: !e.SMTP_SECURE && Boolean(e.SMTP_USER),
    // nodemailer waits minutes by default, which would hold up the queue and a worker shutdown.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
    auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD } : undefined,
  });
  // The domain is in the From address anyway. nodemailer's own default is a new id for each attempt.
  const domain = e.MAIL_FROM.match(/@([^\s<>@]+)>?\s*$/)?.[1] ?? "team-board.invalid";
  return {
    async send(message, id) {
      // A variable, because @types/nodemailer does not know `signal` yet.
      const options = {
        from: e.MAIL_FROM,
        ...message,
        messageId: `<${id}@${domain}>`,
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      };
      await transport.sendMail(options);
    },
  };
}
```

- [ ] **Step 8: Write the failing test `tests/integration/boss.test.ts`**

```ts
import { PgBoss } from "pg-boss";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { pool } from "@/db/client";
import { SEND_TIMEOUT_MS } from "@/server/email/mailer";
import { QUEUES, getBoss, stopBoss } from "@/server/jobs/boss";
import { enqueueEmail } from "@/server/jobs/queue";

afterEach(async () => {
  vi.restoreAllMocks();
  await stopBoss();
});

afterAll(async () => {
  // pg-boss tables are not reset between tests, so a worker in another file would pick these up.
  await (await getBoss()).deleteAllJobs(QUEUES.email);
  await stopBoss();
});

const message = (to: string) => ({ kind: "reset" as const, to, subject: "Hi", text: "Hello", html: "<p>Hello</p>" });

async function jobFor(to: string) {
  const { rows } = await pool.query<{ id: string; state: string; deletion_seconds: number; expire_seconds: number }>(
    "select id, state, deletion_seconds, expire_seconds from pgboss.job where name = $1 and data->>'to' = $2",
    [QUEUES.email, to],
  );
  return rows[0];
}

describe("getBoss", () => {
  it("tries again after a failed start", async () => {
    vi.spyOn(PgBoss.prototype, "start").mockRejectedValueOnce(new Error("database is down"));
    const stop = vi.spyOn(PgBoss.prototype, "stop");

    await expect(getBoss()).rejects.toThrow("database is down");
    expect(stop).toHaveBeenCalledTimes(1);

    const boss = await getBoss();
    expect(await boss.getQueue(QUEUES.email)).not.toBeNull();
  });

  it("stops the started instance when setting up the queues fails", async () => {
    vi.spyOn(PgBoss.prototype, "createQueue").mockRejectedValueOnce(new Error("no queue"));
    const stop = vi.spyOn(PgBoss.prototype, "stop");

    await expect(getBoss()).rejects.toThrow("no queue");
    expect(stop).toHaveBeenCalledTimes(1);
    await expect(getBoss()).resolves.toBeInstanceOf(PgBoss);
  });

  it("starts one instance for simultaneous calls", async () => {
    const start = vi.spyOn(PgBoss.prototype, "start");

    const [first, second] = await Promise.all([getBoss(), getBoss()]);
    expect(second).toBe(first);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("lets stopBoss run while a start is failing", async () => {
    vi.spyOn(PgBoss.prototype, "start").mockRejectedValueOnce(new Error("database is down"));

    const first = expect(getBoss()).rejects.toThrow("database is down");
    await expect(stopBoss()).resolves.toBeUndefined();
    await first;
  });
});

describe("dev reloads", () => {
  it("reuses the started instance when the module is loaded again", async () => {
    const boss = await getBoss();
    vi.resetModules();
    const reloaded = await import("@/server/jobs/boss");

    expect(reloaded.getBoss).not.toBe(getBoss);
    expect(await reloaded.getBoss()).toBe(boss);
  });
});

describe("pg-boss error logging", () => {
  const failure = (message: string) => Object.assign(new Error(message), { code: "57P01", detail: "private" });

  it("logs only the message, code and stack of an error event", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    (await getBoss()).emit("error", failure("connection lost"));

    expect(error.mock.calls).toEqual([["pg-boss error", { message: "connection lost", code: "57P01", stack: expect.any(String) }]]);
  });

  it("logs only the message, code and stack when the cleanup stop fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(PgBoss.prototype, "createQueue").mockRejectedValueOnce(new Error("no queue"));
    const stop = vi.spyOn(PgBoss.prototype, "stop").mockRejectedValueOnce(failure("cannot stop"));

    await expect(getBoss()).rejects.toThrow("no queue");

    expect(error.mock.calls).toEqual([["pg-boss stop failed", { message: "cannot stop", code: "57P01", stack: expect.any(String) }]]);
    await (stop.mock.contexts[0] as PgBoss).stop(); // the mocked call left it running
  });
});

describe("email job expiry", () => {
  it("gives an existing queue a limit just above the longest send", async () => {
    await (await getBoss()).updateQueue(QUEUES.email, { expireInSeconds: 900 });
    await stopBoss();

    await enqueueEmail(message("expiry@x.com"));

    const { expire_seconds } = await jobFor("expiry@x.com");
    expect(expire_seconds * 1000).toBeGreaterThan(SEND_TIMEOUT_MS);
    expect(expire_seconds).toBe(150);
  });
});

describe("email job retention", () => {
  it("applies the 1 hour limit to a queue that already exists", async () => {
    await (await getBoss()).updateQueue(QUEUES.email, { deleteAfterSeconds: 604_800 });
    await stopBoss();

    await enqueueEmail(message("existing@x.com"));

    expect((await jobFor("existing@x.com")).deletion_seconds).toBe(3600);
  });

  // Runs pg-boss's own cleanup, so it also covers how often that cleanup is allowed to run.
  it.each(["completed", "failed"] as const)("deletes a %s job after 1 hour", async (state) => {
    const to = `${state}@x.com`;
    const boss = await getBoss();
    await enqueueEmail(message(to));
    const { id } = await jobFor(to);
    // No retries left, so that fail() is permanent.
    await pool.query("update pgboss.job set retry_limit = 0 where id = $1", [id]);
    await boss.fetch(QUEUES.email, { batchSize: 100 });
    if (state === "completed") await boss.complete(QUEUES.email, id);
    else await boss.fail(QUEUES.email, id);
    expect((await jobFor(to)).state).toBe(state);

    await pool.query("update pgboss.job set completed_on = now() - interval '61 minutes' where id = $1", [id]);
    await pool.query("update pgboss.queue set maintain_on = now() - interval '5 minutes' where name = $1", [
      QUEUES.email,
    ]);
    await boss.supervise(QUEUES.email);

    expect(await jobFor(to)).toBeUndefined();
  });
});
```

- [ ] **Step 9: Run it to verify it fails**

Run: `pnpm test:integration tests/integration/boss.test.ts`
Expected: FAIL, cannot resolve `@/server/jobs/boss`.

- [ ] **Step 10: Implement `src/server/jobs/error-summary.ts`**

A Drizzle error lists the query parameters in its message and stack, so both come from the driver error under it. `withoutErrorValues` is for the Better Auth logger in Task 8. Task 8 and Task 13 hold the tests.

```ts
import { DrizzleQueryError } from "drizzle-orm";

const MAX_LOG_TEXT = 300;

/** What is safe to log from a database error: the whole object can carry query values. */
export function errorSummary(err: unknown): { message?: string; code?: string; stack?: string } {
  // Drizzle's own message, and so its stack, lists the query parameters; the driver's error
  // underneath does not. All three come from the same object, so that none can bring them back.
  const source = err instanceof DrizzleQueryError ? err.cause : err;
  const { message, code, stack } = (source ?? {}) as { message?: string; code?: string; stack?: string };
  return { message, code, stack };
}

/** One log line of bounded length: text from a request must not forge lines or fill the log. */
function logText(text: string): string {
  const start = text.slice(0, MAX_LOG_TEXT).replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ");
  return text.length > MAX_LOG_TEXT ? `${start}...` : start;
}

/**
 * A log argument with every error in it, however deeply nested in objects and arrays, replaced by
 * its summary, and all other text by one short line. Anything nested too deeply to check is left out, which also ends cycles.
 */
export function withoutErrorValues(value: unknown, depth = 0): unknown {
  if (value instanceof Error) return errorSummary(value);
  if (typeof value === "string") return logText(value);
  if (typeof value !== "object" || value === null) return value;
  if (depth === 4) return "[not logged]";
  const clean = (item: unknown) => withoutErrorValues(item, depth + 1);
  if (Array.isArray(value)) return value.map(clean);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clean(item)]));
}
```

- [ ] **Step 11: Implement `src/server/jobs/boss.ts`**

Beyond starting pg-boss:

- A failed start must not stay cached, or one database outage at first use breaks every later email until a restart. The half-started instance is stopped.
- Email jobs hold live reset and invite links, so the queue sets `deleteAfterSeconds` to 1 hour. In pg-boss 12 jobs inherit it from the queue when sent. `createQueue` ignores an existing queue, hence `updateQueue`. The cleanup runs once per `maintenanceIntervalSeconds` (default 24 hours), so that is lowered to 60 seconds. It covers completed and permanently failed jobs, and only runs while a web or worker process is up.
- pg-boss errors are logged as message and code only.
- Outside production the instance is kept on `globalThis`, as in `src/db/client.ts`.

```ts
import { PgBoss, type QueueOptions } from "pg-boss";
import { env } from "@/lib/env";
import { errorSummary } from "./error-summary";

export const QUEUES = { email: "email" } as const;

// Email jobs hold live password-reset and invite links, which are otherwise stored only as hashes,
// so finished jobs (completed or failed for good) must not stay for pg-boss's default 7 days.
//
// A job that is still active after expireInSeconds counts as failed and is retried. That is how the
// job of a killed worker comes back, so the limit is just above the mailer's SEND_TIMEOUT_MS (120 s).
const QUEUE_OPTIONS: Record<keyof typeof QUEUES, QueueOptions> = {
  email: { deleteAfterSeconds: 60 * 60, expireInSeconds: 150 },
};

// Kept on globalThis outside production so a dev reload does not leave the old instance running.
const globalForBoss = globalThis as unknown as { teamBoardBoss?: { starting?: Promise<PgBoss> } };
const cache = globalForBoss.teamBoardBoss ?? {};
if (process.env.NODE_ENV !== "production") globalForBoss.teamBoardBoss = cache;

async function startBoss(): Promise<PgBoss> {
  // pg-boss only runs its cleanup once a day by default, which would outlast the limit above.
  const boss = new PgBoss({ connectionString: env().DATABASE_URL, maintenanceIntervalSeconds: 60 });
  boss.on("error", (err) => console.error("pg-boss error", errorSummary(err)));
  try {
    await boss.start();
    for (const [key, name] of Object.entries(QUEUES)) {
      const options = QUEUE_OPTIONS[key as keyof typeof QUEUES];
      // createQueue leaves an existing queue as it is, so updateQueue applies the options to it.
      await boss.createQueue(name, options);
      await boss.updateQueue(name, options);
    }
  } catch (err) {
    // Close whatever did start; the start error is the one worth reporting.
    await boss.stop().catch((stopErr) => console.error("pg-boss stop failed", errorSummary(stopErr)));
    throw err;
  }
  return boss;
}

/** One started pg-boss instance per process, with every queue created. */
export function getBoss(): Promise<PgBoss> {
  cache.starting ??= startBoss().catch((err) => {
    cache.starting = undefined; // so that the next call tries again
    throw err;
  });
  return cache.starting;
}

export async function stopBoss(): Promise<void> {
  const pending = cache.starting;
  if (!pending) return;
  cache.starting = undefined;
  // A failed start has already cleaned up, and its error went to whoever called getBoss().
  const boss = await pending.catch(() => undefined);
  await boss?.stop();
}
```

- [ ] **Step 12: Write the failing test `tests/integration/email-worker.test.ts`**

```ts
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { pool } from "@/db/client";
import type { EmailMessage } from "@/server/email/templates";
import { QUEUES, getBoss, stopBoss } from "@/server/jobs/boss";
import { startEmailWorker } from "@/server/jobs/email-worker";
import { enqueueEmail } from "@/server/jobs/queue";

// pg-boss tables are not reset between tests, and stopping the instance also stops its workers.
afterEach(async () => {
  vi.restoreAllMocks();
  await (await getBoss()).deleteAllJobs(QUEUES.email);
  await stopBoss();
});

afterAll(async () => {
  await stopBoss();
});

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 15_000) {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 200));
  }
}

const message = (kind: EmailMessage["kind"] = "reset"): EmailMessage => ({
  kind,
  to: "secret.person@x.com",
  subject: "Secret subject",
  text: "http://app/reset?token=secret-token",
  html: '<a href="http://app/reset?token=secret-token">Reset</a>',
});

async function storedJob() {
  const { rows } = await pool.query<{
    id: string;
    state: string;
    retry_limit: number;
    retry_delay: number;
    retry_backoff: boolean;
    retry_delay_max: number;
    retention: number;
    lifetime: number;
  }>(
    `select id, state, retry_limit, retry_delay, retry_backoff, retry_delay_max,
       extract(epoch from keep_until - start_after)::int as retention,
       round(extract(epoch from (data->>'expiresAt')::timestamptz - created_on))::int as lifetime
     from pgboss.job where name = $1`,
    [QUEUES.email],
  );
  return rows[0];
}

/** The shortest time from the first attempt to the last: pg-boss doubles the wait and adds up to as much again. */
function shortestRetrySeconds(job: { retry_limit: number; retry_delay: number; retry_delay_max: number }) {
  let total = 0;
  for (let n = 0; n < job.retry_limit; n++) total += Math.min(job.retry_delay_max, job.retry_delay * 2 ** n);
  return total;
}

describe("enqueueEmail", () => {
  it("retries an invite for at least as long as its link works", async () => {
    await enqueueEmail(message("invite"));

    const job = await storedJob();
    expect(shortestRetrySeconds(job)).toBeGreaterThanOrEqual(job.lifetime);
  });

  it.each([
    { kind: "reset", retryLimit: 12, retryDelayMax: 300, lifetime: 3600 },
    { kind: "invite", retryLimit: 174, retryDelayMax: 3600, lifetime: 604_800 },
  ] as const)("stores the delivery settings for a $kind email", async (expected) => {
    await enqueueEmail(message(expected.kind));

    const job = await storedJob();
    expect(job).toMatchObject({
      retry_limit: expected.retryLimit,
      retry_delay: 30,
      retry_backoff: true,
      retry_delay_max: expected.retryDelayMax,
      retention: expected.lifetime,
    });
    // expiresAt comes from this process's clock and created_on from the database's.
    expect(Math.abs(job.lifetime - expected.lifetime)).toBeLessThan(10);
  });
});

describe("email worker", () => {
  it("sends a queued email through the mailer", async () => {
    const send = vi.fn(async () => {});
    await startEmailWorker(await getBoss(), { send });

    await enqueueEmail(message());

    await waitFor(() => send.mock.calls.length === 1);
    expect(send).toHaveBeenCalledWith(message(), (await storedJob()).id);
  });

  it("completes an expired job without sending it", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const send = vi.fn(async () => {});
    await enqueueEmail(message("invite"));
    const { id } = await storedJob();
    await pool.query(
      `update pgboss.job set data = jsonb_set(data, '{expiresAt}', to_jsonb('2000-01-01T00:00:00.000Z'::text))
       where id = $1`,
      [id],
    );

    await startEmailWorker(await getBoss(), { send });

    await waitFor(async () => (await storedJob()).state === "completed");
    expect(send).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith("email expired, not sent", { id, kind: "invite" });
  });

  const silenceLogs = () =>
    (["log", "info", "warn", "error"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => {}));

  // SMTP errors can quote the recipient and the message back.
  const smtpError = (fields: { code: string; command: string; responseCode?: number }) =>
    Object.assign(new Error("550 secret.person@x.com rejected ?token=secret-token"), fields);

  it.each([
    { name: "a temporary refusal of the recipient", code: "EENVELOPE", command: "RCPT TO", responseCode: 451 },
    { name: "a permanent refusal of the sender", code: "EENVELOPE", command: "MAIL FROM", responseCode: 550 },
    { name: "a refused login", code: "EAUTH", command: "AUTH PLAIN", responseCode: 535 },
    { name: "a lost connection", code: "ECONNECTION", command: "CONN", responseCode: undefined },
  ])("leaves a job to be retried after $name and logs nothing private", async ({ code, command, responseCode }) => {
    const logs = silenceLogs();
    await enqueueEmail(message());
    const { id } = await storedJob();

    const send = () => Promise.reject(smtpError({ code, command, responseCode }));
    await startEmailWorker(await getBoss(), { send });

    await waitFor(async () => (await storedJob()).state === "retry");
    expect(logs.flatMap((spy) => spy.mock.calls)).toEqual([
      ["email send failed", { id, kind: "reset", retryCount: 0, code, responseCode }],
    ]);
  });

  it("does not retry when the server refuses the recipient for good", async () => {
    const logs = silenceLogs();
    await enqueueEmail(message("invite"));
    const { id } = await storedJob();

    const send = () => Promise.reject(smtpError({ code: "EENVELOPE", command: "RCPT TO", responseCode: 550 }));
    await startEmailWorker(await getBoss(), { send });

    await waitFor(async () => (await storedJob()).state === "failed");
    expect(logs.flatMap((spy) => spy.mock.calls)).toEqual([
      ["email given up, will not be sent", { id, kind: "invite", retryCount: 0, code: "EENVELOPE", responseCode: 550 }],
    ]);
  });

  it("says that it gave up when the last retry fails", async () => {
    const logs = silenceLogs();
    await enqueueEmail(message());
    const { id } = await storedJob();
    await pool.query(
      "update pgboss.job set state = 'retry', started_on = now(), retry_count = retry_limit - 1 where id = $1",
      [id],
    );

    const send = () => Promise.reject(smtpError({ code: "ECONNECTION", command: "CONN" }));
    await startEmailWorker(await getBoss(), { send });

    await waitFor(async () => (await storedJob()).state === "failed");
    expect(logs.flatMap((spy) => spy.mock.calls)).toEqual([
      ["email given up, will not be sent", { id, kind: "reset", retryCount: 12, code: "ECONNECTION", responseCode: undefined }],
    ]);
  });
});
```

- [ ] **Step 13: Run it to verify it fails**

Run: `pnpm test:integration tests/integration/email-worker.test.ts`
Expected: FAIL, cannot resolve `@/server/jobs/email-worker`.

- [ ] **Step 14: Implement `src/server/jobs/queue.ts`**

An SMTP outage must not lose mail, so a reset email is retried for most of its hour and an invite until its link expires after 7 days (at most an hour apart). pg-boss restarts `retentionSeconds` at each retry and does not check it when fetching, hence `expiresAt`.

```ts
import { sql } from "drizzle-orm";
import { type SendOptions, fromDrizzle } from "pg-boss";
import type { Tx } from "@/db/client";
import type { EmailKind, EmailMessage } from "@/server/email/templates";
import { QUEUES, getBoss } from "./boss";

export type EmailJob = EmailMessage & { expiresAt: string };

// How long the link in each kind of email stays valid. Retrying for longer is pointless.
const LIFETIME_SECONDS: Record<EmailKind, number> = {
  reset: 60 * 60,
  invite: 7 * 24 * 60 * 60,
};

// The limits must cover the shortest waits: pg-boss doubles the delay (30 s, 60 s, ... up to the maximum)
// and adds a random part of up to as much again. For an invite, 174 retries take 7 days or more, so
// it is the worker's check of expiresAt that ends them.
const SEND_OPTIONS: Record<EmailKind, SendOptions> = {
  reset: { retryLimit: 12, retryDelayMax: 5 * 60 },
  invite: { retryLimit: 174, retryDelayMax: 60 * 60 },
};

/**
 * Queues an email; the worker sends it, retrying with exponential backoff from 30 s.
 * With `tx`, the job is stored only if that transaction commits.
 */
export async function enqueueEmail(message: EmailMessage, tx?: Tx): Promise<void> {
  const boss = await getBoss();
  const lifetime = LIFETIME_SECONDS[message.kind];
  // pg-boss restarts the retention period at each retry and does not check it when fetching,
  // so the worker needs its own deadline.
  const job: EmailJob = { ...message, expiresAt: new Date(Date.now() + lifetime * 1000).toISOString() };
  await boss.send(QUEUES.email, job, {
    ...SEND_OPTIONS[message.kind],
    retryDelay: 30,
    retryBackoff: true,
    retentionSeconds: lifetime,
    ...(tx && { db: fromDrizzle(tx, sql) }),
  });
}
```

- [ ] **Step 15: Implement `src/server/jobs/email-worker.ts`**

A thrown error fails the job, and pg-boss retries it with the options from `enqueueEmail`. The log carries codes only, because an SMTP error message can quote the recipient or the message. An expired job is completed without being sent. A recipient that the server refuses with a 5xx answer is not tried again, and the log says when an email is given up.

```ts
import type { JobResult, PgBoss } from "pg-boss";
import type { Mailer } from "@/server/email/mailer";
import { QUEUES } from "./boss";
import type { EmailJob } from "./queue";

type SmtpError = { code?: string; command?: string; responseCode?: number };

/** The mail server refused the recipient with a 5xx answer. An administrator can fix any other failure. */
const isRecipientRefused = ({ command, responseCode = 0 }: SmtpError) => command === "RCPT TO" && responseCode >= 500;

const WORK_OPTIONS = { includeMetadata: true, perJobResults: true } as const;

export async function startEmailWorker(boss: PgBoss, mailer: Mailer): Promise<void> {
  await boss.work<EmailJob, void, typeof WORK_OPTIONS>(QUEUES.email, WORK_OPTIONS, async (jobs) => {
    const results: JobResult[] = [];
    for (const { id, data, retryCount, retryLimit } of jobs) {
      const { expiresAt, ...message } = data;
      if (Date.parse(expiresAt) <= Date.now()) {
        console.log("email expired, not sent", { id, kind: message.kind });
        results.push({ id, status: "completed" }); // the link in it no longer works
        continue;
      }
      try {
        await mailer.send(message, id);
        results.push({ id, status: "completed" });
      } catch (err) {
        // Codes only: an SMTP error message can quote the recipient or the message.
        const { code, responseCode } = err as SmtpError;
        const details = { id, kind: message.kind, retryCount, code, responseCode };
        const refused = isRecipientRefused(err as SmtpError);
        if (refused || retryCount >= retryLimit) console.error("email given up, will not be sent", details);
        else console.error("email send failed", details);
        // pg-boss retries "failed" until the last retry is used, and never retries "deadletter".
        results.push({ id, status: refused ? "deadletter" : "failed" });
      }
    }
    return results;
  });
}
```

- [ ] **Step 16: Run the tests to verify they pass**

Run: `pnpm test:unit tests/unit/email && pnpm test:integration tests/integration/boss.test.ts tests/integration/email-worker.test.ts`
Expected: all passed (pg-boss polling makes this take a few seconds).

- [ ] **Step 17: Write the failing test `tests/unit/worker/shutdown.test.ts`**

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { createShutdown } from "@/worker/shutdown";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createShutdown", () => {
  it("stops once, and a second call does not exit before the first stop finishes", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    let finish: () => void = () => {};
    const stop = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const exit = vi.fn();
    const shutdown = createShutdown(stop, exit);

    const first = shutdown();
    await shutdown();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalled();

    finish();
    await first;
    expect(exit.mock.calls).toEqual([[0]]);
  });

  it("logs a failed stop and exits 1", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const exit = vi.fn();
    const failure = Object.assign(new Error("connection lost"), { code: "57P01", detail: "private" });

    await createShutdown(() => Promise.reject(failure), exit)();

    expect(error).toHaveBeenCalledWith("worker stop failed", { message: "connection lost", code: "57P01", stack: failure.stack });
    expect(exit.mock.calls).toEqual([[1]]);
  });
});
```

- [ ] **Step 18: Run it to verify it fails**

Run: `pnpm test:unit tests/unit/worker`
Expected: FAIL, cannot resolve `@/worker/shutdown`.

- [ ] **Step 19: Write the failing test `tests/integration/worker-shutdown.test.ts`**

It runs the real worker process against a slow SMTP server.

```ts
import { spawn, type ChildProcess } from "node:child_process";
import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { pool } from "@/db/client";
import { QUEUES, getBoss, stopBoss } from "@/server/jobs/boss";
import { enqueueEmail } from "@/server/jobs/queue";

/** An SMTP server that takes 3 seconds to accept a message. */
function slowSmtpServer() {
  let onData: () => void;
  const receivingData = new Promise<void>((resolve) => (onData = resolve));
  const server = createServer((socket) => {
    let inData = false;
    let body = "";
    socket.on("error", () => {});
    socket.write("220 slow ready\r\n");
    socket.on("data", (chunk) => {
      const text = chunk.toString();
      if (inData) {
        body += text; // the end marker can arrive split across chunks
        if (!body.endsWith("\r\n.\r\n")) return;
        inData = false;
        onData();
        setTimeout(() => socket.write("250 accepted\r\n"), 3000);
      } else if (text.startsWith("DATA")) {
        inData = true;
        socket.write("354 go on\r\n");
      } else if (text.startsWith("QUIT")) {
        socket.end("221 bye\r\n");
      } else {
        socket.write("250 ok\r\n");
      }
    });
  });
  return { server, receivingData };
}

/** Stands in front of the database and holds every connection until `release` says what to do with it. */
function heldDatabase() {
  let onConnection: () => void;
  const connected = new Promise<void>((resolve) => (onConnection = resolve));
  let release: (answer: "connect" | "refuse") => void = () => {};
  const released = new Promise<"connect" | "refuse">((resolve) => (release = resolve));
  const target = new URL(process.env.DATABASE_URL!);
  const server = createServer({ pauseOnConnect: true }, async (socket: Socket) => {
    socket.on("error", () => {});
    onConnection();
    if ((await released) === "refuse") return socket.destroy();
    const upstream = connect(Number(target.port), target.hostname);
    upstream.on("error", () => socket.destroy());
    socket.pipe(upstream).pipe(socket);
  });
  return { server, connected, release };
}

const listen = (server: Server) => new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const portOf = (server: Server) => String((server.address() as AddressInfo).port);

/** Runs the real worker. These settings override .env, which it loads for anything not already set. */
function startWorker(settings: Record<string, string>) {
  const child = spawn(process.execPath, ["--import", "tsx", "src/worker/index.ts"], {
    env: {
      ...process.env,
      SMTP_HOST: "127.0.0.1",
      SMTP_SECURE: "false",
      SMTP_USER: "",
      SMTP_PASSWORD: "",
      ...settings,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  worker = child;
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const exited = new Promise<number | null>((resolve) => child.on("close", resolve));
  return { child, exited, output: () => output };
}

async function jobStates(to: string) {
  const { rows } = await pool.query<{ state: string }>(
    "select state from pgboss.job where name = $1 and data->>'to' = $2",
    [QUEUES.email, to],
  );
  return rows.map((row) => row.state);
}

let server: Server | undefined;
let worker: ChildProcess | undefined;

afterEach(async () => {
  worker?.kill("SIGKILL");
  server?.close();
  await (await getBoss()).deleteAllJobs(QUEUES.email);
});

afterAll(() => stopBoss());

describe("worker process", () => {
  // Ctrl+C pressed twice, or a second "docker stop", sends the same signal again.
  it.each([
    ["SIGTERM", "SIGINT"],
    ["SIGTERM", "SIGTERM"],
    ["SIGINT", "SIGINT"],
  ] as const)("finishes the email it is sending when told to stop by %s and then %s", async (first, second) => {
    const smtp = slowSmtpServer();
    server = smtp.server;
    await listen(server);
    await enqueueEmail({ kind: "reset", to: "slow@x.com", subject: "Hi", text: "Hello", html: "<p>Hello</p>" });

    const { child, exited } = startWorker({ SMTP_PORT: portOf(server) });
    await smtp.receivingData;
    child.kill(first);
    await new Promise((r) => setTimeout(r, 500));
    child.kill(second);

    expect(await exited).toBe(0);
    expect(await jobStates("slow@x.com")).toEqual(["completed"]);
  });

  it.each([
    ["SIGTERM", "connect"],
    ["SIGINT", "connect"],
    ["SIGTERM", "refuse"],
  ] as const)("stops cleanly on %s while it is starting, when the database then answers with %s", async (signal, answer) => {
    const database = heldDatabase();
    server = database.server;
    await listen(server);
    await enqueueEmail({ kind: "reset", to: "early@x.com", subject: "Hi", text: "Hello", html: "<p>Hello</p>" });
    const url = new URL(process.env.DATABASE_URL!);
    url.host = `127.0.0.1:${portOf(server)}`;

    const { child, exited, output } = startWorker({ DATABASE_URL: url.href, SMTP_PORT: "1" });
    await database.connected;
    child.kill(signal);
    await new Promise((r) => setTimeout(r, 500));
    database.release(answer);

    expect(await exited).toBe(0);
    expect(output()).toContain("worker stopping");
    expect(output()).not.toMatch(/worker ready|worker failed to start/);
    expect(await jobStates("early@x.com")).toEqual(["created"]);
  });
});
```

- [ ] **Step 20: Implement `src/worker/shutdown.ts`**

A second signal must not exit while the first stop waits (up to pg-boss's 30 seconds) for an email being sent.

```ts
import { errorSummary } from "@/server/jobs/error-summary";

/**
 * Signal handler that stops the worker once. Later signals do nothing, so that they cannot cut the
 * first stop short while it waits for an email that is being sent.
 */
export function createShutdown(stop: () => Promise<void>, exit: (code: number) => void) {
  let stopping = false;
  return async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    console.log("worker stopping");
    try {
      await stop();
    } catch (err) {
      console.error("worker stop failed", errorSummary(err));
      return exit(1);
    }
    exit(0);
  };
}
```

- [ ] **Step 21: Implement `src/worker/index.ts`**

```ts
import "dotenv/config";
import { createSmtpMailer } from "@/server/email/mailer";
import { getBoss, stopBoss } from "@/server/jobs/boss";
import { startEmailWorker } from "@/server/jobs/email-worker";
import { errorSummary } from "@/server/jobs/error-summary";
import { createShutdown } from "./shutdown";

let stopping = false;

async function main() {
  const shutdown = createShutdown(stopBoss, (code) => process.exit(code));
  const onSignal = () => {
    stopping = true;
    void shutdown();
  };
  // Before anything starts, because a stop can come while the database is still being reached.
  process.on("SIGTERM", onSignal);
  process.on("SIGINT", onSignal);

  const boss = await getBoss();
  if (stopping) return;
  await startEmailWorker(boss, createSmtpMailer());
  if (!stopping) console.log("worker ready");
}

main().catch((err) => {
  if (stopping) return; // the stop made the start fail, or no longer needs it; shutdown() exits
  console.error("worker failed to start", errorSummary(err));
  process.exit(1);
});
```

- [ ] **Step 22: Run them to verify they pass**

Run: `pnpm test:unit tests/unit/worker && pnpm test:integration tests/integration/worker-shutdown.test.ts`
Expected: 5 passed.

- [ ] **Step 23: Run the worker against the dev database**

Run: `pnpm worker`
Expected: prints `worker ready`. Stop it with Ctrl+C (prints `worker stopping`).

- [ ] **Step 24: Commit**

```bash
git add src/server/email/ src/server/jobs/ src/worker/ tests/unit/email/ tests/unit/worker/ tests/integration/boss.test.ts tests/integration/email-worker.test.ts tests/integration/worker-shutdown.test.ts
git commit -m 'feat(jobs): email templates, pg-boss queue and worker'
```

---

### Task 8: Better Auth, session helper and user credentials

**Files:**
- Create: `src/server/http/body.ts`, `src/server/users/credentials.ts`, `src/server/auth/auth.ts`, `src/server/auth/bearer.ts`, `src/server/auth/session.ts`, `src/server/auth/email-limits.ts`, `src/app/api/auth/[...all]/route.ts`
- Modify: `src/server/http/rate-limit.ts` (from Task 5: pruning, `clear`, `undo` and `size`, IPv6 networks), `tests/integration/setup.ts`
- Create: `tests/integration/helpers/{users,http,auth-http}.ts`
- Test: `tests/integration/{auth,auth-logging,auth-limits,auth-ip-limits,auth-endpoints,auth-body-limit,session-cookie,credentials}.test.ts`, `tests/unit/http/rate-limit.test.ts`

Decisions that later tasks depend on:
- Under `/api/auth` only sign-in, sign-out, get-session and the password reset endpoints exist.
- Apps authenticate with the signed token from the `set-auth-token` header. The raw `token` in the sign-in body is refused.
- `getSessionUser` renews a session for bearer requests only. Web cookies are renewed by GET `/api/auth/get-session`.
- Sign-in is limited per IP (30 a minute) and per email in 15 minutes: 10 failures from one address, 50 from all addresses. Reset requests are limited per IP (10 in 5 minutes) and per email in 15 minutes: 3 from one address, 10 from all addresses.
- A password reset is one transaction. After it, the user's other reset links stop working.
- A body over 64 KB gets 413 before Better Auth reads it.

- [ ] **Step 1: Implement `src/server/users/credentials.ts`**

Used by invite acceptance, the create-admin script and tests, so a password account is always created the same way.

```ts
import { hashPassword } from "better-auth/crypto";
import type { DbExecutor } from "@/db/client";
import { account, user } from "@/db/schema";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import type { Role } from "@/lib/roles";
import { ApiError } from "@/server/http/errors";

export type NewUserWithPassword = {
  email: string;
  name: string;
  role: Role;
  teamId: string | null;
  password: string;
};

/** Inserts a user plus the Better Auth "credential" account holding the scrypt password hash. */
export async function createUserWithPassword(executor: DbExecutor, input: NewUserWithPassword) {
  const { length } = input.password;
  if (length < MIN_PASSWORD_LENGTH || length > MAX_PASSWORD_LENGTH) {
    throw new ApiError("VALIDATION_FAILED", "Some fields are invalid", {
      issues: [
        { path: "password", message: `Use ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters` },
      ],
    });
  }
  // Before the first insert, so a failure here cannot leave a user without a password.
  const passwordHash = await hashPassword(input.password);
  const [created] = await executor
    .insert(user)
    .values({
      email: input.email.toLowerCase(),
      name: input.name,
      emailVerified: true,
      role: input.role,
      teamId: input.teamId,
      active: true,
    })
    .returning();
  await executor.insert(account).values({
    userId: created.id,
    accountId: created.id,
    providerId: "credential",
    password: passwordHash,
  });
  return created;
}
```

- [ ] **Step 2: Add pruning, `clear`, `undo` and IPv6 networks to `src/server/http/rate-limit.ts`**

```ts
import { isIPv6 } from "node:net";
import { ApiError } from "./errors";

type Bucket = { count: number; resetAt: number };

/** Fixed-window, in-memory limiter. Fine for a single app process; state resets on restart. */
export function createRateLimiter({ max, windowMs }: { max: number; windowMs: number }) {
  const buckets = new Map<string, Bucket>();
  let nextPruneAt = 0;

  // Once per window, so keys taken from input cannot accumulate and each hit stays cheap.
  function prune(now: number): void {
    if (now < nextPruneAt) return;
    nextPruneAt = now + windowMs;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }

  return {
    check(key: string, now: number = Date.now()): void {
      prune(now);
      const bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return;
      }
      if (bucket.count >= max) {
        throw new ApiError("RATE_LIMITED", "Too many attempts. Try again later.", {
          retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000),
        });
      }
      bucket.count += 1;
    },
    /** Takes back one hit. */
    undo(key: string): void {
      const bucket = buckets.get(key);
      if (bucket && bucket.count > 0) bucket.count -= 1;
    },
    clear(key: string): void {
      buckets.delete(key);
    },
    reset(): void {
      buckets.clear();
      nextPruneAt = 0;
    },
    size(): number {
      return buckets.size;
    },
  };
}

/**
 * Nginx sets X-Forwarded-For / X-Real-IP; see deploy/nginx/teamboard.conf. An IPv6 address counts as
 * its /64 network, because one customer usually has the whole network to pick addresses from.
 */
export function clientIp({ headers }: { headers: Headers }): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const address = forwarded || headers.get("x-real-ip") || "unknown";
  if (!isIPv6(address)) return address;

  const groups = ipv6Groups(address);
  if (groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff") {
    return groups.slice(6).flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]).join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/** The URL parser brings every way of writing the address into one form; `::` is filled in here. */
function ipv6Groups(address: string): string[] {
  const { hostname } = new URL(`http://[${address.split("%")[0]}]`);
  const [start, end] = hostname.slice(1, -1).split("::").map((part) => (part ? part.split(":") : []));
  return [...start, ...Array(8 - start.length - (end?.length ?? 0)).fill("0"), ...(end ?? [])];
}
```

- [ ] **Step 3: Implement `src/server/auth/email-limits.ts`**

```ts
import { createHash } from "node:crypto";
import { clientIp, createRateLimiter } from "@/server/http/rate-limit";

const WINDOW_MS = 15 * 60 * 1000;

/**
 * Two counts per email. The low one is for one client address, so that nobody can lock the owner
 * out from elsewhere. The high one is for all addresses together, because an attacker can use many.
 */
const limiters = {
  signIn: {
    address: createRateLimiter({ max: 10, windowMs: WINDOW_MS }),
    overall: createRateLimiter({ max: 50, windowMs: WINDOW_MS }),
  },
  reset: {
    address: createRateLimiter({ max: 3, windowMs: WINDOW_MS }),
    overall: createRateLimiter({ max: 10, windowMs: WINDOW_MS }),
  },
};

export type EmailLimit = keyof typeof limiters;

/** Hashed so that a very long made-up address cannot make the limiter hold much memory. */
function keys(email: string, headers: Headers) {
  const overall = createHash("sha256").update(email.trim().toLowerCase()).digest("base64");
  return { overall, address: `${overall} ${clientIp({ headers })}` };
}

/** Counted up front and taken back on success, so parallel guesses cannot slip past. */
export function checkEmailLimit(kind: EmailLimit, email: string, headers: Headers): void {
  const key = keys(email, headers);
  // This order matters: attempts from a blocked address must not use up the overall count.
  limiters[kind].address.check(key.address);
  limiters[kind].overall.check(key.overall);
}

export function signInSucceeded(email: string, headers: Headers): void {
  const key = keys(email, headers);
  limiters.signIn.address.clear(key.address);
  // Only its own attempt: the guesses from other addresses still count.
  limiters.signIn.overall.undo(key.overall);
}

/** A new password ends the block that guesses at the old one caused. */
export function passwordWasReset(email: string, headers: Headers): void {
  const key = keys(email, headers);
  limiters.signIn.address.clear(key.address);
  limiters.signIn.overall.clear(key.overall);
}

export function resetEmailLimiters(): void {
  for (const { address, overall } of Object.values(limiters)) {
    address.reset();
    overall.reset();
  }
}
```

- [ ] **Step 4: Implement `src/server/auth/auth.ts`**

```ts
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { bearer } from "better-auth/plugins/bearer";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import * as schema from "@/db/schema";
import { env } from "@/lib/env";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { resetPasswordEmail } from "@/server/email/templates";
import { ApiError } from "@/server/http/errors";
import { errorSummary, withoutErrorValues } from "@/server/jobs/error-summary";
import { enqueueEmail } from "@/server/jobs/queue";
import { checkEmailLimit, type EmailLimit, passwordWasReset, signInSucceeded } from "./email-limits";

// Every Better Auth endpoint the web and mobile apps have no use for. Profile edits go through
// PATCH /api/v1/me, which validates them. `auth.api.*` calls on the server are not affected.
const DISABLED_PATHS = [
  "/account-info",
  "/change-email",
  "/change-password",
  "/delete-user",
  "/delete-user/callback",
  "/error",
  "/get-access-token",
  "/link-social",
  "/list-accounts",
  "/list-sessions",
  "/ok",
  "/refresh-token",
  "/revoke-other-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/send-verification-email",
  "/sign-in/social",
  "/sign-up/email",
  "/unlink-account",
  "/update-session",
  "/update-user",
  "/verify-email",
  "/verify-password",
];

const EMAIL_LIMITED_PATHS: Record<string, EmailLimit> = {
  "/sign-in/email": "signIn",
  "/request-password-reset": "reset",
};

/** The same answer for every address, so it says nothing about which ones have an account. */
function limitEmail(kind: EmailLimit, email: string, headers: Headers): void {
  try {
    checkEmailLimit(kind, email, headers);
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    throw new APIError("TOO_MANY_REQUESTS", { message: "Too many requests. Please try again later." });
  }
}

function createAuth() {
  const e = env();
  return betterAuth({
    appName: "Team Board",
    baseURL: e.APP_URL,
    secret: e.BETTER_AUTH_SECRET,
    trustedOrigins: [e.APP_URL],
    database: drizzleAdapter(db, {
      provider: "pg",
      // Off by default. A password reset that fails halfway must not end the sessions or use up the link.
      transaction: true,
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    advanced: {
      database: { generateId: "uuid" },
      // Set explicitly: Better Auth turns the origin check off by itself under NODE_ENV=test.
      disableOriginCheck: false,
      // The reply must not wait for the email, or its timing would show which addresses exist.
      backgroundTasks: { handler: (promise) => void promise },
    },
    disabledPaths: DISABLED_PATHS,
    // Better Auth and its router print errors whole, and a database error holds its query values:
    // password hashes, session tokens, addresses. So errors it cannot answer are thrown out to the
    // route, and everything it logs itself loses them here.
    onAPIError: { throw: true },
    logger: {
      log: (level, ...args) => console[level]("[Better Auth]", ...args.map((arg) => withoutErrorValues(arg))),
    },
    // Reset tokens are stored hashed, so a leaked database cannot be used to reset passwords.
    verification: { storeIdentifier: "hashed" },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true, // accounts are only created through invites
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      // The new password is already saved here, so nothing in this hook may turn the answer into an error.
      onPasswordReset: async ({ user }, request) => {
        passwordWasReset(user.email, request?.headers ?? new Headers());
        try {
          // The user's other reset links, which someone else may have asked for or found.
          await db.delete(schema.verification).where(eq(schema.verification.value, user.id));
        } catch (err) {
          console.error("other reset links could not be removed", errorSummary(err));
        }
      },
      sendResetPassword: async ({ user, url }) => {
        try {
          await enqueueEmail(resetPasswordEmail({ to: user.email, name: user.name, url }));
        } catch (err) {
          // Only the summary: the whole error can carry the address and the reset link.
          console.error("password reset email could not be queued", errorSummary(err));
        }
      },
    },
    user: {
      additionalFields: {
        role: { type: "string", required: true, input: false, defaultValue: "member" },
        teamId: { type: "string", required: false, input: false },
        active: { type: "boolean", required: true, input: false, defaultValue: true },
        timeZone: { type: "string", required: false, input: false },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // The OAuth callback has a parameter in its path, which `disabledPaths` cannot match.
        if (ctx.path === "/callback/:id") throw new APIError("NOT_FOUND");
        const kind = EMAIL_LIMITED_PATHS[ctx.path];
        // This runs before the body is validated.
        const email: unknown = ctx.body?.email;
        if (kind && typeof email === "string") limitEmail(kind, email, ctx.headers ?? new Headers());
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-in/email" && ctx.context.newSession) {
          signInSucceeded(ctx.body.email, ctx.headers ?? new Headers());
        }
      }),
    },
    databaseHooks: {
      session: {
        create: {
          // Deactivated users cannot start new sessions.
          before: async (session) => {
            const [row] = await db
              .select({ active: schema.user.active })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId));
            return row?.active ? undefined : false;
          },
        },
      },
    },
    rateLimit: {
      enabled: process.env.NODE_ENV !== "test",
      storage: "memory",
      window: 60,
      max: 100,
      customRules: {
        // Generous, because the whole office shares one address. See email-limits.ts for accounts.
        "/sign-in/email": { window: 60, max: 30 },
        "/request-password-reset": { window: 300, max: 10 },
        "/get-session": { window: 60, max: 1000 },
      },
    },
    // Signed, so that a session token read from the database cannot be used on its own.
    plugins: [bearer({ requireSignature: true })],
  });
}

let instance: ReturnType<typeof createAuth> | undefined;

/** Created on first use so `next build` does not need secrets. */
export function getAuth() {
  instance ??= createAuth();
  return instance;
}
```

- [ ] **Step 5: Implement `src/server/auth/bearer.ts` and `src/server/auth/session.ts`**

`bearer.ts` is separate so that tests which mock `session.ts` keep the real check.

```ts
/**
 * Whether the request authenticates with a bearer token. Browsers send cookies and HTTP Basic
 * credentials on their own, but never a bearer token.
 */
export function isBearerRequest(headers: Headers): boolean {
  return /^bearer /i.test(headers.get("authorization") ?? "");
}
```

```ts
import { isAPIError } from "better-auth/api";
import type { Role } from "@/lib/roles";
import { getAuth } from "./auth";
import { isBearerRequest } from "./bearer";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  teamId: string | null;
  active: boolean;
};

/**
 * Reads the session from a cookie (web) or an `Authorization: Bearer` token (apps).
 *
 * Only bearer reads extend the session: a renewed cookie cannot be sent from here, and extending
 * the row alone would stop GET /api/auth/get-session from renewing the cookie.
 */
export async function getSessionUser(headers: Headers): Promise<SessionUser | null> {
  const result = await getAuth()
    .api.getSession({ headers, query: { disableRefresh: !isBearerRequest(headers) } })
    .catch((err: unknown) => {
      // The session was deleted while Better Auth was extending it. Other failures have the same code.
      const deleted = isAPIError(err) && err.status === "UNAUTHORIZED" && err.body?.code === "FAILED_TO_GET_SESSION";
      if (deleted) return null;
      throw err;
    });
  if (!result) return null;
  const u = result.user;
  if (!u.active) return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role as Role,
    teamId: (u.teamId as string | null | undefined) ?? null,
    active: u.active,
  };
}
```

- [ ] **Step 5b: Create `src/server/http/body.ts`**

Counted while reading, because `Content-Length` can be missing or wrong. The route wrapper (Task 9) uses it too.

```ts
import { ApiError } from "./errors";

/** For JSON. deploy/nginx/teamboard.conf allows more, so that this limit gives the answer. */
export const MAX_BODY_BYTES = 64 * 1024;

/** Reads the body, counting as it arrives: Content-Length can be missing or wrong. */
export async function readBody(req: Request): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  for (let next = await reader?.read(); next && !next.done; next = await reader?.read()) {
    size += next.value.byteLength;
    if (size > MAX_BODY_BYTES) {
      throw new ApiError("PAYLOAD_TOO_LARGE", "The request body is over 64 KB");
    }
    chunks.push(next.value);
  }
  return Buffer.concat(chunks);
}
```

- [ ] **Step 6: Create `src/app/api/auth/[...all]/route.ts`**

```ts
import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/server/auth/auth";
import { readBody } from "@/server/http/body";
import { errorResponse } from "@/server/http/errors";

// Better Auth answers its own API errors and throws the rest; see `onAPIError` in its settings.
export const GET = (req: Request) => toNextJsHandler(getAuth()).GET(req).catch(errorResponse);
export const POST = (req: Request) =>
  withLimitedBody(req)
    .then((limited) => toNextJsHandler(getAuth()).POST(limited))
    .catch(errorResponse);

/** Better Auth reads a body of any size, so it gets a copy of the request with a body already read. */
async function withLimitedBody(req: Request): Promise<Request> {
  if (!req.body) return req;
  return new Request(req.url, { method: req.method, headers: req.headers, body: await readBody(req) });
}
```

- [ ] **Step 7: Create `tests/integration/helpers/users.ts`**

```ts
import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import type { Role } from "@/lib/roles";
import { getAuth } from "@/server/auth/auth";
import { createUserWithPassword } from "@/server/users/credentials";

export const TEST_PASSWORD = "correct-horse-battery";

export async function createUser(
  overrides: Partial<{ name: string; email: string; role: Role; teamId: string | null; password: string }> = {},
) {
  const password = overrides.password ?? TEST_PASSWORD;
  const created = await createUserWithPassword(db, {
    name: overrides.name ?? "Test User",
    email: overrides.email ?? `user-${randomUUID()}@test.local`,
    role: overrides.role ?? "member",
    teamId: overrides.teamId ?? null,
    password,
  });
  return { ...created, password };
}

/** Signs in through Better Auth and returns a cookie header (web) and bearer token (apps). */
export async function signIn(email: string, password: string) {
  const res = await getAuth().api.signInEmail({ body: { email, password }, asResponse: true });
  if (!res.ok) throw new Error(`sign-in failed: ${res.status} ${await res.text()}`);
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const token = res.headers.get("set-auth-token");
  return { cookie, token };
}

export async function loginAs(
  role: Role,
  extra: Partial<{ name: string; email: string; teamId: string | null }> = {},
) {
  const user = await createUser({ role, ...extra });
  const { cookie, token } = await signIn(user.email, user.password);
  return { user, headers: { cookie }, token };
}
```

- [ ] **Step 8: Create `tests/integration/helpers/http.ts`**

```ts
type RouteFn = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

/** Calls a Next.js route handler directly with a real Request. */
export async function call(
  fn: RouteFn,
  options: {
    method?: string;
    path?: string;
    headers?: Record<string, string>;
    body?: unknown;
    params?: Record<string, string>;
  } = {},
) {
  const { method = "GET", path = "/", headers = {}, body, params = {} } = options;
  const req = new Request(`http://localhost:3000${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await fn(req, { params: Promise.resolve(params) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}
```

- [ ] **Step 9: Create `tests/integration/helpers/auth-http.ts`**

```ts
import { eq } from "drizzle-orm";
import { expect, vi } from "vitest";
import { POST } from "@/app/api/auth/[...all]/route";
import { db } from "@/db/client";
import { user } from "@/db/schema";
import { getAuth } from "@/server/auth/auth";
import type { EmailMessage } from "@/server/email/templates";
import { enqueueEmail } from "@/server/jobs/queue";
import { call } from "./http";

/** Sends a request through the public route, the way a browser or app would. */
export function authPost(path: string, body: unknown, headers: Record<string, string> = {}) {
  return call(POST, {
    method: "POST",
    path: `/api/auth${path}`,
    headers: { origin: "http://localhost:3000", ...headers },
    body,
  });
}

/** The token in the most recently queued email. The test file must mock the queue module. */
export function lastResetToken(): string {
  const message = vi.mocked(enqueueEmail).mock.calls.at(-1)?.[0] as EmailMessage;
  const token = message.text.match(/reset-password\/([^?\s]+)/)?.[1];
  expect(token).toBeTruthy();
  return token!;
}

/** Asks for a reset for `email` and returns the token from the queued email. */
export async function requestResetToken(email: string) {
  await getAuth().api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } });
  return lastResetToken();
}

export async function readUser(id: string) {
  const [row] = await db.select().from(user).where(eq(user.id, id));
  return row;
}
```

- [ ] **Step 10: Reset the limiters between tests in `tests/integration/setup.ts`**

```ts
import { afterAll, beforeEach } from "vitest";
import { closeDb } from "@/db/client";
import { resetEmailLimiters } from "@/server/auth/email-limits";
import { resetDb } from "./helpers/db";

beforeEach(async () => {
  await resetDb();
  resetEmailLimiters();
});

afterAll(async () => {
  await closeDb();
});
```

- [ ] **Step 11: Write the test `tests/integration/auth.test.ts`**

```ts
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { session, teams, user, verification } from "@/db/schema";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import { getAuth } from "@/server/auth/auth";
import { getSessionUser } from "@/server/auth/session";
import type { EmailMessage } from "@/server/email/templates";
import { authPost, lastResetToken, readUser, requestResetToken } from "./helpers/auth-http";
import { whileWritesFail } from "./helpers/db";
import { call } from "./helpers/http";
import { createUser, loginAs, signIn } from "./helpers/users";

vi.mock("@/server/jobs/queue", () => ({ enqueueEmail: vi.fn() }));
const { enqueueEmail } = await import("@/server/jobs/queue");

beforeEach(() => {
  vi.mocked(enqueueEmail).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("auth", () => {
  it("signs in with email and password and reads the session from the cookie", async () => {
    const u = await createUser({ name: "Asha", role: "team_lead" });
    const { cookie } = await signIn(u.email, u.password);

    const me = await getSessionUser(new Headers({ cookie }));
    expect(me).toMatchObject({ id: u.id, name: "Asha", role: "team_lead", active: true });
  });

  it("issues a bearer token that works without cookies", async () => {
    const u = await createUser();
    const { token } = await signIn(u.email, u.password);
    expect(token).toBeTruthy();

    const me = await getSessionUser(new Headers({ authorization: `Bearer ${token}` }));
    expect(me?.id).toBe(u.id);
  });

  it("rejects a wrong password", async () => {
    const u = await createUser();
    await expect(signIn(u.email, "wrong-password-123")).rejects.toThrow(/sign-in failed/);
  });

  it("refuses to start a session for a deactivated user", async () => {
    const u = await createUser();
    await db.update(user).set({ active: false }).where(eq(user.id, u.id));
    await expect(signIn(u.email, u.password)).rejects.toThrow(/sign-in failed/);
  });

  it("has public sign-up turned off", async () => {
    await expect(
      getAuth().api.signUpEmail({
        body: { email: "new@test.local", password: "long-enough-password", name: "New" },
      }),
    ).rejects.toThrow();
  });

  it("emails a reset link, resets the password and revokes old sessions", async () => {
    const u = await createUser();
    const { cookie } = await signIn(u.email, u.password);

    await getAuth().api.requestPasswordReset({ body: { email: u.email, redirectTo: "/reset-password" } });
    const message = vi.mocked(enqueueEmail).mock.calls.at(-1)?.[0] as EmailMessage;
    expect(message.to).toBe(u.email);
    const token = message.text.match(/reset-password\/([^?\s]+)/)?.[1];
    expect(token).toBeTruthy();

    await getAuth().api.resetPassword({ body: { newPassword: "a-brand-new-password", token: token! } });

    expect(await getSessionUser(new Headers({ cookie }))).toBeNull();
    await expect(signIn(u.email, u.password)).rejects.toThrow();
    await expect(signIn(u.email, "a-brand-new-password")).resolves.toBeTruthy();
  });

  it("does not store the reset token in readable form", async () => {
    const u = await createUser();
    const token = await requestResetToken(u.email);

    const rows = await db.select().from(verification);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("accepts a reset token only once", async () => {
    const u = await createUser();
    const token = await requestResetToken(u.email);
    await getAuth().api.resetPassword({ body: { newPassword: "first-new-password", token } });

    await expect(
      getAuth().api.resetPassword({ body: { newPassword: "second-new-password", token } }),
    ).rejects.toThrow(/invalid token/i);
    await expect(signIn(u.email, "first-new-password")).resolves.toBeTruthy();
    await expect(signIn(u.email, "second-new-password")).rejects.toThrow(/sign-in failed/);
  });

  it("stops accepting a user who is deactivated after signing in", async () => {
    const u = await createUser();
    const { cookie, token } = await signIn(u.email, u.password);
    const viaCookie = new Headers({ cookie });
    const viaBearer = new Headers({ authorization: `Bearer ${token}` });
    expect(await getSessionUser(viaCookie)).not.toBeNull();
    expect(await getSessionUser(viaBearer)).not.toBeNull();

    await db.update(user).set({ active: false }).where(eq(user.id, u.id));

    expect(await getSessionUser(viaCookie)).toBeNull();
    expect(await getSessionUser(viaBearer)).toBeNull();
  });

  it("answers a reset request the same way for an unknown email and queues nothing", async () => {
    const u = await createUser();
    const request = (email: string) =>
      authPost("/request-password-reset", { email, redirectTo: "/reset-password" });

    const unknown = await request("nobody@test.local");
    expect(enqueueEmail).not.toHaveBeenCalled();
    const known = await request(u.email);
    expect(enqueueEmail).toHaveBeenCalledTimes(1);

    expect(unknown.status).toBe(200);
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
  });

  it("does not let sign-in set role, team or active", async () => {
    const u = await createUser();
    const [team] = await db.insert(teams).values({ name: "Other" }).returning();

    const res = await authPost("/sign-in/email", {
      email: u.email,
      password: u.password,
      role: "admin",
      teamId: team.id,
      active: false,
    });

    expect(res.status).toBe(200);
    expect(await readUser(u.id)).toMatchObject({ role: "member", teamId: null, active: true });
  });

  it("does not let update calls set role, team or active", async () => {
    const [own, other] = await db.insert(teams).values([{ name: "Own" }, { name: "Other" }]).returning();
    const { user: u, headers } = await loginAs("member", { teamId: own.id });
    const unchanged = { role: "member", teamId: own.id, active: true };
    // Server-side calls skip `disabledPaths`, so this still exercises `input: false`.
    const update = (body: Record<string, unknown>) =>
      getAuth().api.updateUser({ body, headers: new Headers(headers) });

    // A permitted update works, so the refusals below are not caused by a broken call.
    await update({ name: "Renamed" });

    for (const attempt of [{ role: "admin" }, { teamId: other.id }, { active: true }]) {
      await expect(update(attempt)).rejects.toThrow(/not allowed/);
    }
    // Empty values are not rejected by Better Auth, so check they are ignored.
    await update({ name: "Again", role: "", teamId: null, active: false });
    expect(await readUser(u.id)).toMatchObject({ ...unchanged, name: "Again" });

    // Over HTTP the endpoints do not exist at all.
    for (const path of ["/update-user", "/update-session"]) {
      const res = await POST(
        new Request(`http://localhost:3000/api/auth${path}`, {
          method: "POST",
          headers: { origin: "http://localhost:3000", "content-type": "application/json", ...headers },
          body: JSON.stringify({ name: "Over HTTP" }),
        }),
      );
      expect(res.status).toBe(404);
    }
    expect((await readUser(u.id)).name).toBe("Again");
  });
});

describe("session renewal", () => {
  const day = 24 * 60 * 60 * 1000;

  /** A session past `updateAge` (1 day into its 7), so reading it may renew it. */
  async function agedSession() {
    const u = await createUser();
    const credentials = await signIn(u.email, u.password);
    const expiresAt = new Date(Date.now() + 2 * day);
    await db.update(session).set({ expiresAt }).where(eq(session.userId, u.id));
    const readExpiry = async () => {
      const [row] = await db.select().from(session).where(eq(session.userId, u.id));
      return row.expiresAt.getTime();
    };
    return { ...credentials, expiresAt: expiresAt.getTime(), readExpiry };
  }

  it("leaves the session alone on a cookie read, which cannot send the new cookie", async () => {
    const { cookie, expiresAt, readExpiry } = await agedSession();
    expect(await getSessionUser(new Headers({ cookie }))).not.toBeNull();
    expect(await readExpiry()).toBe(expiresAt);
  });

  it("extends the session on a bearer read", async () => {
    const { token, readExpiry } = await agedSession();
    expect(await getSessionUser(new Headers({ authorization: `Bearer ${token}` }))).not.toBeNull();
    expect(await readExpiry()).toBeGreaterThan(Date.now() + 6 * day);
  });

  it("treats a session that is deleted while it is being extended as signed out", async () => {
    const { token } = await agedSession();
    const { internalAdapter } = await getAuth().$context;
    const update = internalAdapter.updateSession;
    const spy = vi.spyOn(internalAdapter, "updateSession").mockImplementationOnce(async (...args) => {
      await db.delete(session);
      return update(...args);
    });
    expect(await getSessionUser(new Headers({ authorization: `Bearer ${token}` }))).toBeNull();
    expect(spy).toHaveBeenCalledOnce();
  });

  it("still throws when extending the session fails for another reason", async () => {
    const { token } = await agedSession();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const read = whileWritesFail("sessions", "update", () =>
      getSessionUser(new Headers({ authorization: `Bearer ${token}` })),
    );
    await expect(read).rejects.toMatchObject({ status: "INTERNAL_SERVER_ERROR" });
  });

  it("renews both the row and the cookie on GET /api/auth/get-session", async () => {
    const { cookie, readExpiry } = await agedSession();
    const res = await call(GET, { path: "/api/auth/get-session", headers: { cookie } });

    expect(res.status).toBe(200);
    expect(await readExpiry()).toBeGreaterThan(Date.now() + 6 * day);
    const renewed = res.headers.getSetCookie().find((c) => c.includes("session_token="));
    expect(renewed).toContain("Max-Age=604800");
  });
});

describe("bearer tokens", () => {
  it("accepts the signed token from set-auth-token and refuses the raw one", async () => {
    const u = await createUser();
    const res = await authPost("/sign-in/email", { email: u.email, password: u.password });
    const signed = res.headers.get("set-auth-token")!;
    const raw = (res.body as { token: string }).token;
    expect(signed).not.toBe(raw);

    const read = (token: string) => getSessionUser(new Headers({ authorization: `Bearer ${token}` }));
    expect((await read(signed))?.id).toBe(u.id);
    expect(await read(raw)).toBeNull();
  });

  it("signs out with only the bearer token", async () => {
    const u = await createUser();
    const { token } = await signIn(u.email, u.password);
    const headers = { authorization: `Bearer ${token}` };

    const res = await call(POST, { method: "POST", path: "/api/auth/sign-out", headers, body: {} });

    expect(res.status).toBe(200);
    expect(await getSessionUser(new Headers(headers))).toBeNull();
  });
});

describe("origin check", () => {
  it("refuses a cookie POST from a foreign origin", async () => {
    const { headers } = await loginAs("member");

    const res = await authPost("/sign-out", {}, { ...headers, origin: "https://evil.example" });

    expect(res.status).toBe(403);
    expect(await getSessionUser(new Headers(headers))).not.toBeNull();
    expect((await authPost("/sign-out", {}, headers)).status).toBe(200);
    expect(await getSessionUser(new Headers(headers))).toBeNull();
  });
});

describe("password reset", () => {
  it("refuses an expired reset link", async () => {
    const u = await createUser();
    const token = await requestResetToken(u.email);
    const openLink = () =>
      call(GET, { path: `/api/auth/reset-password/${token}?callbackURL=%2Freset-password` });
    expect((await openLink()).headers.get("location")).toContain(`token=${token}`);

    await db.update(verification).set({ expiresAt: new Date(Date.now() - 1000) });

    expect((await openLink()).headers.get("location")).toContain("error=INVALID_TOKEN");
    const res = await authPost("/reset-password", { newPassword: "a-brand-new-password", token });
    expect(res.status).toBe(400);
    await expect(signIn(u.email, u.password)).resolves.toBeTruthy();
  });

  it("keeps a reset link working for an hour", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const u = await createUser();
    const token = await requestResetToken(u.email);
    const opened = async () =>
      (await call(GET, { path: `/api/auth/reset-password/${token}?callbackURL=%2Freset-password` })).headers.get(
        "location",
      );

    vi.advanceTimersByTime(59 * 60 * 1000);
    expect(await opened()).toContain(`token=${token}`);
    vi.advanceTimersByTime(2 * 60 * 1000);
    expect(await opened()).toContain("error=INVALID_TOKEN");
    const res = await authPost("/reset-password", { newPassword: "a-brand-new-password", token });
    expect(res.status).toBe(400);
  });

  it("refuses passwords that are too short or too long, and keeps the token usable", async () => {
    const u = await createUser();
    const token = await requestResetToken(u.email);
    const reset = (newPassword: string) => authPost("/reset-password", { newPassword, token });

    expect(await reset("x".repeat(9))).toMatchObject({ status: 400, body: { code: "PASSWORD_TOO_SHORT" } });
    expect(await reset("x".repeat(129))).toMatchObject({ status: 400, body: { code: "PASSWORD_TOO_LONG" } });
    expect((await reset("x".repeat(10))).status).toBe(200);
  });

  it("accepts a mixed-case email for signing in and resetting", async () => {
    const u = await createUser({ email: "mixed.case@test.local" });
    const email = "Mixed.Case@TEST.local";

    expect((await authPost("/sign-in/email", { email, password: u.password })).status).toBe(200);
    await authPost("/request-password-reset", { email, redirectTo: "/reset-password" });
    const token = lastResetToken();
    expect((await authPost("/reset-password", { newPassword: "a-brand-new-password", token })).status).toBe(200);
    expect((await authPost("/sign-in/email", { email, password: "a-brand-new-password" })).status).toBe(200);
  });

  it("changes nothing when the new password cannot be saved, so that the same link works on a retry", async () => {
    const u = await createUser();
    const { cookie } = await signIn(u.email, u.password);
    const token = await requestResetToken(u.email);
    const newPassword = "a-brand-new-password";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const failed = await whileWritesFail("accounts", "update", () => authPost("/reset-password", { newPassword, token }));
    log.mockRestore();

    expect(failed.status).toBe(500);
    expect((await getSessionUser(new Headers({ cookie })))?.id).toBe(u.id);
    await expect(signIn(u.email, u.password)).resolves.toBeTruthy();

    expect((await authPost("/reset-password", { newPassword, token })).status).toBe(200);
    expect(await getSessionUser(new Headers({ cookie }))).toBeNull();
    await expect(signIn(u.email, newPassword)).resolves.toBeTruthy();
  });

  it("stops the user's other reset links, and nobody else's", async () => {
    const [u, other] = [await createUser(), await createUser()];
    const [first, second] = [await requestResetToken(u.email), await requestResetToken(u.email)];
    const others = await requestResetToken(other.email);
    const reset = (token: string) => authPost("/reset-password", { newPassword: `password-of-${token}`, token });

    expect((await reset(first)).status).toBe(200);

    expect(await reset(second)).toMatchObject({ status: 400, body: { code: "INVALID_TOKEN" } });
    await expect(signIn(u.email, `password-of-${first}`)).resolves.toBeTruthy();
    expect((await reset(others)).status).toBe(200);
  });

  it("answers without waiting for the email to be queued", async () => {
    const u = await createUser();
    vi.mocked(enqueueEmail).mockImplementationOnce(() => new Promise<void>(() => {}));

    const res = await authPost("/request-password-reset", { email: u.email, redirectTo: "/reset-password" });

    expect(res.status).toBe(200);
    expect(enqueueEmail).toHaveBeenCalledTimes(1);
  }, 5_000);

  it("logs a queueing failure without the address or the link", async () => {
    const u = await createUser();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(enqueueEmail).mockImplementationOnce(async (message) => {
      // Database errors can carry the values of the failed statement.
      throw Object.assign(new Error("connection refused"), { code: "ECONNREFUSED", detail: message });
    });

    const res = await authPost("/request-password-reset", { email: u.email, redirectTo: "/reset-password" });
    expect(res.status).toBe(200);

    await vi.waitFor(() =>
      expect(log).toHaveBeenCalledWith("password reset email could not be queued", {
        message: "connection refused",
        code: "ECONNREFUSED",
        stack: expect.any(String),
      }),
    );
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain(u.email);
    expect(logged).not.toContain("reset-password/");
    log.mockRestore();
  });
});
```

- [ ] **Step 12: Write the test `tests/integration/auth-limits.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSessionUser } from "@/server/auth/session";
import { authPost, requestResetToken } from "./helpers/auth-http";
import { createUser } from "./helpers/users";

vi.mock("@/server/jobs/queue", () => ({ enqueueEmail: vi.fn() }));
const { enqueueEmail } = await import("@/server/jobs/queue");

beforeEach(() => {
  vi.mocked(enqueueEmail).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

// The same addresses are used in several tests: limiter state must be reset between them.
const EMAIL = "staff@test.local";
const UNKNOWN = "nobody@test.local";
const WRONG = "wrong-password-123";
const OWNER_IP = "198.51.100.9";

const signInAs = (email: string, password: string, ip = "203.0.113.1") =>
  authPost("/sign-in/email", { email, password }, { "x-forwarded-for": ip });

const resetFrom = (ip: string, token: string, newPassword: string) =>
  authPost("/reset-password", { token, newPassword }, { "x-forwarded-for": ip });

async function statuses(count: number, request: (i: number) => Promise<{ status: number }>) {
  const seen: number[] = [];
  for (let i = 0; i < count; i++) seen.push((await request(i)).status);
  return seen;
}

describe("failed sign-ins per email", () => {
  it("allows 10 from one address, then refuses even the right password there", async () => {
    const u = await createUser({ email: EMAIL });
    const other = await createUser();

    expect(await statuses(10, () => signInAs(EMAIL, WRONG))).toEqual(Array(10).fill(401));

    const blocked = await signInAs(EMAIL, u.password);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("set-auth-token")).toBeNull();
    expect((await signInAs(other.email, other.password)).status).toBe(200);
  });

  it("does not stop the owner at another address, however often the blocked one tries", async () => {
    const u = await createUser({ email: EMAIL });
    await statuses(60, () => signInAs(EMAIL, WRONG));
    expect((await signInAs(EMAIL, u.password, OWNER_IP)).status).toBe(200);
  });

  it("allows 50 from all addresses together", async () => {
    const u = await createUser({ email: EMAIL });
    expect(await statuses(50, (i) => signInAs(EMAIL, WRONG, `203.0.113.${i}`))).toEqual(Array(50).fill(401));
    expect((await signInAs(EMAIL, u.password, OWNER_IP)).status).toBe(429);
  });

  it("keeps the count of other addresses after a successful sign-in", async () => {
    const u = await createUser({ email: EMAIL });
    await statuses(10, () => signInAs(EMAIL, WRONG));
    await statuses(39, (i) => signInAs(EMAIL, WRONG, `203.0.113.${100 + i}`));

    expect((await signInAs(EMAIL, u.password, OWNER_IP)).status).toBe(200);

    expect((await signInAs(EMAIL, u.password)).status).toBe(429);
    expect((await signInAs(EMAIL, WRONG, OWNER_IP)).status).toBe(401);
    expect((await signInAs(EMAIL, WRONG, "198.51.100.10")).status).toBe(429);
  });

  it("opens again after 15 minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const u = await createUser({ email: EMAIL });
    await statuses(10, () => signInAs(EMAIL, WRONG));

    vi.advanceTimersByTime(15 * 60 * 1000 - 1000);
    expect((await signInAs(EMAIL, u.password)).status).toBe(429);
    vi.advanceTimersByTime(1000);
    expect((await signInAs(EMAIL, u.password)).status).toBe(200);
  });

  it("is cleared by a successful sign-in", async () => {
    const u = await createUser({ email: EMAIL });
    await statuses(9, () => signInAs(EMAIL, WRONG));
    const ok = await signInAs(EMAIL, u.password);
    expect(ok.status).toBe(200);
    expect(await getSessionUser(new Headers({ authorization: `Bearer ${ok.headers.get("set-auth-token")}` }))).not.toBeNull();

    expect(await statuses(11, () => signInAs(EMAIL, WRONG))).toEqual([...Array(10).fill(401), 429]);
  });

  it("is cleared by a password reset", async () => {
    await createUser({ email: EMAIL });
    await statuses(10, () => signInAs(EMAIL, WRONG));
    expect((await signInAs(EMAIL, WRONG)).status).toBe(429);

    const token = await requestResetToken(EMAIL);
    const newPassword = "brand-new-password-456";
    expect((await resetFrom("203.0.113.1", token, newPassword)).status).toBe(200);

    expect((await signInAs(EMAIL, newPassword)).status).toBe(200);
  });

  it("of all addresses together is cleared by a password reset, but not the block of another address", async () => {
    await createUser({ email: EMAIL });
    await statuses(10, () => signInAs(EMAIL, WRONG));
    await statuses(40, (i) => signInAs(EMAIL, WRONG, `203.0.113.${100 + i}`));
    expect((await signInAs(EMAIL, WRONG, OWNER_IP)).status).toBe(429);

    const token = await requestResetToken(EMAIL);
    const newPassword = "brand-new-password-456";
    expect((await resetFrom(OWNER_IP, token, newPassword)).status).toBe(200);

    expect((await signInAs(EMAIL, newPassword, OWNER_IP)).status).toBe(200);
    expect((await signInAs(EMAIL, newPassword)).status).toBe(429);
  });

  it("does not count successful sign-ins", async () => {
    const u = await createUser({ email: EMAIL });
    expect(await statuses(55, () => signInAs(EMAIL, u.password))).toEqual(Array(55).fill(200));
  });

  it("counts differently written forms of an address together", async () => {
    await createUser({ email: EMAIL });
    await statuses(5, () => signInAs("STAFF@Test.Local", WRONG));
    await statuses(5, () => signInAs(`  ${EMAIL} `, WRONG));
    expect((await signInAs(EMAIL, WRONG)).status).toBe(429);
  });

  it("holds when guesses arrive in parallel", async () => {
    await createUser({ email: EMAIL });
    const results = await Promise.all(Array.from({ length: 25 }, () => signInAs(EMAIL, WRONG)));
    const seen = results.map((r) => r.status);
    expect(seen.filter((s) => s === 401)).toHaveLength(10);
    expect(seen.filter((s) => s === 429)).toHaveLength(15);
  });

  it("answers the same way for an address with no account", async () => {
    await createUser({ email: EMAIL });
    await statuses(10, () => signInAs(EMAIL, WRONG));
    await statuses(10, () => signInAs(UNKNOWN, WRONG));

    const known = await signInAs(EMAIL, WRONG);
    const unknown = await signInAs(UNKNOWN, WRONG);
    expect(unknown.status).toBe(429);
    expect(known.status).toBe(429);
    expect(unknown.body).toEqual(known.body);
    expect([...unknown.headers.keys()]).toEqual([...known.headers.keys()]);
  });

  it("answers the same way for an address with no account when all addresses are blocked", async () => {
    await createUser({ email: EMAIL });
    for (const email of [EMAIL, UNKNOWN]) await statuses(50, (i) => signInAs(email, WRONG, `203.0.113.${i}`));

    const known = await signInAs(EMAIL, WRONG, OWNER_IP);
    const unknown = await signInAs(UNKNOWN, WRONG, OWNER_IP);
    expect([known.status, unknown.status]).toEqual([429, 429]);
    expect(unknown.body).toEqual(known.body);
  });
});

describe("reset requests per email", () => {
  const request = (email: string, ip = "203.0.113.1") =>
    authPost("/request-password-reset", { email, redirectTo: "/reset-password" }, { "x-forwarded-for": ip });

  it("allows 3 in 15 minutes from one address", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await createUser({ email: EMAIL });

    expect(await statuses(3, () => request(EMAIL))).toEqual([200, 200, 200]);
    expect((await request("Staff@TEST.local")).status).toBe(429);
    expect(enqueueEmail).toHaveBeenCalledTimes(3);

    vi.advanceTimersByTime(15 * 60 * 1000 - 1000);
    expect((await request(EMAIL)).status).toBe(429);
    vi.advanceTimersByTime(1000);
    expect((await request(EMAIL)).status).toBe(200);
  });

  it("does not stop the owner at another address, however often the blocked one asks", async () => {
    await createUser({ email: EMAIL });
    await statuses(20, () => request(EMAIL));
    expect((await request(EMAIL, OWNER_IP)).status).toBe(200);
    expect(enqueueEmail).toHaveBeenCalledTimes(4);
  });

  it("allows 10 from all addresses together", async () => {
    await createUser({ email: EMAIL });
    expect(await statuses(10, (i) => request(EMAIL, `203.0.113.${i}`))).toEqual(Array(10).fill(200));
    expect((await request(EMAIL, OWNER_IP)).status).toBe(429);
    expect(enqueueEmail).toHaveBeenCalledTimes(10);
  });

  it("answers the same way for an address with no account", async () => {
    await createUser({ email: EMAIL });
    await statuses(3, () => request(EMAIL));
    await statuses(3, () => request(UNKNOWN));

    const known = await request(EMAIL);
    const unknown = await request(UNKNOWN);
    expect(unknown.status).toBe(429);
    expect(known.status).toBe(429);
    expect(unknown.body).toEqual(known.body);
  });
});
```

- [ ] **Step 13: Write the test `tests/integration/auth-ip-limits.test.ts`**

```ts
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Better Auth's own limiter is off under NODE_ENV=test, so these build a second instance as
 * production would. Its counters are keyed by address and path, so each test uses its own address.
 */
let route: typeof import("@/app/api/auth/[...all]/route");

beforeAll(async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.resetModules();
  route = await import("@/app/api/auth/[...all]/route");
  const { getAuth } = await import("@/server/auth/auth");
  await getAuth().$context;
});

afterAll(() => {
  vi.unstubAllEnvs();
});

/** How many requests from `ip` get through before the first 429. */
async function allowed(ip: string, method: "GET" | "POST", path: string) {
  for (let count = 0; count <= 1100; count++) {
    const res = await route[method](
      new Request(`http://localhost:3000/api/auth${path}`, {
        method,
        headers: { "x-forwarded-for": ip, "content-type": "application/json" },
        body: method === "POST" ? "{}" : undefined,
      }),
    );
    if (res.status === 429) return count;
  }
  throw new Error(`never limited: ${path}`);
}

describe("per-address limits", () => {
  it.each([
    ["192.0.2.1", "POST", "/sign-in/email", 30],
    ["192.0.2.2", "POST", "/request-password-reset", 10],
    ["192.0.2.3", "GET", "/get-session", 1000],
    ["192.0.2.4", "POST", "/sign-out", 100],
  ] as const)("from %s, %s %s allows %i requests", async (ip, method, path, max) => {
    expect(await allowed(ip, method, path)).toBe(max);
  });

  it("uses the intended windows", async () => {
    const { getAuth } = await import("@/server/auth/auth");
    expect(getAuth().options.rateLimit).toMatchObject({
      enabled: true,
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 30 },
        "/request-password-reset": { window: 300, max: 10 },
        "/get-session": { window: 60, max: 1000 },
      },
    });
  });
});
```

- [ ] **Step 14: Write the test `tests/integration/auth-endpoints.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import { getAuth } from "@/server/auth/auth";
import { loginAs } from "./helpers/users";

const DISABLED = [
  "/account-info",
  "/callback/google",
  "/change-email",
  "/change-password",
  "/delete-user",
  "/delete-user/callback",
  "/error",
  "/get-access-token",
  "/link-social",
  "/list-accounts",
  "/list-sessions",
  "/ok",
  "/refresh-token",
  "/revoke-other-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/send-verification-email",
  "/sign-in/social",
  "/sign-up/email",
  "/unlink-account",
  "/update-session",
  "/update-user",
  "/verify-email",
  "/verify-password",
];

// Sign-in, sign-out, get-session and the two halves of a password reset.
const ENABLED = [
  "/get-session",
  "/request-password-reset",
  "/reset-password",
  "/reset-password/:token",
  "/sign-in/email",
  "/sign-out",
];

async function send(method: "GET" | "POST", path: string, headers: Record<string, string>) {
  const handle = method === "GET" ? GET : POST;
  return handle(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method,
      headers: { origin: "http://localhost:3000", "content-type": "application/json", ...headers },
      body: method === "POST" ? "{}" : undefined,
    }),
  );
}

describe("unused auth endpoints", () => {
  it.each(DISABLED)("%s does not exist", async (path) => {
    const { headers } = await loginAs("member");
    for (const method of ["GET", "POST"] as const) {
      expect((await send(method, path, headers)).status, method).toBe(404);
      expect((await send(method, `${path}/`, headers)).status, `${method} with a slash`).toBe(404);
    }
  });

  it("accounts for every endpoint Better Auth registers, so that a new one is noticed", () => {
    const registered = Object.values(getAuth().api)
      .map((endpoint) => endpoint as { path?: string; options?: { metadata?: { SERVER_ONLY?: boolean } } })
      .filter((endpoint) => endpoint.path && !endpoint.options?.metadata?.SERVER_ONLY)
      .map((endpoint) => endpoint.path!.replace("/callback/:id", "/callback/google"));

    expect(registered.sort()).toEqual([...DISABLED, ...ENABLED].sort());
  });
});
```

- [ ] **Step 15: Write the test `tests/integration/credentials.test.ts`**

```ts
import { describe, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { account, user } from "@/db/schema";
import { createUserWithPassword } from "@/server/users/credentials";

vi.mock("better-auth/crypto", () => ({ hashPassword: vi.fn(async (p: string) => `hashed:${p.length}`) }));
const { hashPassword } = await import("better-auth/crypto");

const create = (password: string) =>
  createUserWithPassword(db, {
    email: "new@test.local",
    name: "New",
    role: "member",
    teamId: null,
    password,
  });

describe("createUserWithPassword", () => {
  it.each([9, 129])("refuses a password of %i characters and creates nothing", async (length) => {
    await expect(create("x".repeat(length))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(await db.select().from(user)).toHaveLength(0);
    expect(await db.select().from(account)).toHaveLength(0);
  });

  it.each([10, 128])("accepts a password of %i characters", async (length) => {
    await expect(create("x".repeat(length))).resolves.toMatchObject({ email: "new@test.local" });
  });

  it("leaves no user behind when hashing fails", async () => {
    vi.mocked(hashPassword).mockRejectedValueOnce(new Error("out of memory"));
    await expect(create("x".repeat(10))).rejects.toThrow("out of memory");
    expect(await db.select().from(user)).toHaveLength(0);
  });
});
```

- [ ] **Step 16: Extend the test `tests/unit/http/rate-limit.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { ApiError } from "@/server/http/errors";
import { clientIp, createRateLimiter } from "@/server/http/rate-limit";

describe("createRateLimiter", () => {
  it("allows up to max hits in a window, then throws RATE_LIMITED", () => {
    const limiter = createRateLimiter({ max: 2, windowMs: 1000 });
    limiter.check("ip", 0);
    limiter.check("ip", 10);
    expect(() => limiter.check("ip", 20)).toThrow(ApiError);
    try {
      limiter.check("ip", 20);
    } catch (e) {
      expect((e as ApiError).code).toBe("RATE_LIMITED");
      expect((e as ApiError).details.retryAfterSeconds).toBe(1);
    }
  });

  it("starts a new window after windowMs", () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 1000 });
    limiter.check("ip", 0);
    expect(() => limiter.check("ip", 1000)).not.toThrow();
  });

  it("tracks keys separately", () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 1000 });
    limiter.check("a", 0);
    expect(() => limiter.check("b", 0)).not.toThrow();
  });

  it("drops expired keys, so unbounded input cannot grow it forever", () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 1000 });
    for (let i = 0; i < 100; i++) limiter.check(`old-${i}`, 0);
    limiter.check("live", 500);
    expect(limiter.size()).toBe(101);

    limiter.check("new", 1000);

    expect(limiter.size()).toBe(2);
    expect(() => limiter.check("live", 1000)).toThrow(ApiError);
  });

  it("forgets one key on clear", () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 1000 });
    limiter.check("a", 0);
    limiter.check("b", 0);
    limiter.clear("a");
    expect(() => limiter.check("a", 0)).not.toThrow();
    expect(() => limiter.check("b", 0)).toThrow(ApiError);
  });

  it("takes back one hit on undo", () => {
    const limiter = createRateLimiter({ max: 2, windowMs: 1000 });
    limiter.undo("a");
    limiter.check("a", 0);
    limiter.check("a", 0);
    limiter.undo("a");
    expect(() => limiter.check("a", 0)).not.toThrow();
    expect(() => limiter.check("a", 0)).toThrow(ApiError);
  });
});

describe("clientIp", () => {
  it("uses the first x-forwarded-for address", () => {
    const req = new Request("http://x", { headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2" } });
    expect(clientIp(req)).toBe("1.1.1.1");
  });

  it("falls back to x-real-ip, then 'unknown'", () => {
    expect(clientIp(new Request("http://x", { headers: { "x-real-ip": "3.3.3.3" } }))).toBe("3.3.3.3");
    expect(clientIp(new Request("http://x"))).toBe("unknown");
  });

  const ipOf = (address: string) => clientIp(new Request("http://x", { headers: { "x-forwarded-for": address } }));

  it("counts an IPv6 network (/64) as one address, however it is written", () => {
    const network = ipOf("2001:db8:1:2::1");
    for (const same of ["2001:0DB8:0001:0002:ffff:ffff:ffff:ffff", "2001:db8:1:2:3::", "2001:db8:1:2::192.0.2.1"]) {
      expect(ipOf(same), same).toBe(network);
    }
    for (const other of ["2001:db8:1:3::1", "2001:db8::1", "::1"]) expect(ipOf(other), other).not.toBe(network);
    expect(ipOf("fe80::1%eth0")).toBe(ipOf("fe80::2"));
  });

  it("treats an IPv4 address written as IPv6 as that IPv4 address", () => {
    for (const mapped of ["::ffff:192.0.2.1", "::FFFF:c000:201", "0:0:0:0:0:ffff:192.0.2.1"]) {
      expect(ipOf(mapped), mapped).toBe("192.0.2.1");
    }
    expect(ipOf("::ffff:192.0.2.2")).toBe("192.0.2.2");
  });

  it("leaves text that is not an address as it is", () => {
    expect(ipOf("not-an-address:1")).toBe("not-an-address:1");
  });
});
```

- [ ] **Step 16b: Write the test `tests/integration/auth-logging.test.ts`**

Makes real queries fail and checks that nothing written to the console, stdout or stderr holds a hash, a token, an address or a password.

```ts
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
```

- [ ] **Step 16c: Write the test `tests/integration/auth-body-limit.test.ts`**

```ts
import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/auth/[...all]/route";
import { getAuth } from "@/server/auth/auth";
import { MAX_BODY_BYTES } from "@/server/http/body";
import { authPost } from "./helpers/auth-http";
import { createUser } from "./helpers/users";

const URL = "http://localhost:3000/api/auth/sign-in/email?from=test";
const headers = { origin: "http://localhost:3000", "content-type": "application/json", "x-test": "kept" };

/** What Better Auth is given for this request. */
async function received(req: Request): Promise<Request> {
  const handle = vi.spyOn(getAuth(), "handler").mockResolvedValue(new Response(null));
  try {
    await POST(req);
    return handle.mock.calls[0][0];
  } finally {
    handle.mockRestore();
  }
}

describe("body size under /api/auth", () => {
  it.each(["/sign-in/email", "/request-password-reset", "/reset-password", "/sign-out", "/no-such-path"])(
    "refuses more than 64 KB on %s with 413 before Better Auth sees it",
    async (path) => {
      const handle = vi.spyOn(getAuth(), "handler");
      const res = await authPost(path, { email: "a".repeat(MAX_BODY_BYTES) });
      expect(res.status).toBe(413);
      expect(res.body).toEqual({
        error: { code: "PAYLOAD_TOO_LARGE", message: "The request body is over 64 KB", details: {} },
      });
      expect(handle).not.toHaveBeenCalled();
      handle.mockRestore();
    },
  );

  it("still signs in with a body just under the limit", async () => {
    const u = await createUser({ email: "a@x.com" });
    const padding = "x".repeat(MAX_BODY_BYTES - 200);
    const res = await authPost("/sign-in/email", { email: u.email, password: u.password, padding });
    expect(res.status).toBe(200);
  });

  it("passes on the method, URL, headers and body unchanged", async () => {
    const body = JSON.stringify({ email: "सीता@x.com" });
    const req = await received(new Request(URL, { method: "POST", headers, body }));
    expect(req.method).toBe("POST");
    expect(req.url).toBe(URL);
    expect(Object.fromEntries(req.headers)).toEqual(headers);
    expect(await req.text()).toBe(body);
  });

  it("does not turn a missing body into an empty one, or the other way round", async () => {
    expect((await received(new Request(URL, { method: "POST", headers }))).body).toBeNull();
    const empty = await received(new Request(URL, { method: "POST", headers, body: "" }));
    expect(empty.body).not.toBeNull();
    expect(await empty.text()).toBe("");
  });
});
```

- [ ] **Step 16d: Write the test `tests/integration/session-cookie.test.ts`**

```ts
import { afterEach, expect, it, vi } from "vitest";
import { createUser } from "./helpers/users";

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The attributes of the cookies that a sign-in sets when the app runs at `appUrl`. */
async function sessionCookie(appUrl: string) {
  vi.stubEnv("APP_URL", appUrl);
  vi.resetModules(); // the settings and the Better Auth instance are kept after the first use
  const { getAuth } = await import("@/server/auth/auth");
  const { email, password } = await createUser();
  const res = await getAuth().api.signInEmail({ body: { email, password }, asResponse: true });
  const cookie = res.headers.getSetCookie().find((c) => c.includes("session_token="));
  return cookie!.split("; ").slice(1);
}

it("keeps the session cookie from scripts and from other sites' requests", async () => {
  const attributes = await sessionCookie("http://localhost:3000");
  expect(attributes).toEqual(expect.arrayContaining(["HttpOnly", "SameSite=Lax"]));
  expect(attributes).not.toContain("Secure"); // a browser would not keep it on http
});

it("sends the session cookie only over https when the app uses https", async () => {
  const attributes = await sessionCookie("https://board.example.com");
  expect(attributes).toEqual(expect.arrayContaining(["HttpOnly", "SameSite=Lax", "Secure"]));
});
```

- [ ] **Step 17: Run them**

Run: `pnpm test`
Expected: all tests pass.

- [ ] **Step 18: Commit**

One commit per logical change, staging the files by name.

---

### Task 9: Route handler wrapper and health endpoint

**Files:**
- Create: `src/server/http/handler.ts`, `src/app/api/v1/health/route.ts`
- Test: `tests/unit/http/handler.test.ts`, `tests/integration/health.test.ts`

**Behavior to keep:**
- The cross-origin check is skipped for bearer requests only (`isBearerRequest`, Task 8). Browsers send Basic credentials on their own.
- `session: false` skips the session lookup, so health answers 503 rather than 500 when the database is down. Other routes, public ones included, still get `user`.
- Health responses carry `Cache-Control: no-store`. Route handlers are not cached by default in Next.js 16; `pnpm build` must list `/api/v1/health` as `ƒ` (dynamic).

- [ ] **Step 1: Write the failing test `tests/unit/http/handler.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/auth/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ env: () => ({ APP_URL: "http://localhost:3000" }) }));

const { getSessionUser } = await import("@/server/auth/session");
const { handler, json } = await import("@/server/http/handler");
const { ApiError } = await import("@/server/http/errors");
const { MAX_BODY_BYTES } = await import("@/server/http/body");
const { z } = await import("@/server/http/zod");

const member = { id: "u1", name: "M", email: "m@x", role: "member", teamId: null, active: true } as const;
const ctx = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost:3000/api/v1/x", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

/** A request that streams 1 MB, and how much of it has been taken so far. */
function streamedPost(headers: Record<string, string>) {
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = new Uint8Array(16 * 1024).fill(0x20);
      sent += chunk.length;
      controller.enqueue(chunk);
      if (sent >= 1024 * 1024) controller.close();
    },
  });
  const init = { method: "POST", headers, body, duplex: "half" } as RequestInit;
  return { req: new Request("http://localhost:3000/api/v1/x", init), sentBytes: () => sent };
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
});

describe("handler", () => {
  it("returns 401 when the route needs a session and there is none", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const route = handler({}, async () => json({ ok: true }));
    const res = await route(new Request("http://localhost:3000/api/v1/x"), ctx());
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("UNAUTHENTICATED");
  });

  it("runs public routes without a session", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const route = handler({ auth: false }, async ({ user }) => json({ user }));
    const res = await route(new Request("http://localhost:3000/api/v1/x"), ctx());
    expect(await res.json()).toEqual({ user: null });
  });

  it("gives public routes the signed-in user", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({ auth: false }, async ({ user }) => json({ user }));
    const res = await route(new Request("http://localhost:3000/api/v1/x"), ctx());
    expect(await res.json()).toEqual({ user: member });
  });

  it("does not look up the session when the route opts out", async () => {
    vi.mocked(getSessionUser).mockRejectedValue(new Error("database is down"));
    const route = handler({ auth: false, session: false }, async ({ user }) => json({ user }));
    const res = await route(new Request("http://localhost:3000/api/v1/x"), ctx());
    expect(await res.json()).toEqual({ user: null });
    expect(getSessionUser).not.toHaveBeenCalled();
  });

  it("validates the body and returns 422 with field issues", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({ body: z.object({ name: z.string().min(1) }) }, async ({ body }) => json(body));
    const res = await route(post({ name: "" }), ctx());
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_FAILED");
    expect(body.error.details.issues[0].path).toBe("name");
  });

  it("returns 422 for a body that is not JSON", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({ body: z.object({}) }, async () => json({}));
    const req = new Request("http://localhost:3000/api/v1/x", { method: "POST", body: "not json" });
    expect((await route(req, ctx())).status).toBe(422);
  });

  it("accepts a body of exactly 64 KB", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({ body: z.object({ text: z.string() }) }, async ({ body }) => json(body.text.length));
    const text = "x".repeat(MAX_BODY_BYTES - JSON.stringify({ text: "" }).length);
    const res = await route(post({ text }), ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toBe(text.length);
  });

  it("refuses one byte more than 64 KB with 413, counting bytes and not characters", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const fn = vi.fn(async () => json({}));
    const route = handler({ body: z.object({ text: z.string() }) }, fn);
    const empty = JSON.stringify({ text: "" }).length;
    for (const text of ["x".repeat(MAX_BODY_BYTES - empty + 1), "म".repeat(MAX_BODY_BYTES / 3)]) {
      const res = await route(post({ text }), ctx());
      expect(res.status).toBe(413);
      expect(await res.json()).toEqual({
        error: { code: "PAYLOAD_TOO_LARGE", message: "The request body is over 64 KB", details: {} },
      });
    }
    expect(fn).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, string>]>([
    ["no Content-Length", {}],
    ["a Content-Length that is too small", { "content-length": "2" }],
  ])("stops reading a streamed body at the limit with %s", async (_, headers) => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const { req, sentBytes } = streamedPost(headers);
    const res = await handler({ body: z.object({}) }, async () => json({}))(req, ctx());
    expect(res.status).toBe(413);
    expect(sentBytes()).toBeLessThan(2 * MAX_BODY_BYTES);
  });

  it("parses params and query", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler(
      { params: z.object({ id: z.uuid() }), query: z.object({ q: z.string() }) },
      async ({ params, query }) => json({ id: params.id, q: query.q }),
    );
    const id = "6f1c2a52-6c55-4f3c-9a59-6b3f3b9e2b11";
    const res = await route(new Request("http://localhost:3000/api/v1/x?q=hello"), ctx({ id }));
    expect(await res.json()).toEqual({ id, q: "hello" });
  });

  it("turns ApiError into the error format", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({}, async () => {
      throw new ApiError("NOT_FOUND", "Nope");
    });
    const res = await route(new Request("http://localhost:3000/api/v1/x"), ctx());
    expect(res.status).toBe(404);
  });

  it.each(["POST", "PATCH", "PUT", "DELETE"])("blocks a cookie-authenticated %s from another origin", async (method) => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const run = vi.fn(async () => json({}));
    const send = (origin: string) =>
      handler({}, run)(new Request("http://localhost:3000/api/v1/x", { method, headers: { origin } }), ctx());

    expect((await send("https://evil.example")).status).toBe(403);
    expect(run).not.toHaveBeenCalled();

    expect((await send("http://localhost:3000")).status).toBe(200);
    expect(run).toHaveBeenCalledOnce();
  });

  it("allows same-origin and bearer-authenticated mutations", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({ body: z.object({}) }, async () => json({ ok: true }));
    expect((await route(post({}, { origin: "http://localhost:3000" }), ctx())).status).toBe(200);
    expect(
      (await route(post({}, { origin: "https://evil.example", authorization: "Bearer t" }), ctx())).status,
    ).toBe(200);
  });

  it("blocks another origin when the Authorization header is not a bearer token", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({ body: z.object({}) }, async () => json({}));
    // Browsers send Basic credentials on their own, together with the session cookie.
    const res = await route(
      post({}, { origin: "https://evil.example", authorization: "Basic dXNlcjpwYXNz" }),
      ctx(),
    );
    expect(res.status).toBe(403);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:unit tests/unit/http/handler.test.ts`
Expected: FAIL — cannot resolve `@/server/http/handler`.

- [ ] **Step 3: Implement `src/server/http/handler.ts`**

```ts
import { env } from "@/lib/env";
import { isBearerRequest } from "@/server/auth/bearer";
import { type SessionUser, getSessionUser } from "@/server/auth/session";
import { readBody } from "./body";
import { ApiError, errorResponse } from "./errors";
import type { z } from "./zod";

type Schemas = { body?: z.ZodType; query?: z.ZodType; params?: z.ZodType };
type Infer<T> = T extends z.ZodType ? z.infer<T> : undefined;

export type HandlerContext<S extends Schemas, A extends boolean> = {
  req: Request;
  user: A extends true ? SessionUser : SessionUser | null;
  body: Infer<S["body"]>;
  query: Infer<S["query"]>;
  params: Infer<S["params"]>;
};

type RouteContext = { params: Promise<Record<string, string | string[]>> };

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Wraps a Next.js route handler with: session lookup (cookie or bearer), CSRF origin check for
 * cookie-authenticated mutations, Zod parsing of params/query/body, and the shared error format.
 * Routes need a session unless `auth: false`. A public route that must answer while the database is
 * down can add `session: false` to skip the lookup; `user` is then always null.
 */
export function handler<S extends Schemas = Record<never, never>, A extends boolean = true>(
  options: S & { auth?: A; session?: false },
  fn: (ctx: HandlerContext<S, A>) => Promise<Response>,
) {
  return async (req: Request, context?: RouteContext): Promise<Response> => {
    try {
      assertSameOriginForCookieMutation(req);
      const user = options.session === false ? null : await getSessionUser(req.headers);
      if (options.auth !== false && !user) {
        throw new ApiError("UNAUTHENTICATED", "Log in to continue");
      }
      const params = options.params ? parse(options.params, (await context?.params) ?? {}) : undefined;
      const query = options.query
        ? parse(options.query, Object.fromEntries(new URL(req.url).searchParams))
        : undefined;
      const body = options.body ? parse(options.body, await readJson(req)) : undefined;
      return await fn({ req, user, body, query, params } as HandlerContext<S, A>);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

function assertSameOriginForCookieMutation(req: Request): void {
  if (SAFE_METHODS.has(req.method)) return;
  if (isBearerRequest(req.headers)) return; // browsers never send these on their own
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(env().APP_URL).origin) {
    throw new ApiError("FORBIDDEN", "Cross-site request blocked");
  }
}

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ApiError("VALIDATION_FAILED", "Some fields are invalid", {
      issues: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return result.data;
}

async function readJson(req: Request): Promise<unknown> {
  try {
    return JSON.parse(new TextDecoder().decode(await readBody(req)));
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError("VALIDATION_FAILED", "Request body must be JSON");
  }
}
```

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm test:unit tests/unit/http/handler.test.ts`
Expected: 18 passed.

- [ ] **Step 5: Write the failing test `tests/integration/health.test.ts`**

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/health/route";
import { pool } from "@/db/client";
import { call } from "./helpers/http";
import { loginAs } from "./helpers/users";

afterEach(() => {
  vi.restoreAllMocks();
});

/** Every query goes through the pool, the session lookup included. */
function breakDatabase() {
  vi.spyOn(pool, "query").mockImplementation(() => Promise.reject(new Error("database is down")));
}

describe("GET /api/v1/health", () => {
  it("reports ok when the database answers", async () => {
    const res = await call(GET, { path: "/api/v1/health" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("reports unavailable when the database fails", async () => {
    breakDatabase();
    const res = await call(GET, { path: "/api/v1/health" });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "unavailable" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("reports unavailable, not an error, when the request carries a session", async () => {
    const { headers } = await loginAs("member");
    breakDatabase();
    const res = await call(GET, { path: "/api/v1/health", headers });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "unavailable" });
  });
});
```

- [ ] **Step 6: Run it to verify it fails**

Run: `pnpm test:integration tests/integration/health.test.ts`
Expected: FAIL — cannot resolve `@/app/api/v1/health/route`.

- [ ] **Step 7: Implement `src/app/api/v1/health/route.ts`**

```ts
import { pool } from "@/db/client";
import { handler, json } from "@/server/http/handler";

// No session lookup: it queries the database, so a failure there would turn the 503 into a 500.
export const GET = handler({ auth: false, session: false }, async () => {
  try {
    await pool.query("select 1");
    return health("ok", 200);
  } catch {
    return health("unavailable", 503);
  }
});

function health(status: "ok" | "unavailable", code: number): Response {
  const res = json({ status }, code);
  res.headers.set("cache-control", "no-store");
  return res;
}
```

- [ ] **Step 8: Run it to verify it passes**

Run: `pnpm test:integration tests/integration/health.test.ts`
Expected: 3 passed.

- [ ] **Step 9: Commit**

```bash
git add src/server/http/handler.ts src/app/api/v1/health/ tests/unit/http/handler.test.ts tests/integration/health.test.ts
git commit -m 'feat(api): route handler wrapper and health endpoint'
```

---

### Task 10: Teams API

**Files:**
- Create: `src/lib/single-line-name.ts`, `src/db/by-name.ts`, `src/server/auth/active-admin.ts`, `src/server/teams/schemas.ts`, `src/server/teams/service.ts`, `src/app/api/v1/teams/route.ts`, `src/app/api/v1/teams/[id]/route.ts`
- Modify: `src/db/schema/teams.ts`
- Create (generated): `drizzle/0001_teams_name_case_insensitive.sql`, `drizzle/meta/0001_snapshot.json`
- Test: `tests/integration/teams.test.ts`

The rules for `name` are in the design spec under "Validation rules". `singleLineName` has no server-only imports, so web forms can use it too.

**Shared id schema** (before the steps below, in its own commit). Every id a client sends, in params or bodies, uses `idSchema`: `z.uuid()` accepts upper case and PostgreSQL matches it, but JavaScript string comparisons do not. Response schemas keep `z.uuid()`. `tests/unit/http/id-schema.test.ts` covers the lower-casing, the rejected values, the teams and users schemas, and the OpenAPI output (`type: string`, `format: uuid`).

`src/server/http/id-schema.ts`:

```ts
import { z } from "./zod";

/**
 * An id sent by a client: a UUID, returned in lower case. PostgreSQL matches a UUID in either case
 * but JavaScript string comparison does not. Response schemas can keep `z.uuid()`.
 */
export const idSchema = z.uuid().toLowerCase();
```

```bash
git add src/server/http/id-schema.ts tests/unit/http/id-schema.test.ts src/server/teams/schemas.ts src/server/users/schemas.ts
git commit -m 'fix(api): return incoming ids in lower case'
```

- [ ] **Step 1: Write the failing test `tests/integration/teams.test.ts`**

```ts
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { PATCH } from "@/app/api/v1/teams/[id]/route";
import { GET, POST } from "@/app/api/v1/teams/route";
import { db } from "@/db/client";
import { teams } from "@/db/schema";
import { insertTeam } from "./helpers/db";
import { call } from "./helpers/http";
import { loginAs } from "./helpers/users";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

type Headers = Record<string, string>;

const create = (headers: Headers, body: unknown) => call(POST, { method: "POST", headers, body });
const rename = (headers: Headers, id: string, body: unknown) =>
  call(PATCH, { method: "PATCH", headers, params: { id }, body });

const storedNames = async () => (await db.select().from(teams)).map((t) => t.name).sort();

describe("teams API", () => {
  it("lets an admin create a team and anyone list teams", async () => {
    const admin = await loginAs("admin");
    const created = await create(admin.headers, { name: "Development" });
    expect(created.status).toBe(201);
    expect(created.body.team).toMatchObject({ name: "Development" });

    const member = await loginAs("member");
    const list = await call(GET, { headers: member.headers });
    expect(list.status).toBe(200);
    expect(list.body.teams.map((t: { name: string }) => t.name)).toEqual(["Development"]);
  });

  it("lists teams without regard to case, with accented letters beside the plain ones", async () => {
    for (const name of ["Zebra", "apple", "मिडिया", "Émile", "Banana", "echo", "Fox"]) await insertTeam(name);
    const { headers } = await loginAs("member");
    const list = await call(GET, { headers });
    expect(list.body.teams.map((t: { name: string }) => t.name)).toEqual([
      "apple",
      "Banana",
      "echo",
      "Émile",
      "Fox",
      "Zebra",
      "मिडिया",
    ]);
  });

  it("forbids non-admins from creating teams", async () => {
    const lead = await loginAs("team_lead");
    const res = await create(lead.headers, { name: "Media" });
    expect(res.status).toBe(403);
    expect(await storedNames()).toEqual([]);
  });

  it("forbids a team lead from renaming a team", async () => {
    const lead = await loginAs("team_lead");
    const team = await insertTeam("Media");
    const res = await rename(lead.headers, team.id, { name: "Design" });
    expect(res.status).toBe(403);
    expect(await storedNames()).toEqual(["Media"]);
  });

  it("rejects a duplicate team name with 409", async () => {
    const admin = await loginAs("admin");
    await create(admin.headers, { name: "Media" });
    const res = await create(admin.headers, { name: "Media" });
    expect(res.status).toBe(409);
  });

  it("renames a team and updates updated_at", async () => {
    const admin = await loginAs("admin");
    const before = await insertTeam("Media");

    const renamed = await rename(admin.headers, before.id, { name: "Design" });
    expect(renamed.status).toBe(200);
    expect(renamed.body.team).toEqual({ id: before.id, name: "Design" });

    const [after] = await db.select().from(teams).where(eq(teams.id, before.id));
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
  });

  it("returns 404 when renaming an unknown id", async () => {
    const admin = await loginAs("admin");
    const res = await rename(admin.headers, UNKNOWN_ID, { name: "X" });
    expect(res.status).toBe(404);
  });

  it("returns 422 when renaming an id that is not a UUID", async () => {
    const admin = await loginAs("admin");
    const res = await rename(admin.headers, "not-a-uuid", { name: "X" });
    expect(res.status).toBe(422);
  });

  it("requires a session", async () => {
    expect((await call(GET)).status).toBe(401);
  });
});

describe.each(["POST", "PATCH"] as const)("team name rules on %s", (method) => {
  /** Sends `body` as a new team, or as a rename of an existing team called "Original". */
  async function send(body: unknown) {
    const { headers } = await loginAs("admin");
    if (method === "POST") return create(headers, body);
    const team = await insertTeam("Original");
    return rename(headers, team.id, body);
  }

  it.each([
    ["a plain name", "Media", "Media"],
    ["surrounding spaces, stored trimmed", "  Media  ", "Media"],
    ["60 characters", "a".repeat(60), "a".repeat(60)],
    ["60 characters inside spaces", `  ${"a".repeat(60)}  `, "a".repeat(60)],
    ["punctuation", "R&D / Media", "R&D / Media"],
    ["Nepali text", "मिडिया", "मिडिया"],
    ["digits", "Team 1", "Team 1"],
    ["a zero-width joiner", "क्\u200dष", "क्\u200dष"],
    ["a joined emoji", "Dev \u{1F469}\u200d\u{1F4BB}", "Dev \u{1F469}\u200d\u{1F4BB}"],
  ])("accepts %s", async (_label, name, stored) => {
    const res = await send({ name });
    expect(res.status).toBe(method === "POST" ? 201 : 200);
    expect(res.body.team.name).toBe(stored);
    expect(await storedNames()).toEqual([stored]);
  });

  const required = "Enter a name";
  const tooLong = "Use 60 characters or fewer";
  const control = "Remove line breaks, tabs and other control characters";
  const noLetter = "Include at least one letter or number";

  it.each([
    ["a missing name", {}, required],
    ["a null name", { name: null }, required],
    ["a numeric name", { name: 5 }, required],
    ["an empty name", { name: "" }, required],
    ["a blank name", { name: "   " }, required],
    ["61 characters", { name: "a".repeat(61) }, tooLong],
    ["a NUL inside the name", { name: "Med\u0000ia" }, control],
    ["a newline inside the name", { name: "Med\nia" }, control],
    ["a tab inside the name", { name: "Med\tia" }, control],
    ["a line separator inside the name", { name: "Med\u2028ia" }, control],
    ["a paragraph separator inside the name", { name: "Med\u2029ia" }, control],
    ["a right-to-left override inside the name", { name: "Med\u202eia" }, control],
    ["a bidi isolate inside the name", { name: "Med\u2066ia" }, control],
    ["a right-to-left mark inside the name", { name: "Med\u200fia" }, control],
    ["punctuation only", { name: "---" }, noLetter],
    ["a zero-width space only", { name: "\u200b" }, noLetter],
  ])("rejects %s with 422", async (_label, body, message) => {
    const res = await send(body);
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([{ path: "name", message }]);
    expect(await storedNames()).toEqual(method === "POST" ? [] : ["Original"]);
  });
});

describe("team name uniqueness", () => {
  it("lets a team change the case of its own name", async () => {
    const admin = await loginAs("admin");
    const team = await insertTeam("media");
    const res = await rename(admin.headers, team.id, { name: "Media" });
    expect(res.status).toBe(200);
    expect(await storedNames()).toEqual(["Media"]);
  });

  it("refuses to create another team's name in a different case", async () => {
    const admin = await loginAs("admin");
    await insertTeam("Media");
    const res = await create(admin.headers, { name: "mEDIA" });
    expect(res.status).toBe(409);
    expect(await storedNames()).toEqual(["Media"]);
  });

  it.each([
    ["the same case", "Media"],
    ["a different case", "media"],
  ])("refuses to rename to another team's name in %s", async (_label, name) => {
    const admin = await loginAs("admin");
    await insertTeam("Media");
    const design = await insertTeam("Design");
    const res = await rename(admin.headers, design.id, { name });
    expect(res.status).toBe(409);
    expect(await storedNames()).toEqual(["Design", "Media"]);
  });

  it.each([
    ["the same case", "Media"],
    ["a different case", "media"],
  ])("gives one 201 and one 409 for two simultaneous creates in %s", async (_label, second) => {
    const admin = await loginAs("admin");
    const results = await Promise.all([
      create(admin.headers, { name: "Media" }),
      create(admin.headers, { name: second }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await storedNames()).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:integration tests/integration/teams.test.ts`
Expected: FAIL — cannot resolve `@/app/api/v1/teams/[id]/route`.

- [ ] **Step 3: Make team names unique ignoring case**

Replace `src/db/schema/teams.ts`. The index replaces the exact-match constraint from Task 4.

```ts
import { sql } from "drizzle-orm";
import { pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "./columns";

export const teams = pgTable(
  "teams",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("teams_name_lower_unique").on(sql`lower(${t.name})`)],
);
```

```bash
pnpm db:generate --name teams_name_case_insensitive
```

Expected: the new migration contains only these statements. It fails on a database that already holds two names differing only in case; rename one of them first.

```sql
ALTER TABLE "teams" DROP CONSTRAINT "teams_name_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "teams_name_lower_unique" ON "teams" USING btree (lower("name"));
```

```bash
pnpm db:migrate
git add drizzle/0001_teams_name_case_insensitive.sql drizzle/meta/0001_snapshot.json drizzle/meta/_journal.json src/db/schema/teams.ts
git commit -m 'feat(db): make team names unique ignoring case'
```

- [ ] **Step 4: Implement `src/lib/single-line-name.ts`**

```ts
import { z } from "@/server/http/zod";

/**
 * A one-line display name: trimmed, 1 to `max` characters, no control characters and at least one
 * letter or number. Each rule aborts, so a form gets one message at a time. Safe to import in the browser.
 */
export function singleLineName(max: number) {
  return z
    .string({ error: "Enter a name" })
    .trim()
    .min(1, { error: "Enter a name", abort: true })
    .max(max, { error: `Use ${max} characters or fewer`, abort: true })
    // PostgreSQL refuses NUL, which would otherwise surface as a 500. The line and paragraph separators
    // also break a line, and bidi controls can make a name read as a different one.
    .refine((name) => !/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(name), {
      error: "Remove line breaks, tabs and other control characters",
      abort: true,
    })
    // Not a ban on invisible characters: Nepali text and emoji need zero-width joiners.
    .refine((name) => /[\p{L}\p{N}]/u.test(name), { error: "Include at least one letter or number" });
}
```

- [ ] **Step 5: Implement `src/server/teams/schemas.ts`**

```ts
import { singleLineName } from "@/lib/single-line-name";
import { idSchema } from "@/server/http/id-schema";
import { z } from "@/server/http/zod";

export const teamSchema = z.object({ id: z.uuid(), name: z.string() }).openapi("Team");
export const teamIdParams = z.object({ id: idSchema });
export const teamBody = z.object({ name: singleLineName(60) }).openapi("TeamInput");
```

- [ ] **Step 5b: Create `src/db/by-name.ts`**

```ts
import { type SQL, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

/**
 * Sorts a name column the way people expect: "apple" before "Banana", "É" beside "E". The Alpine
 * image of PostgreSQL has only byte order in its own locales, so this names a collation of ICU,
 * which every official image has. Names that are equal here need an id after them for a fixed order.
 */
export function byName(column: PgColumn): SQL {
  return sql`lower(${column} collate "und-x-icu")`;
}
```

- [ ] **Step 5c: Create `src/server/auth/active-admin.ts`**

The team, project and invite services call it first in the transaction of each write. `tests/integration/removed-admin.test.ts` (Task 13) covers them all.

```ts
import { eq } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { user } from "@/db/schema";
import { ApiError } from "@/server/http/errors";

/**
 * The session was read before this transaction, so the actor may have lost admin since. The lock
 * makes updateUser wait for this write to finish, or this wait for updateUser and refuse.
 * It must be the transaction's first lock: taken after another row, it can deadlock with updateUser.
 */
export async function assertStillActiveAdmin(tx: Tx, userId: string): Promise<void> {
  // "share", not "update": one admin's writes need not wait for each other.
  const [actor] = await tx
    .select({ role: user.role, active: user.active })
    .from(user)
    .where(eq(user.id, userId))
    .for("share");
  if (!actor?.active || actor.role !== "admin") {
    throw new ApiError("FORBIDDEN", "You don't have permission to do this");
  }
}
```

- [ ] **Step 6: Implement `src/server/teams/service.ts`**

```ts
import { eq } from "drizzle-orm";
import { byName } from "@/db/by-name";
import { type DbExecutor, db } from "@/db/client";
import { isUniqueViolation } from "@/db/errors";
import { teams } from "@/db/schema";
import { assertStillActiveAdmin } from "@/server/auth/active-admin";
import { ApiError } from "@/server/http/errors";
import type { Actor } from "@/server/permissions/permissions";

const teamColumns = { id: teams.id, name: teams.name };

export async function listTeams() {
  return db.select(teamColumns).from(teams).orderBy(byName(teams.name), teams.id);
}

export async function createTeam(actor: Actor, name: string) {
  try {
    return await db.transaction(async (tx) => {
      await assertStillActiveAdmin(tx, actor.id);
      const [team] = await tx.insert(teams).values({ name }).returning(teamColumns);
      return team;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new ApiError("CONFLICT", "A team with this name already exists");
    throw err;
  }
}

export async function renameTeam(actor: Actor, id: string, name: string) {
  try {
    return await db.transaction(async (tx) => {
      await assertStillActiveAdmin(tx, actor.id);
      const [team] = await tx.update(teams).set({ name }).where(eq(teams.id, id)).returning(teamColumns);
      if (!team) throw new ApiError("NOT_FOUND", "Team not found");
      return team;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new ApiError("CONFLICT", "A team with this name already exists");
    throw err;
  }
}

/** Used by other modules to validate a `teamId` field. */
export async function assertTeamExists(teamId: string, executor: DbExecutor = db): Promise<void> {
  const [row] = await executor.select({ id: teams.id }).from(teams).where(eq(teams.id, teamId));
  if (!row) {
    throw new ApiError("VALIDATION_FAILED", "Some fields are invalid", {
      issues: [{ path: "teamId", message: "Team not found" }],
    });
  }
}
```

- [ ] **Step 7: Implement `src/app/api/v1/teams/route.ts`**

```ts
import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";
import { teamBody } from "@/server/teams/schemas";
import { createTeam, listTeams } from "@/server/teams/service";

export const GET = handler({}, async ({ user }) => {
  assertCan(user, "teams.view");
  return json({ teams: await listTeams() });
});

export const POST = handler({ body: teamBody }, async ({ user, body }) => {
  assertCan(user, "teams.manage");
  return json({ team: await createTeam(user, body.name) }, 201);
});
```

- [ ] **Step 8: Implement `src/app/api/v1/teams/[id]/route.ts`**

```ts
import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";
import { teamBody, teamIdParams } from "@/server/teams/schemas";
import { renameTeam } from "@/server/teams/service";

export const PATCH = handler({ params: teamIdParams, body: teamBody }, async ({ user, params, body }) => {
  assertCan(user, "teams.manage");
  return json({ team: await renameTeam(user, params.id, body.name) });
});
```

- [ ] **Step 9: Run it to verify it passes**

Run: `pnpm test:integration tests/integration/teams.test.ts`
Expected: 65 passed.

- [ ] **Step 10: Commit**

```bash
git add src/lib/single-line-name.ts src/db/by-name.ts src/server/auth/active-admin.ts src/server/teams/ src/app/api/v1/teams/ tests/integration/teams.test.ts
git commit -m 'feat(teams): list, create and rename teams'
```

---

### Task 11: Users API and `/me`

**Files:**
- Create: `src/server/users/schemas.ts`, `src/server/users/service.ts`, `src/app/api/v1/users/route.ts`, `src/app/api/v1/users/[id]/route.ts`, `src/app/api/v1/me/route.ts`
- Test: `tests/integration/users.test.ts`

The rules for every field are in the design spec under "Validation rules", "Users".

- [ ] **Step 1: Write the failing test `tests/integration/users.test.ts`**

```ts
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { GET as getMe, PATCH as patchMe } from "@/app/api/v1/me/route";
import { PATCH as patchUser } from "@/app/api/v1/users/[id]/route";
import { GET as listUsers } from "@/app/api/v1/users/route";
import { db } from "@/db/client";
import { session, teams, user } from "@/db/schema";
import { updateUser } from "@/server/users/service";
import { readUser } from "./helpers/auth-http";
import { insertTeam } from "./helpers/db";
import { call } from "./helpers/http";
import { createUser, loginAs } from "./helpers/users";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const NEEDS_TEAM = [{ path: "teamId", message: "Team leads and members need a team" }];

type Headers = Record<string, string>;

const patch = (headers: Headers, id: string, body: unknown) =>
  call(patchUser, { method: "PATCH", headers, params: { id }, body });
const updateOwn = (headers: Headers, body: unknown) => call(patchMe, { method: "PATCH", headers, body });

const sessionCount = async (userId: string) =>
  (await db.select().from(session).where(eq(session.userId, userId))).length;

describe("GET /api/v1/me", () => {
  it("returns the signed-in user via cookie or bearer token", async () => {
    const { user, headers, token } = await loginAs("front_desk", { name: "Gita" });
    const viaCookie = await call(getMe, { headers });
    expect(viaCookie.body.user).toMatchObject({ id: user.id, name: "Gita", role: "front_desk" });

    const viaBearer = await call(getMe, { headers: { authorization: `Bearer ${token}` } });
    expect(viaBearer.body.user.id).toBe(user.id);
  });

  it("requires a session", async () => {
    expect((await call(getMe)).status).toBe(401);
  });
});

describe("PATCH /api/v1/me", () => {
  it("updates own name and time zone, and rejects an unknown time zone", async () => {
    const { headers } = await loginAs("member");
    const ok = await updateOwn(headers, { name: "Hari", timeZone: "Asia/Kolkata" });
    expect(ok.body.user).toMatchObject({ name: "Hari", timeZone: "Asia/Kolkata" });

    const bad = await updateOwn(headers, { timeZone: "Mars/Olympus" });
    expect(bad.status).toBe(422);
  });

  // Intl reports "Asia/Katmandu" for "Asia/Kathmandu", so this also shows the value is not rewritten.
  it.each(["UTC", "Asia/Kathmandu"])("stores the time zone %s as sent", async (timeZone) => {
    const me = await loginAs("member");
    const res = await updateOwn(me.headers, { timeZone });
    expect(res.status).toBe(200);
    expect(res.body.user.timeZone).toBe(timeZone);
    expect((await readUser(me.user.id)).timeZone).toBe(timeZone);
  });

  it.each([
    ["an unknown name", "Mars/Olympus"],
    ["an empty string", ""],
    ["a positive offset", "+05:45"],
    ["a negative offset", "-08:00"],
    ["an offset without a colon", "+0545"],
    ["an hour-only offset", "+05"],
    ["an offset with a minus sign", "\u221205:00"],
  ])("rejects %s as a time zone", async (_label, timeZone) => {
    const me = await loginAs("member");
    const res = await updateOwn(me.headers, { timeZone });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([{ path: "timeZone", message: "Unknown time zone" }]);
    expect((await readUser(me.user.id)).timeZone).toBeNull();
  });

  it.each([
    ["a null time zone", null],
    ["a numeric time zone", 5],
  ])("rejects %s with 422", async (_label, timeZone) => {
    const me = await loginAs("member");
    await updateOwn(me.headers, { timeZone: "UTC" });
    const res = await updateOwn(me.headers, { timeZone });
    expect(res.status).toBe(422);
    expect((await readUser(me.user.id)).timeZone).toBe("UTC");
  });

  it("changes only the name when role, team, active and email are sent with it", async () => {
    const me = await loginAs("member");
    const team = await insertTeam("Development");
    const before = await readUser(me.user.id);

    const res = await updateOwn(me.headers, {
      name: "Hari",
      role: "admin",
      teamId: team.id,
      active: false,
      email: "other@example.com",
    });

    expect(res.status).toBe(200);
    const after = await readUser(me.user.id);
    expect(after).toEqual({ ...before, name: "Hari", updatedAt: after.updatedAt });
  });

  it.each([
    ["an empty body", {}],
    ["a body with only fields it does not take", { role: "admin" }],
  ])("rejects %s with 422", async (_label, body) => {
    const me = await loginAs("member");
    const res = await updateOwn(me.headers, body);
    expect(res.status).toBe(422);
    expect((await readUser(me.user.id)).role).toBe("member");
  });

  it("requires a session", async () => {
    expect((await updateOwn({}, { name: "Hari" })).status).toBe(401);
  });
});

describe.each(["PATCH /users/[id]", "PATCH /me"] as const)("user name rules on %s", (route) => {
  /** Renames a user called "Original" who is a member without a team. */
  async function send(name: unknown) {
    if (route === "PATCH /me") {
      const me = await loginAs("member", { name: "Original" });
      return { id: me.user.id, res: await updateOwn(me.headers, { name }) };
    }
    const admin = await loginAs("admin");
    const target = await createUser({ name: "Original" });
    return { id: target.id, res: await patch(admin.headers, target.id, { name }) };
  }

  it.each([
    ["a plain name", "Sita Rai", "Sita Rai"],
    ["surrounding spaces, stored trimmed", "  Sita  ", "Sita"],
    ["80 characters", "a".repeat(80), "a".repeat(80)],
    ["80 characters inside spaces", `  ${"a".repeat(80)}  `, "a".repeat(80)],
    ["Nepali text", "सीता", "सीता"],
    ["a zero-width joiner", "क्\u200dष", "क्\u200dष"],
  ])("accepts %s", async (_label, name, stored) => {
    const { id, res } = await send(name);
    expect(res.status).toBe(200);
    expect(res.body.user.name).toBe(stored);
    expect((await readUser(id)).name).toBe(stored);
  });

  const required = "Enter a name";
  const tooLong = "Use 80 characters or fewer";
  const control = "Remove line breaks, tabs and other control characters";
  const noLetter = "Include at least one letter or number";

  it.each([
    ["a null name", null, required],
    ["a numeric name", 5, required],
    ["an empty name", "", required],
    ["a blank name", "   ", required],
    ["81 characters", "a".repeat(81), tooLong],
    ["a NUL inside the name", "Si\u0000ta", control],
    ["a newline inside the name", "Si\nta", control],
    ["a tab inside the name", "Si\tta", control],
    ["a line separator inside the name", "Si\u2028ta", control],
    ["a paragraph separator inside the name", "Si\u2029ta", control],
    ["a right-to-left override inside the name", "Si\u202eta", control],
    ["a bidi isolate inside the name", "Si\u2066ta", control],
    ["a right-to-left mark inside the name", "Si\u200fta", control],
    ["punctuation only", "---", noLetter],
    ["a zero-width space only", "\u200b", noLetter],
  ])("rejects %s with 422", async (_label, name, message) => {
    const { id, res } = await send(name);
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([{ path: "name", message }]);
    expect((await readUser(id)).name).toBe("Original");
  });
});

describe("GET /api/v1/users", () => {
  it("lists active users for any staff member; inactive ones only for admins", async () => {
    const admin = await loginAs("admin");
    const member = await loginAs("member");
    const inactive = await createUser({ name: "Gone" });
    await patch(admin.headers, inactive.id, { active: false });

    const asMember = await call(listUsers, { headers: member.headers });
    expect(asMember.body.users.map((u: { id: string }) => u.id)).not.toContain(inactive.id);

    const forbidden = await call(listUsers, { path: "/api/v1/users?includeInactive=true", headers: member.headers });
    expect(forbidden.status).toBe(403);

    const asAdmin = await call(listUsers, { path: "/api/v1/users?includeInactive=true", headers: admin.headers });
    expect(asAdmin.body.users.map((u: { id: string }) => u.id)).toContain(inactive.id);
  });

  it("returns only the public fields, ordered by name", async () => {
    const me = await loginAs("front_desk", { name: "Bina" });
    await createUser({ name: "Anil" });

    const res = await call(listUsers, { path: "/api/v1/users?includeInactive=false", headers: me.headers });

    expect(res.body.users.map((u: { name: string }) => u.name)).toEqual(["Anil", "Bina"]);
    expect(Object.keys(res.body.users[0]).sort()).toEqual(
      ["active", "email", "id", "image", "name", "role", "teamId", "timeZone"],
    );
  });

  it("sorts names without regard to case, and equal names always the same way", async () => {
    const me = await loginAs("member", { name: "zoe" });
    const same = [];
    for (let i = 0; i < 6; i++) same.push(await createUser({ name: i % 2 ? "Asha" : "asha" }));
    await createUser({ name: "Émile" });
    await createUser({ name: "Bina" });

    const res = await call(listUsers, { headers: me.headers });

    const listed = res.body.users as { id: string; name: string }[];
    expect(listed.slice(0, 6).map((u) => u.id)).toEqual(same.map((u) => u.id).sort());
    expect(listed.slice(6).map((u) => u.name)).toEqual(["Bina", "Émile", "zoe"]);
  });

  it("rejects an includeInactive value other than true or false", async () => {
    const admin = await loginAs("admin");
    const res = await call(listUsers, { path: "/api/v1/users?includeInactive=yes", headers: admin.headers });
    expect(res.status).toBe(422);
  });

  it("requires a session", async () => {
    expect((await call(listUsers)).status).toBe(401);
  });
});

describe("PATCH /api/v1/users/[id]", () => {
  it("lets an admin change role and team", async () => {
    const admin = await loginAs("admin");
    const team = await insertTeam("Development");
    const target = await createUser({ role: "front_desk" });

    const res = await patch(admin.headers, target.id, { role: "team_lead", teamId: team.id });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ role: "team_lead", teamId: team.id });
  });

  it("lets an admin change the role of a user who already has a team", async () => {
    const admin = await loginAs("admin");
    const team = await insertTeam("Development");
    const target = await createUser({ teamId: team.id });

    const res = await patch(admin.headers, target.id, { role: "team_lead" });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ role: "team_lead", teamId: team.id });
  });

  it("lets an admin clear the team while moving a user to a role without one", async () => {
    const admin = await loginAs("admin");
    const team = await insertTeam("Development");
    const target = await createUser({ teamId: team.id });

    const res = await patch(admin.headers, target.id, { role: "front_desk", teamId: null });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ role: "front_desk", teamId: null });
  });

  it.each(["member", "team_lead"] as const)("requires a team when the role becomes %s", async (role) => {
    const admin = await loginAs("admin");
    const target = await createUser({ role: "front_desk" });
    const res = await patch(admin.headers, target.id, { role });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual(NEEDS_TEAM);
    expect((await readUser(target.id)).role).toBe("front_desk");
  });

  it("refuses to clear a member's team", async () => {
    const admin = await loginAs("admin");
    const team = await insertTeam("Development");
    const target = await createUser({ teamId: team.id });
    const res = await patch(admin.headers, target.id, { teamId: null });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual(NEEDS_TEAM);
    expect((await readUser(target.id)).teamId).toBe(team.id);
  });

  it("deactivates, reactivates and renames a member who has no team", async () => {
    const admin = await loginAs("admin");
    const target = await createUser();

    for (const body of [{ active: false }, { active: true }, { name: "Renamed" }]) {
      const res = await patch(admin.headers, target.id, body);
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject(body);
    }
  });

  it.each([
    ["an unknown teamId", UNKNOWN_ID],
    ["a teamId that is not a UUID", "media"],
  ])("rejects %s with 422", async (_label, teamId) => {
    const admin = await loginAs("admin");
    const target = await createUser();
    const res = await patch(admin.headers, target.id, { teamId });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([expect.objectContaining({ path: "teamId" })]);
    expect(await db.select().from(teams)).toEqual([]);
    expect((await readUser(target.id)).teamId).toBeNull();
  });

  it.each([
    ["an unknown role", "role", { role: "owner" }],
    ["a null role", "role", { role: null }],
    ["a text active flag", "active", { active: "false" }],
    ["a null active flag", "active", { active: null }],
  ])("rejects %s with 422", async (_label, path, body) => {
    const admin = await loginAs("admin");
    const target = await createUser();
    const res = await patch(admin.headers, target.id, body);
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([expect.objectContaining({ path })]);
    expect(await readUser(target.id)).toMatchObject({ role: "member", active: true });
  });

  it.each([
    ["an empty body", {}],
    ["a body with only fields it does not take", { email: "other@example.com" }],
  ])("rejects %s with 422", async (_label, body) => {
    const admin = await loginAs("admin");
    const target = await createUser();
    expect((await patch(admin.headers, target.id, body)).status).toBe(422);
  });

  it("returns 404 for an unknown user id", async () => {
    const admin = await loginAs("admin");
    expect((await patch(admin.headers, UNKNOWN_ID, { name: "X" })).status).toBe(404);
  });

  it("returns 422 for a user id that is not a UUID", async () => {
    const admin = await loginAs("admin");
    expect((await patch(admin.headers, "not-a-uuid", { name: "X" })).status).toBe(422);
  });

  it("requires a session", async () => {
    const target = await createUser();
    expect((await patch({}, target.id, { active: false })).status).toBe(401);
    expect((await readUser(target.id)).active).toBe(true);
  });

  it.each(["team_lead", "member", "front_desk"] as const)("forbids a %s from changing users", async (role) => {
    const actor = await loginAs(role);
    const target = await createUser();

    expect((await patch(actor.headers, target.id, { name: "X" })).status).toBe(403);
    expect((await patch(actor.headers, target.id, { role: "admin" })).status).toBe(403);
    expect((await patch(actor.headers, actor.user.id, { role: "admin" })).status).toBe(403);

    expect(await readUser(target.id)).toMatchObject({ name: "Test User", role: "member" });
    expect((await readUser(actor.user.id)).role).toBe(role);
  });

  // UUIDs match in either case in PostgreSQL, so the self and last-admin checks must too.
  describe.each([
    ["as stored", (id: string) => id],
    ["in upper case", (id: string) => id.toUpperCase()],
  ])("on the admin's own id %s", (_label, spell) => {
    it.each([
      ["deactivate themselves", { active: false }],
      ["change their own role", { role: "front_desk" }],
    ])("does not let an admin %s", async (_action, body) => {
      // The only admin, so getting past the self check would leave none.
      const admin = await loginAs("admin");
      const res = await patch(admin.headers, spell(admin.user.id), body);
      expect(res.status).toBe(422);
      expect(await readUser(admin.user.id)).toMatchObject({ role: "admin", active: true });
    });
  });

  it("lets an admin rename themselves and resend their own role", async () => {
    const admin = await loginAs("admin");
    const res = await patch(admin.headers, admin.user.id, { name: "Boss", role: "admin", active: true });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ name: "Boss", role: "admin" });
  });
});

describe("sessions on activation changes", () => {
  it("deactivating a user ends their sessions", async () => {
    const admin = await loginAs("admin");
    const target = await loginAs("member");
    await patch(admin.headers, target.user.id, { active: false });

    expect((await call(getMe, { headers: target.headers })).status).toBe(401);
    expect(await sessionCount(target.user.id)).toBe(0);
  });

  it("reactivating a user does not bring back an old session", async () => {
    const admin = await loginAs("admin");
    const target = await loginAs("member");
    // Deactivate directly, so that the old session row survives until the reactivation.
    await db.update(user).set({ active: false }).where(eq(user.id, target.user.id));

    await patch(admin.headers, target.user.id, { active: true });

    expect((await call(getMe, { headers: target.headers })).status).toBe(401);
  });

  it("keeps sessions when the active flag does not change", async () => {
    const admin = await loginAs("admin");
    const target = await loginAs("member");
    await patch(admin.headers, target.user.id, { name: "Renamed", active: true });

    expect((await call(getMe, { headers: target.headers })).status).toBe(200);
  });
});

describe("updateUser last-admin guard", () => {
  it("allows demoting an admin while another stays", async () => {
    const remaining = await createUser({ role: "admin" });
    const other = await createUser({ role: "admin" });
    const actor = { id: remaining.id, role: "admin" as const, teamId: null };

    await expect(updateUser(actor, other.id, { role: "front_desk" })).resolves.toMatchObject({ role: "front_desk" });
  });

  // Through the API the actor is an active admin who cannot demote themselves, so one always remains.
  // Only a caller that passes an out-of-date role for that admin can reach the guard.
  it("refuses to demote the last active admin, whatever role the caller passes for them", async () => {
    const only = await createUser({ role: "admin" });
    const stale = { id: only.id, role: "front_desk" as const, teamId: null };

    await expect(updateUser(stale, only.id, { role: "front_desk" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await readUser(only.id)).toMatchObject({ role: "admin", active: true });
  });

  it.each([
    ["demoting", { role: "front_desk" as const }],
    ["deactivating", { active: false }],
  ])("lets only one of two admins %s each other at the same moment succeed", async (_label, change) => {
    const first = await createUser({ role: "admin" });
    const second = await createUser({ role: "admin" });
    const actorFor = (id: string) => ({ id, role: "admin" as const, teamId: null });

    // A race can pass once by luck.
    for (let attempt = 0; attempt < 10; attempt++) {
      await db.update(user).set({ role: "admin", active: true });

      const results = await Promise.allSettled([
        updateUser(actorFor(first.id), second.id, change),
        updateUser(actorFor(second.id), first.id, change),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "FORBIDDEN" } });
      const rows = await db.select().from(user);
      expect(rows.filter((u) => u.role === "admin" && u.active)).toHaveLength(1);
    }
  });
});

describe("an admin who is removed while their request is in flight", () => {
  /** A PATCH whose headers have arrived, so the session is read, but whose body is held back. */
  function heldBackPatch(headers: Headers, id: string, body: unknown) {
    let send!: () => void;
    const released = new Promise<void>((resolve) => (send = resolve));
    let bodyWanted!: () => void;
    const sessionRead = new Promise<void>((resolve) => (bodyWanted = resolve));
    // With no buffer, nothing is pulled until the handler reads the body.
    const stream = new ReadableStream(
      {
        async pull(controller) {
          bodyWanted();
          await released;
          controller.enqueue(new TextEncoder().encode(JSON.stringify(body)));
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const init = { method: "PATCH", headers: { "content-type": "application/json", ...headers }, body: stream };
    const req = new Request("http://localhost:3000/", { ...init, duplex: "half" } as RequestInit);
    const response = patchUser(req, { params: Promise.resolve({ id }) });
    return { sessionRead, send, response };
  }

  it.each([
    ["restore their own role", "self", { role: "front_desk" as const }, { role: "admin" }],
    ["reactivate themselves", "self", { active: false }, { active: true }],
    ["promote someone else after being demoted", "other", { role: "front_desk" as const }, { role: "admin" }],
    ["promote someone else after being deactivated", "other", { active: false }, { role: "admin" }],
  ])("does not let them %s", async (_label, target, removal, attempt) => {
    const attacker = await loginAs("admin");
    const remover = await createUser({ role: "admin" });
    const accomplice = await createUser({ role: "front_desk" });
    const targetId = target === "self" ? attacker.user.id : accomplice.id;
    const request = heldBackPatch(attacker.headers, targetId, attempt);
    await request.sessionRead;

    await updateUser(remover, attacker.user.id, removal);
    const before = [await readUser(attacker.user.id), await readUser(accomplice.id)];
    request.send();

    expect((await request.response).status).toBe(403);
    expect([await readUser(attacker.user.id), await readUser(accomplice.id)]).toEqual(before);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:integration tests/integration/users.test.ts`
Expected: FAIL — cannot resolve `@/app/api/v1/me/route`.

- [ ] **Step 3: Implement `src/server/users/schemas.ts`**

```ts
import { roles } from "@/lib/roles";
import { singleLineName } from "@/lib/single-line-name";
import { idSchema } from "@/server/http/id-schema";
import { z } from "@/server/http/zod";

export const userSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.email(),
    role: z.enum(roles),
    teamId: z.uuid().nullable(),
    active: z.boolean(),
    image: z.string().nullable(),
    timeZone: z.string().nullable(),
  })
  .openapi("User");

export const userIdParams = z.object({ id: idSchema });

export const listUsersQuery = z.object({
  includeInactive: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

const timeZone = z.string().refine((tz) => {
  // Intl also takes bare offsets such as "+05:45" (with either minus sign), which are not IANA
  // names and ignore daylight saving.
  if (/^[+\-\u2212]/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, "Unknown time zone");

export const updateUserBody = z
  .object({
    name: singleLineName(80).optional(),
    role: z.enum(roles).optional(),
    teamId: idSchema.nullable().optional(),
    active: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Send at least one field")
  .openapi("UpdateUser");

export const updateMeBody = z
  .object({
    name: singleLineName(80).optional(),
    timeZone: timeZone.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Send at least one field")
  .openapi("UpdateMe");
```

- [ ] **Step 4: Implement `src/server/users/service.ts`**

The actor must be one of the locked active admins: their session was read before the request body, which they can hold back. The deletion of unused invites when an admin stops being an active admin belongs to Task 13, which tests it.

```ts
import { and, asc, eq, isNull } from "drizzle-orm";
import { byName } from "@/db/by-name";
import { db } from "@/db/client";
import { invites, session, user } from "@/db/schema";
import { roleRequiresTeam, type Role } from "@/lib/roles";
import { ApiError } from "@/server/http/errors";
import type { Actor } from "@/server/permissions/permissions";
import { assertTeamExists } from "@/server/teams/service";

const userColumns = {
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  teamId: user.teamId,
  active: user.active,
  image: user.image,
  timeZone: user.timeZone,
};

export async function listUsers({ includeInactive }: { includeInactive: boolean }) {
  const query = db.select(userColumns).from(user).orderBy(byName(user.name), user.id);
  return includeInactive ? query : query.where(eq(user.active, true));
}

export async function getUser(id: string) {
  const [row] = await db.select(userColumns).from(user).where(eq(user.id, id));
  if (!row) throw new ApiError("NOT_FOUND", "User not found");
  return row;
}

export type UserPatch = { name?: string; role?: Role; teamId?: string | null; active?: boolean };

export async function updateUser(actor: Actor, id: string, patch: UserPatch) {
  // PostgreSQL matches a UUID in either case, but the comparisons below are exact.
  const userId = id.toLowerCase();
  const changesOwnRole = patch.role !== undefined && patch.role !== actor.role;
  if (userId === actor.id && (changesOwnRole || patch.active === false)) {
    throw new ApiError("VALIDATION_FAILED", "You can't change your own role or deactivate yourself");
  }

  return db.transaction(async (tx) => {
    // Lock every active admin, in a fixed order and before the target row, so two admins
    // demoting each other at the same moment can neither both succeed nor deadlock. The actor must
    // be one of them: their session was read before the body, which they can hold back.
    // "no key update", not "update": saving a project makes a foreign key lock on its default assignee
    // while it holds its editor, and that must not wait for this.
    const activeAdmins = await tx
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.role, "admin"), eq(user.active, true)))
      .orderBy(asc(user.id))
      .for("no key update");
    if (!activeAdmins.some((admin) => admin.id === actor.id)) {
      throw new ApiError("FORBIDDEN", "You don't have permission to do this");
    }

    const [current] = await tx.select().from(user).where(eq(user.id, userId)).for("update");
    if (!current) throw new ApiError("NOT_FOUND", "User not found");

    const next = {
      name: patch.name ?? current.name,
      role: patch.role ?? current.role,
      teamId: patch.teamId !== undefined ? patch.teamId : current.teamId,
      active: patch.active ?? current.active,
    };

    // Only when the patch touches them, so a user who has no team can still be renamed or deactivated.
    const changesPlacement = patch.role !== undefined || patch.teamId !== undefined;
    if (changesPlacement && roleRequiresTeam(next.role) && !next.teamId) {
      throw new ApiError("VALIDATION_FAILED", "Some fields are invalid", {
        issues: [{ path: "teamId", message: "Team leads and members need a team" }],
      });
    }
    if (patch.teamId) await assertTeamExists(patch.teamId, tx);

    const losesAdmin = current.role === "admin" && current.active && (next.role !== "admin" || !next.active);
    if (losesAdmin && !activeAdmins.some((admin) => admin.id !== userId)) {
      throw new ApiError("CONFLICT", "There must be at least one active admin");
    }

    const [updated] = await tx.update(user).set(next).where(eq(user.id, userId)).returning(userColumns);
    // Their unused invites go too: a link they sent themselves could otherwise undo this.
    // createInvite locks its sender's row (assertStillActiveAdmin), so none can be stored after this commits.
    if (losesAdmin) await tx.delete(invites).where(and(eq(invites.invitedBy, userId), isNull(invites.acceptedAt)));
    // Both directions: a session must not outlive deactivation, nor come back with reactivation.
    if (next.active !== current.active) await tx.delete(session).where(eq(session.userId, userId));
    return updated;
  });
}

export async function updateMe(id: string, patch: { name?: string; timeZone?: string }) {
  const [updated] = await db.update(user).set(patch).where(eq(user.id, id)).returning(userColumns);
  return updated;
}
```

- [ ] **Step 5: Implement `src/app/api/v1/users/route.ts`**

```ts
import { ApiError } from "@/server/http/errors";
import { handler, json } from "@/server/http/handler";
import { assertCan, can } from "@/server/permissions/permissions";
import { listUsersQuery } from "@/server/users/schemas";
import { listUsers } from "@/server/users/service";

export const GET = handler({ query: listUsersQuery }, async ({ user, query }) => {
  assertCan(user, "users.view");
  if (query.includeInactive && !can(user, "users.manage")) {
    throw new ApiError("FORBIDDEN", "Only admins can see deactivated users");
  }
  return json({ users: await listUsers({ includeInactive: query.includeInactive }) });
});
```

- [ ] **Step 6: Implement `src/app/api/v1/users/[id]/route.ts`**

```ts
import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";
import { updateUserBody, userIdParams } from "@/server/users/schemas";
import { updateUser } from "@/server/users/service";

export const PATCH = handler({ params: userIdParams, body: updateUserBody }, async ({ user, params, body }) => {
  assertCan(user, "users.manage");
  return json({ user: await updateUser(user, params.id, body) });
});
```

- [ ] **Step 7: Implement `src/app/api/v1/me/route.ts`**

```ts
import { handler, json } from "@/server/http/handler";
import { updateMeBody } from "@/server/users/schemas";
import { getUser, updateMe } from "@/server/users/service";

export const GET = handler({}, async ({ user }) => json({ user: await getUser(user.id) }));

export const PATCH = handler({ body: updateMeBody }, async ({ user, body }) => {
  return json({ user: await updateMe(user.id, body) });
});
```

- [ ] **Step 8: Run it to verify it passes**

Run: `pnpm test:integration tests/integration/users.test.ts`
Expected: 102 passed.

- [ ] **Step 9: Commit**

```bash
git add src/server/users/schemas.ts src/server/users/service.ts src/app/api/v1/users/ src/app/api/v1/me/ tests/integration/users.test.ts
git commit -m 'feat(users): list and manage users, me endpoint, last-admin guard'
```

---

### Task 12: Projects API

**Files:**
- Create: `src/server/projects/schemas.ts`, `src/server/projects/service.ts`, `src/app/api/v1/projects/route.ts`, `src/app/api/v1/projects/[id]/route.ts`
- Test: `tests/integration/projects.test.ts`

**Rules** (also tabled under `## Validation rules` in the spec, added in its own commit before the code): archiving an archived project keeps the first date, decided inside the `UPDATE`; any active user of any team can be the default assignee, checked only when the request contains `defaultAssigneeId`; two projects may share a name.

- [ ] **Step 1: Write the failing test `tests/integration/projects.test.ts`**

```ts
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { PATCH } from "@/app/api/v1/projects/[id]/route";
import { GET, POST } from "@/app/api/v1/projects/route";
import { db } from "@/db/client";
import { projects, user } from "@/db/schema";
import { updateProject } from "@/server/projects/service";
import { updateUser } from "@/server/users/service";
import { insertTeam, waitForBlocked } from "./helpers/db";
import { call } from "./helpers/http";
import { createUser, loginAs } from "./helpers/users";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

type Headers = Record<string, string>;

const create = (headers: Headers, body: unknown) => call(POST, { method: "POST", headers, body });
const update = (headers: Headers, id: string, body: unknown) =>
  call(PATCH, { method: "PATCH", headers, params: { id }, body });

const storedProjects = () => db.select().from(projects);
const readProject = async (id: string) => (await db.select().from(projects).where(eq(projects.id, id)))[0];

/** A project written straight to the database, so that it needs no admin. */
async function insertProject(
  teamId: string,
  defaultAssigneeId: string | null = null,
  names = { name: "Original", clientName: "Original client" },
) {
  const [project] = await db.insert(projects).values({ ...names, teamId, defaultAssigneeId }).returning();
  return project;
}

async function setup() {
  const admin = await loginAs("admin");
  const team = await insertTeam("Development");
  const dev = await createUser({ role: "member", teamId: team.id, name: "Dev" });
  return { admin, team, dev };
}

describe("projects API", () => {
  it("lets an admin create a project with a default assignee", async () => {
    const { admin, team, dev } = await setup();
    const res = await call(POST, {
      method: "POST",
      headers: admin.headers,
      body: { name: "Shop app", clientName: "Acme", teamId: team.id, defaultAssigneeId: dev.id },
    });
    expect(res.status).toBe(201);
    expect(res.body.project).toMatchObject({
      name: "Shop app",
      clientName: "Acme",
      teamId: team.id,
      defaultAssigneeId: dev.id,
      archivedAt: null,
    });
  });

  it("forbids non-admins from creating projects but lets them list", async () => {
    const { team } = await setup();
    const member = await loginAs("member", { teamId: team.id });
    const create = await call(POST, {
      method: "POST",
      headers: member.headers,
      body: { name: "X", clientName: "Y", teamId: team.id },
    });
    expect(create.status).toBe(403);
    expect((await call(GET, { headers: member.headers })).status).toBe(200);
  });

  it("rejects an unknown team or an inactive default assignee", async () => {
    const { admin, team, dev } = await setup();
    const badTeam = await call(POST, {
      method: "POST",
      headers: admin.headers,
      body: { name: "X", clientName: "Y", teamId: "00000000-0000-4000-8000-000000000000" },
    });
    expect(badTeam.status).toBe(422);

    await updateUser({ ...admin.user, teamId: null }, dev.id, { active: false });
    const inactive = await call(POST, {
      method: "POST",
      headers: admin.headers,
      body: { name: "X", clientName: "Y", teamId: team.id, defaultAssigneeId: dev.id },
    });
    expect(inactive.status).toBe(422);
  });

  it("archives a project and hides it from the default list", async () => {
    const { admin, team } = await setup();
    const created = await call(POST, {
      method: "POST",
      headers: admin.headers,
      body: { name: "Old site", clientName: "Beta", teamId: team.id },
    });
    const id = created.body.project.id;

    const archived = await call(PATCH, { method: "PATCH", headers: admin.headers, params: { id }, body: { archived: true } });
    expect(archived.body.project.archivedAt).not.toBeNull();

    const visible = await call(GET, { headers: admin.headers });
    expect(visible.body.projects).toHaveLength(0);

    const all = await call(GET, { path: "/api/v1/projects?includeArchived=true", headers: admin.headers });
    expect(all.body.projects).toHaveLength(1);

    const restored = await call(PATCH, { method: "PATCH", headers: admin.headers, params: { id }, body: { archived: false } });
    expect(restored.body.project.archivedAt).toBeNull();
  });

  it("returns 404 when updating an unknown project", async () => {
    const { admin } = await setup();
    const res = await call(PATCH, {
      method: "PATCH",
      headers: admin.headers,
      params: { id: "00000000-0000-4000-8000-000000000000" },
      body: { name: "X" },
    });
    expect(res.status).toBe(404);
  });
});

describe("projects API access", () => {
  it.each(["GET", "POST", "PATCH"])("requires a session", async (method) => {
    const res =
      method === "GET"
        ? await call(GET)
        : method === "POST"
          ? await create({}, { name: "X" })
          : await update({}, UNKNOWN_ID, { name: "X" });
    expect(res.status).toBe(401);
  });

  it.each(["team_lead", "member", "front_desk"] as const)("forbids a %s from changing projects", async (role) => {
    const { team } = await setup();
    const actor = await loginAs(role, { teamId: team.id });
    const project = await insertProject(team.id);
    const before = await readProject(project.id);

    expect((await update(actor.headers, project.id, { name: "X" })).status).toBe(403);
    expect((await update(actor.headers, project.id, { archived: true })).status).toBe(403);
    expect(await readProject(project.id)).toEqual(before);
  });
});

describe("updating a project", () => {
  it("returns 422 for a project id that is not a UUID", async () => {
    const { admin } = await setup();
    const res = await update(admin.headers, "not-a-uuid", { name: "X" });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path: "id" }]);
  });

  it.each([
    ["an empty body", {}],
    ["a body with only fields it does not take", { id: UNKNOWN_ID }],
  ])("rejects %s with 422", async (_label, body) => {
    const { admin, team } = await setup();
    const project = await insertProject(team.id);
    expect((await update(admin.headers, project.id, body)).status).toBe(422);
  });

  it("leaves the other fields unchanged", async () => {
    const { admin, team, dev } = await setup();
    const { id } = await insertProject(team.id, dev.id);
    const before = await readProject(id);
    const res = await update(admin.headers, id, { name: "Renamed" });
    expect(res.status).toBe(200);
    expect(await readProject(id)).toEqual({ ...before, name: "Renamed", updatedAt: expect.any(Date) });
  });

  it("moves a project to another team", async () => {
    const { admin, team } = await setup();
    const other = await insertTeam("Media");
    const project = await insertProject(team.id);
    const res = await update(admin.headers, project.id, { teamId: other.id });
    expect(res.status).toBe(200);
    expect(res.body.project.teamId).toBe(other.id);
  });

  it("rejects an unknown teamId on update with 422", async () => {
    const { admin, team } = await setup();
    const project = await insertProject(team.id);
    const res = await update(admin.headers, project.id, { teamId: UNKNOWN_ID });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([{ path: "teamId", message: "Team not found" }]);
    expect((await readProject(project.id)).teamId).toBe(team.id);
  });

  it.each([
    ["a text archived flag", "true"],
    ["a null archived flag", null],
  ])("rejects %s with 422", async (_label, archived) => {
    const { admin, team } = await setup();
    const project = await insertProject(team.id);
    expect((await update(admin.headers, project.id, { archived })).status).toBe(422);
    expect((await readProject(project.id)).archivedAt).toBeNull();
  });
});

describe("project team rules", () => {
  it("rejects a create without a teamId with 422", async () => {
    const { admin } = await setup();
    const res = await create(admin.headers, { name: "X", clientName: "Y" });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path: "teamId" }]);
  });

  it("rejects a null teamId with 422 on create and update", async () => {
    const { admin, team } = await setup();
    const created = await create(admin.headers, { name: "X", clientName: "Y", teamId: null });
    expect(created.status).toBe(422);
    expect(created.body.error.details.issues).toMatchObject([{ path: "teamId" }]);
    expect(await storedProjects()).toEqual([]);

    const project = await insertProject(team.id);
    const updated = await update(admin.headers, project.id, { teamId: null });
    expect(updated.status).toBe(422);
    expect(updated.body.error.details.issues).toMatchObject([{ path: "teamId" }]);
    expect((await readProject(project.id)).teamId).toBe(team.id);
  });

  it("rejects a teamId that is not a UUID with 422", async () => {
    const { admin } = await setup();
    const res = await create(admin.headers, { name: "X", clientName: "Y", teamId: "dev" });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path: "teamId" }]);
  });
});

describe("default assignee rules", () => {
  const INACTIVE = [{ path: "defaultAssigneeId", message: "Default assignee must be an active user" }];

  it("accepts an active user from another team or none", async () => {
    const { admin, team } = await setup();
    const other = await insertTeam("Media");
    const outsider = await createUser({ role: "member", teamId: other.id });
    const teamless = await createUser({ role: "front_desk" });

    const created = await create(admin.headers, {
      name: "X",
      clientName: "Y",
      teamId: team.id,
      defaultAssigneeId: outsider.id,
    });
    expect(created.status).toBe(201);
    const updated = await update(admin.headers, created.body.project.id, { defaultAssigneeId: teamless.id });
    expect(updated.status).toBe(200);
    expect(updated.body.project.defaultAssigneeId).toBe(teamless.id);
  });

  it("stores null when the default assignee is left out, and keeps it on update", async () => {
    const { admin, team, dev } = await setup();
    const created = await create(admin.headers, { name: "X", clientName: "Y", teamId: team.id });
    expect(created.status).toBe(201);
    expect(created.body.project.defaultAssigneeId).toBeNull();

    const id = created.body.project.id;
    await update(admin.headers, id, { defaultAssigneeId: dev.id });
    await update(admin.headers, id, { name: "Renamed" });
    expect((await readProject(id)).defaultAssigneeId).toBe(dev.id);
  });

  it("lets an admin clear the default assignee", async () => {
    const { admin, team, dev } = await setup();
    const project = await insertProject(team.id, dev.id);
    const res = await update(admin.headers, project.id, { defaultAssigneeId: null });
    expect(res.status).toBe(200);
    expect((await readProject(project.id)).defaultAssigneeId).toBeNull();
  });

  it("can still rename and archive a project whose assignee was deactivated", async () => {
    const { admin, team, dev } = await setup();
    const project = await insertProject(team.id, dev.id);
    await updateUser(admin.user, dev.id, { active: false });

    const renamed = await update(admin.headers, project.id, { name: "Renamed" });
    expect(renamed.status).toBe(200);
    const archived = await update(admin.headers, project.id, { archived: true });
    expect(archived.status).toBe(200);
    expect(await readProject(project.id)).toMatchObject({ name: "Renamed", defaultAssigneeId: dev.id });
  });

  it("rejects a deactivated user as the new default assignee", async () => {
    const { admin, team, dev } = await setup();
    const project = await insertProject(team.id, dev.id);
    await updateUser(admin.user, dev.id, { active: false });

    const res = await update(admin.headers, project.id, { defaultAssigneeId: dev.id });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual(INACTIVE);
  });

  it("rejects an unknown default assignee with 422", async () => {
    const { admin, team, dev } = await setup();
    const body = { name: "X", clientName: "Y", teamId: team.id, defaultAssigneeId: UNKNOWN_ID };
    const created = await create(admin.headers, body);
    expect(created.status).toBe(422);
    expect(created.body.error.details.issues).toEqual(INACTIVE);
    expect(await storedProjects()).toEqual([]);

    const project = await insertProject(team.id, dev.id);
    const updated = await update(admin.headers, project.id, { defaultAssigneeId: UNKNOWN_ID });
    expect(updated.status).toBe(422);
    expect(updated.body.error.details.issues).toEqual(INACTIVE);
    expect((await readProject(project.id)).defaultAssigneeId).toBe(dev.id);
  });

  it("rejects a default assignee that is not a UUID with 422", async () => {
    const { admin, team } = await setup();
    const res = await create(admin.headers, { name: "X", clientName: "Y", teamId: team.id, defaultAssigneeId: "dev" });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path: "defaultAssigneeId" }]);
  });
});

describe("archive dates", () => {
  const LONG_AGO = new Date("2020-01-02T03:04:05.000Z");

  async function archivedLongAgo() {
    const { admin, team } = await setup();
    const project = await insertProject(team.id);
    await db.update(projects).set({ archivedAt: LONG_AGO }).where(eq(projects.id, project.id));
    return { admin, id: project.id };
  }

  it("keeps the first archive date when archived again", async () => {
    const { admin, id } = await archivedLongAgo();
    const res = await update(admin.headers, id, { archived: true });
    expect(res.status).toBe(200);
    expect(res.body.project.archivedAt).toBe(LONG_AGO.toISOString());
    expect((await readProject(id)).archivedAt).toEqual(LONG_AGO);
  });

  it("sets a new date when archived again after a restore", async () => {
    const { admin, id } = await archivedLongAgo();
    await update(admin.headers, id, { archived: false });
    const res = await update(admin.headers, id, { archived: true });
    expect(new Date(res.body.project.archivedAt).getTime()).toBeGreaterThan(LONG_AGO.getTime());
  });

  it("gives simultaneous archive requests one date", async () => {
    const { admin, team } = await setup();
    const project = await insertProject(team.id);
    const archive = () => updateProject(admin.user, project.id, { archived: true });

    // Holding the row lock keeps both requests in flight together. The pause gives them different
    // clock readings, so two requests that each write their own date cannot agree by chance.
    const requests = await db.transaction(async (tx) => {
      await tx.select().from(projects).where(eq(projects.id, project.id)).for("update");
      const first = archive();
      await new Promise((resolve) => setTimeout(resolve, 20));
      const second = archive();
      await waitForBlocked(2);
      return [first, second];
    });

    const results = await Promise.all(requests);
    const stored = (await readProject(project.id)).archivedAt;
    expect(stored).not.toBeNull();
    expect(results.map((r) => r.archivedAt)).toEqual([stored, stored]);
  });
});

describe("GET /api/v1/projects", () => {
  it("sorts the list by client name, then project name", async () => {
    const { admin, team } = await setup();
    for (const [clientName, name] of [
      ["Beta", "Alpha site"],
      ["Acme", "Web"],
      ["Acme", "App"],
    ]) {
      await insertProject(team.id, null, { name, clientName });
    }

    const res = await call(GET, { path: "/api/v1/projects?includeArchived=false", headers: admin.headers });

    expect(res.body.projects.map((p: { clientName: string; name: string }) => [p.clientName, p.name])).toEqual([
      ["Acme", "App"],
      ["Acme", "Web"],
      ["Beta", "Alpha site"],
    ]);
  });

  it("sorts without regard to case, and equal names always the same way", async () => {
    const { admin, team } = await setup();
    const add = (clientName: string, name: string) => insertProject(team.id, null, { name, clientName });
    await add("beta", "site");
    await add("Émile", "site");
    await add("Acme", "web");
    await add("acme", "App");
    const same = [];
    for (let i = 0; i < 6; i++) same.push(await add("Acme", i % 2 ? "Blog" : "blog"));

    const { body } = await call(GET, { headers: admin.headers });

    const listed = body.projects as { id: string; clientName: string; name: string }[];
    const label = (p: { clientName: string; name: string }) => `${p.clientName} ${p.name}`;
    expect(label(listed[0])).toBe("acme App");
    expect(listed.slice(1, 7).map((p) => p.id)).toEqual(same.map((p) => p.id).sort());
    expect(listed.slice(7).map(label)).toEqual(["Acme web", "beta site", "Émile site"]);
  });

  it("returns both active and archived projects with includeArchived=true", async () => {
    const { admin, team } = await setup();
    const active = await insertProject(team.id);
    const archived = await insertProject(team.id);
    await db.update(projects).set({ archivedAt: new Date() }).where(eq(projects.id, archived.id));

    const all = await call(GET, { path: "/api/v1/projects?includeArchived=true", headers: admin.headers });
    const ids = all.body.projects.map((p: { id: string }) => p.id);
    expect(ids).toHaveLength(2);
    expect(ids).toEqual(expect.arrayContaining([active.id, archived.id]));

    const visible = await call(GET, { headers: admin.headers });
    expect(visible.body.projects.map((p: { id: string }) => p.id)).toEqual([active.id]);
  });

  it("rejects an includeArchived value other than true or false", async () => {
    const { admin } = await setup();
    const res = await call(GET, { path: "/api/v1/projects?includeArchived=yes", headers: admin.headers });
    expect(res.status).toBe(422);
  });
});

describe.each([
  ["name", "POST"],
  ["name", "PATCH"],
  ["clientName", "POST"],
  ["clientName", "PATCH"],
] as const)("project name rules for %s on %s", (field, method) => {
  /** Sends `value` for `field`, on a new project or on one whose fields start with "Original". */
  async function send(value: unknown) {
    const { admin, team } = await setup();
    if (method === "POST") {
      // `undefined` leaves the key out of the JSON, which is the "missing" case.
      return create(admin.headers, { name: "Shop", clientName: "Acme", teamId: team.id, [field]: value });
    }
    const project = await insertProject(team.id);
    return update(admin.headers, project.id, { [field]: value });
  }

  const storedValues = async () => (await storedProjects()).map((p) => p[field]);
  const unchanged = () => (method === "POST" ? [] : [field === "name" ? "Original" : "Original client"]);

  it.each([
    ["a plain name", "Shop app", "Shop app"],
    ["surrounding spaces, stored trimmed", "  Acme  ", "Acme"],
    ["100 characters", "a".repeat(100), "a".repeat(100)],
    ["100 characters inside spaces", `  ${"a".repeat(100)}  `, "a".repeat(100)],
    ["punctuation", "R&D / Web", "R&D / Web"],
    ["Nepali text", "पसल", "पसल"],
    ["a zero-width joiner", "क्\u200dष", "क्\u200dष"],
  ])("accepts %s", async (_label, value, stored) => {
    const res = await send(value);
    expect(res.status).toBe(method === "POST" ? 201 : 200);
    expect(res.body.project[field]).toBe(stored);
    expect(await storedValues()).toEqual([stored]);
  });

  const required = "Enter a name";
  const tooLong = "Use 100 characters or fewer";
  const control = "Remove line breaks, tabs and other control characters";
  const noLetter = "Include at least one letter or number";

  // A PATCH without the field leaves it unchanged, so "missing" is a rule of POST only.
  const missing = method === "POST" ? [["a missing name", undefined, required] as const] : [];

  it.each([
    ...missing,
    ["a null name", null, required],
    ["a numeric name", 5, required],
    ["an empty name", "", required],
    ["a blank name", "   ", required],
    ["101 characters", "a".repeat(101), tooLong],
    ["a NUL inside the name", "Ac\u0000me", control],
    ["a newline inside the name", "Ac\nme", control],
    ["a tab inside the name", "Ac\tme", control],
    ["a line separator inside the name", "Ac\u2028me", control],
    ["a paragraph separator inside the name", "Ac\u2029me", control],
    ["a right-to-left override inside the name", "Ac\u202eme", control],
    ["a bidi isolate inside the name", "Ac\u2066me", control],
    ["a right-to-left mark inside the name", "Ac\u200fme", control],
    ["punctuation only", "---", noLetter],
    ["a zero-width space only", "\u200b", noLetter],
  ] as const)("rejects %s with 422", async (_label, value, message) => {
    const res = await send(value);
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([{ path: field, message }]);
    expect(await storedValues()).toEqual(unchanged());
  });
});

it("deleting a user leaves their projects without a default assignee", async () => {
  const { team, dev } = await setup();
  const project = await insertProject(team.id, dev.id);

  await db.delete(user).where(eq(user.id, dev.id));

  expect(await readProject(project.id)).toMatchObject({ teamId: team.id, defaultAssigneeId: null });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:integration tests/integration/projects.test.ts`
Expected: FAIL — cannot resolve `@/app/api/v1/projects/route`.

- [ ] **Step 3: Implement `src/server/projects/schemas.ts`**

```ts
import { singleLineName } from "@/lib/single-line-name";
import { idSchema } from "@/server/http/id-schema";
import { z } from "@/server/http/zod";

export const projectSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    clientName: z.string(),
    teamId: z.uuid(),
    defaultAssigneeId: z.uuid().nullable(),
    archivedAt: z.iso.datetime().nullable(),
  })
  .openapi("Project");

export const projectIdParams = z.object({ id: idSchema });

export const listProjectsQuery = z.object({
  includeArchived: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

export const createProjectBody = z
  .object({
    name: singleLineName(100),
    clientName: singleLineName(100),
    teamId: idSchema,
    defaultAssigneeId: idSchema.nullable().default(null),
  })
  .openapi("CreateProject");

export const updateProjectBody = z
  .object({
    name: singleLineName(100).optional(),
    clientName: singleLineName(100).optional(),
    teamId: idSchema.optional(),
    defaultAssigneeId: idSchema.nullable().optional(),
    archived: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Send at least one field")
  .openapi("UpdateProject");
```

- [ ] **Step 4: Implement `src/server/projects/service.ts`**

```ts
import { eq, isNull, sql } from "drizzle-orm";
import { byName } from "@/db/by-name";
import { type Tx, db } from "@/db/client";
import { projects, user } from "@/db/schema";
import { assertStillActiveAdmin } from "@/server/auth/active-admin";
import { ApiError } from "@/server/http/errors";
import type { Actor } from "@/server/permissions/permissions";
import { assertTeamExists } from "@/server/teams/service";

const projectColumns = {
  id: projects.id,
  name: projects.name,
  clientName: projects.clientName,
  teamId: projects.teamId,
  defaultAssigneeId: projects.defaultAssigneeId,
  archivedAt: projects.archivedAt,
};

async function assertActiveUser(tx: Tx, userId: string): Promise<void> {
  const [row] = await tx.select({ active: user.active }).from(user).where(eq(user.id, userId));
  if (!row?.active) {
    throw new ApiError("VALIDATION_FAILED", "Some fields are invalid", {
      issues: [{ path: "defaultAssigneeId", message: "Default assignee must be an active user" }],
    });
  }
}

export async function listProjects({ includeArchived }: { includeArchived: boolean }) {
  const query = db
    .select(projectColumns)
    .from(projects)
    .orderBy(byName(projects.clientName), byName(projects.name), projects.id);
  return includeArchived ? query : query.where(isNull(projects.archivedAt));
}

export async function createProject(
  actor: Actor,
  input: { name: string; clientName: string; teamId: string; defaultAssigneeId: string | null },
) {
  return db.transaction(async (tx) => {
    await assertStillActiveAdmin(tx, actor.id);
    await assertTeamExists(input.teamId, tx);
    if (input.defaultAssigneeId) await assertActiveUser(tx, input.defaultAssigneeId);
    const [project] = await tx.insert(projects).values(input).returning(projectColumns);
    return project;
  });
}

export async function updateProject(
  actor: Actor,
  id: string,
  patch: {
    name?: string;
    clientName?: string;
    teamId?: string;
    defaultAssigneeId?: string | null;
    archived?: boolean;
  },
) {
  const { archived, ...fields } = patch;
  // Decided inside the UPDATE, so that archiving again keeps the first date even when two
  // requests arrive at the same moment.
  const archivedAt = archived ? sql`coalesce(${projects.archivedAt}, now())` : null;
  const values = { ...fields, ...(archived === undefined ? {} : { archivedAt }) };
  return db.transaction(async (tx) => {
    await assertStillActiveAdmin(tx, actor.id);
    if (fields.teamId) await assertTeamExists(fields.teamId, tx);
    if (fields.defaultAssigneeId) await assertActiveUser(tx, fields.defaultAssigneeId);
    const [project] = await tx.update(projects).set(values).where(eq(projects.id, id)).returning(projectColumns);
    if (!project) throw new ApiError("NOT_FOUND", "Project not found");
    return project;
  });
}
```

- [ ] **Step 5: Implement `src/app/api/v1/projects/route.ts`**

```ts
import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";
import { createProjectBody, listProjectsQuery } from "@/server/projects/schemas";
import { createProject, listProjects } from "@/server/projects/service";

export const GET = handler({ query: listProjectsQuery }, async ({ user, query }) => {
  assertCan(user, "projects.view");
  return json({ projects: await listProjects({ includeArchived: query.includeArchived }) });
});

export const POST = handler({ body: createProjectBody }, async ({ user, body }) => {
  assertCan(user, "projects.manage");
  return json({ project: await createProject(user, body) }, 201);
});
```

- [ ] **Step 6: Implement `src/app/api/v1/projects/[id]/route.ts`**

```ts
import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";
import { projectIdParams, updateProjectBody } from "@/server/projects/schemas";
import { updateProject } from "@/server/projects/service";

export const PATCH = handler({ params: projectIdParams, body: updateProjectBody }, async ({ user, params, body }) => {
  assertCan(user, "projects.manage");
  return json({ project: await updateProject(user, params.id, body) });
});
```

- [ ] **Step 7: Run it to verify it passes**

Run: `pnpm test:integration tests/integration/projects.test.ts`
Expected: 126 passed.

- [ ] **Step 8: Commit**

```bash
git add src/server/projects/ src/app/api/v1/projects/ tests/integration/projects.test.ts
git commit -m 'feat(projects): client projects with team and default assignee'
```

---

### Task 13: Invites API

**Files:**
- Create: `src/server/invites/token.ts`, `src/server/invites/schemas.ts`, `src/server/invites/service.ts`, `src/server/invites/accept-limiter.ts`, `src/app/api/v1/invites/route.ts`, `src/app/api/v1/invites/[id]/route.ts`, `src/app/api/v1/invites/accept/route.ts`
- Modify: `src/server/http/errors.ts`, `src/server/users/service.ts`
- Test: `tests/unit/invites/token.test.ts`, `tests/integration/{invites,invite-queue,error-summary,removed-admin,pool}.test.ts`, `tests/unit/http/errors.test.ts`

The validation rules are in the "Invites" table of the spec.

- [ ] **Step 1: Write the failing test `tests/unit/invites/token.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { generateInviteToken, hashInviteToken } from "@/server/invites/token";

describe("invite tokens", () => {
  it("generates long, URL-safe, unique tokens", () => {
    const a = generateInviteToken();
    const b = generateInviteToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it("hashes deterministically to hex SHA-256, never returning the token", () => {
    const token = generateInviteToken();
    const hash = hashInviteToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInviteToken(token)).toBe(hash);
    expect(hash).not.toContain(token);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:unit tests/unit/invites/token.test.ts`
Expected: FAIL — cannot resolve `@/server/invites/token`.

- [ ] **Step 3: Implement `src/server/invites/token.ts`**

```ts
import { createHash, randomBytes } from "node:crypto";

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** 32 random bytes → 43-character base64url string. Only its hash is stored. */
export function generateInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
```

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm test:unit tests/unit/invites/token.test.ts`
Expected: 2 passed.

- [ ] **Step 5: Stop unexpected errors logging query values**

A `DrizzleQueryError` lists the query parameters (token and password hashes, addresses) in its message, so logging the error, or even its message, would print them. Add this case to `tests/unit/http/errors.test.ts` (and import `DrizzleQueryError` from `drizzle-orm`), see it fail, then change `errors.ts` to log `errorSummary(err)` (Task 7).

```ts
  it("logs a database error without its query parameters", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const cause = Object.assign(new Error("connection lost"), { code: "08006" });
    errorResponse(new DrizzleQueryError("insert into t values ($1)", ["secret-hash"], cause));
    expect(spy.mock.calls).toEqual([
      ["request failed", { message: "connection lost", code: "08006", stack: cause.stack }],
    ]);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("secret-hash");
    spy.mockRestore();
  });
```

`src/server/http/errors.ts`:

```ts
import { errorSummary } from "@/server/jobs/error-summary";

export const errorCodes = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION_FAILED",
  "CONFLICT",
  "RATE_LIMITED",
  "PAYLOAD_TOO_LARGE",
  "INTERNAL",
] as const;
export type ErrorCode = (typeof errorCodes)[number];

export const statusByCode: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 422,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  INTERNAL: 500,
};

export class ApiError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }

  get status(): number {
    return statusByCode[this.code];
  }
}

export function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) {
    return Response.json(
      { error: { code: err.code, message: err.message, details: err.details } },
      { status: err.status },
    );
  }
  // Only the summary: a database or queue error can carry hashes, addresses and invite links.
  console.error("request failed", errorSummary(err));
  return Response.json(
    { error: { code: "INTERNAL", message: "Something went wrong", details: {} } },
    { status: 500 },
  );
}
```

Commit: `fix(api): log unexpected errors without query values`

- [ ] **Step 6: Write the failing test `tests/integration/invites.test.ts`**

The tests that force two requests to overlap hold a row lock, or an uncommitted row, and wait until the database reports the requests as blocked.

```ts
import { eq, sql } from "drizzle-orm";
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { account, invites, session, user } from "@/db/schema";
import type { Role } from "@/lib/roles";
import type { EmailMessage } from "@/server/email/templates";
import { inviteSchema } from "@/server/invites/schemas";
import { hashInviteToken } from "@/server/invites/token";
import { updateUser } from "@/server/users/service";
import { insertTeam, waitForBlocked } from "./helpers/db";
import { call } from "./helpers/http";
import { createUser, loginAs, signIn } from "./helpers/users";

vi.mock("@/server/jobs/queue", () => ({ enqueueEmail: vi.fn() }));
const { enqueueEmail } = await import("@/server/jobs/queue");
const { GET, POST } = await import("@/app/api/v1/invites/route");
const { DELETE } = await import("@/app/api/v1/invites/[id]/route");
const { POST: ACCEPT } = await import("@/app/api/v1/invites/accept/route");
const { acceptLimiter } = await import("@/server/invites/accept-limiter");
const { GET: getMe } = await import("@/app/api/v1/me/route");

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const PASSWORD = "a-strong-password";

type Headers = Record<string, string>;

const invite = (headers: Headers, body: unknown) => call(POST, { method: "POST", headers, body });
const list = (headers: Headers) => call(GET, { headers });
const revoke = (headers: Headers, id: string) => call(DELETE, { method: "DELETE", headers, params: { id } });
const accept = (body: unknown, headers: Headers = {}) => call(ACCEPT, { method: "POST", headers, body });
const acceptWith = (token: string, extra: Record<string, unknown> = {}) =>
  accept({ token, name: "A", password: PASSWORD, ...extra });

const storedInvites = () => db.select().from(invites);
const usersWithEmail = (email: string) => db.select().from(user).where(eq(user.email, email));
const accountsOf = (userId: string) => db.select().from(account).where(eq(account.userId, userId));

function queuedEmails(): EmailMessage[] {
  return vi.mocked(enqueueEmail).mock.calls.map(([message]) => message);
}

function tokenIn(message: EmailMessage | undefined): string {
  const token = message?.text.match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
  if (!token) throw new Error(`no invite link in: ${message?.text}`);
  return token;
}

const lastInviteToken = () => tokenIn(queuedEmails().at(-1));

/** An admin and one invite they have sent. */
async function pendingInvite(overrides: { email?: string; role?: Role; teamId?: string | null } = {}) {
  const admin = await loginAs("admin");
  const body = { email: "a@x.com", role: "front_desk", ...overrides };
  const created = await invite(admin.headers, body);
  expect(created.status).toBe(201);
  return { admin, body, id: created.body.invite.id as string, token: lastInviteToken() };
}

const expire = (id: string) =>
  db.update(invites).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(invites.id, id));

beforeEach(() => {
  vi.mocked(enqueueEmail).mockReset();
  acceptLimiter.reset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("invites API", () => {
  it("admin invites a member, who accepts and can log in with the right role and team", async () => {
    const admin = await loginAs("admin", { name: "Boss" });
    const team = await insertTeam("Development");

    const created = await invite(admin.headers, { email: "New.Dev@Example.com", role: "member", teamId: team.id });
    expect(created.status).toBe(201);
    expect(created.body.invite).toMatchObject({ email: "new.dev@example.com", role: "member", teamId: team.id });
    expect(JSON.stringify(created.body)).not.toMatch(/token/i);

    const [message] = queuedEmails();
    expect(message.to).toBe("new.dev@example.com");
    expect(message.text).toContain("Boss");
    expect(message.text).toContain("http://localhost:3000/invite/");

    const accepted = await accept({ token: lastInviteToken(), name: "New Dev", password: PASSWORD });
    expect(accepted.status).toBe(201);
    expect(accepted.body.user).toEqual({ id: expect.any(String), email: "new.dev@example.com", name: "New Dev" });

    const session = await signIn("new.dev@example.com", PASSWORD);
    const me = await call(getMe, { headers: { cookie: session.cookie } });
    expect(me.body.user).toMatchObject({ role: "member", teamId: team.id });
  });

  it("lists pending invites for admins", async () => {
    const { admin } = await pendingInvite();
    const res = await list(admin.headers);
    expect(res.status).toBe(200);
    expect(res.body.invites).toHaveLength(1);
    expect(res.body.invites[0]).toMatchObject({ email: "a@x.com", expired: false });
  });

  it("lists pending invites, newest first", async () => {
    const { admin } = await pendingInvite({ email: "first@x.com" });
    await invite(admin.headers, { email: "second@x.com", role: "front_desk" });
    const res = await list(admin.headers);
    expect(res.body.invites.map((i: { email: string }) => i.email)).toEqual(["second@x.com", "first@x.com"]);
  });

  it("does not list accepted invites", async () => {
    const { admin, token } = await pendingInvite();
    expect((await acceptWith(token)).status).toBe(201);
    expect((await list(admin.headers)).body.invites).toEqual([]);
  });

  it("stores only the token hash, with an expiry 7 days ahead", async () => {
    const before = Date.now();
    const { token } = await pendingInvite();
    const [row] = await storedInvites();
    expect(row.tokenHash).toBe(hashInviteToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    const week = 7 * 24 * 60 * 60 * 1000;
    expect(row.expiresAt.getTime()).toBeGreaterThanOrEqual(before + week);
    expect(row.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + week);
  });

  it("re-inviting replaces the old invite so its link stops working", async () => {
    const { admin, body, token } = await pendingInvite();
    expect((await invite(admin.headers, body)).status).toBe(201);
    expect((await acceptWith(token)).status).toBe(404);
    expect(await storedInvites()).toHaveLength(1);
    expect((await acceptWith(lastInviteToken())).status).toBe(201);
  });

  it("an invite link works only once", async () => {
    const { token } = await pendingInvite();
    expect((await acceptWith(token)).status).toBe(201);
    expect((await acceptWith(token)).status).toBe(404);
  });
});

describe("invites API access", () => {
  it.each(["GET", "POST", "DELETE"])("requires a session", async (method) => {
    const { id } = await pendingInvite();
    const res =
      method === "GET"
        ? await list({})
        : method === "POST"
          ? await invite({}, { email: "b@x.com", role: "front_desk" })
          : await revoke({}, id);
    expect(res.status).toBe(401);
    expect((await storedInvites()).map((i) => i.id)).toEqual([id]);
  });

  it.each(["team_lead", "member", "front_desk"] as const)("forbids a %s from managing invites", async (role) => {
    const { id } = await pendingInvite();
    const actor = await loginAs(role);
    const before = await storedInvites();
    vi.mocked(enqueueEmail).mockClear();

    expect((await list(actor.headers)).status).toBe(403);
    expect((await invite(actor.headers, { email: "b@x.com", role: "front_desk" })).status).toBe(403);
    expect((await invite(actor.headers, { email: "a@x.com", role: "admin" })).status).toBe(403);
    expect((await revoke(actor.headers, id)).status).toBe(403);
    expect(await storedInvites()).toEqual(before);
    expect(queuedEmails()).toEqual([]);
  });
});

describe("invite rules", () => {
  /** A 64-character local part and labels of at most 63, `length` characters in all. */
  const emailOfLength = (length: number) =>
    `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(length - 197)}.com`;

  async function send(body: Record<string, unknown>) {
    const admin = await loginAs("admin");
    return invite(admin.headers, { email: "a@x.com", role: "front_desk", ...body });
  }

  async function expectRejected(res: Awaited<ReturnType<typeof send>>, path: string) {
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path }]);
    expect(await storedInvites()).toEqual([]);
    expect(queuedEmails()).toEqual([]);
  }

  it("accepts an email of 254 characters", async () => {
    const email = emailOfLength(254);
    expect(email).toHaveLength(254);
    expect((await send({ email })).status).toBe(201);
  });

  // `undefined` leaves the key out of the JSON, which is the "missing" case.
  it.each([
    ["a missing email", "email", undefined],
    ["a null email", "email", null],
    ["an email without a domain", "email", "sita"],
    ["an email with surrounding spaces", "email", " a@x.com "],
    ["an email of 255 characters", "email", emailOfLength(255)],
    ["an unknown role", "role", "owner"],
    ["a null role", "role", null],
    ["a missing role", "role", undefined],
    ["a teamId that is not a UUID", "teamId", "dev"],
    ["an unknown teamId", "teamId", UNKNOWN_ID],
  ])("rejects %s with 422", async (_label, path, value) => {
    await expectRejected(await send({ [path]: value }), path);
  });

  it.each(["team_lead", "member"] as const)("rejects a %s without a team with 422", async (role) => {
    await expectRejected(await send({ role, teamId: null }), "teamId");
    await expectRejected(await send({ role }), "teamId");
  });

  it.each(["admin", "front_desk"] as const)("accepts the role %s with or without a team", async (role) => {
    const admin = await loginAs("admin");
    const team = await insertTeam("Development");
    const without = await invite(admin.headers, { email: "a@x.com", role, teamId: null });
    expect(without.status).toBe(201);
    expect(without.body.invite.teamId).toBeNull();
    const within = await invite(admin.headers, { email: "b@x.com", role, teamId: team.id });
    expect(within.status).toBe(201);
    expect(within.body.invite.teamId).toBe(team.id);
  });

  it("refuses to invite an email that already has an account", async () => {
    const existing = await createUser({ email: "taken@x.com" });
    const res = await send({ email: existing.email });
    expect(res.status).toBe(409);
    expect(await storedInvites()).toEqual([]);
  });

  it.each(["an active", "a deactivated"])("refuses an email that differs only in case from %s account", async (state) => {
    const admin = await loginAs("admin");
    const existing = await createUser({ email: "taken@x.com", role: "front_desk" });
    if (state === "a deactivated") await updateUser(admin.user, existing.id, { active: false });

    const res = await invite(admin.headers, { email: "Taken@X.com", role: "front_desk" });
    expect(res.status).toBe(409);
    expect(await storedInvites()).toEqual([]);
  });
});

describe("expired and revoked invites", () => {
  it("rejects an expired invite", async () => {
    const { id, token } = await pendingInvite();
    await expire(id);
    expect((await acceptWith(token)).status).toBe(404);
    expect(await usersWithEmail("a@x.com")).toEqual([]);
  });

  it("lists an expired invite as expired", async () => {
    const { admin, id } = await pendingInvite();
    await expire(id);
    expect((await list(admin.headers)).body.invites).toMatchObject([{ id, expired: true }]);
  });

  it("lets an expired invite be replaced", async () => {
    const { admin, body, id } = await pendingInvite();
    await expire(id);
    expect((await invite(admin.headers, body)).status).toBe(201);
    expect((await list(admin.headers)).body.invites).toMatchObject([{ expired: false }]);
    expect((await acceptWith(lastInviteToken())).status).toBe(201);
  });

  it("lets an expired invite be revoked", async () => {
    const { admin, id } = await pendingInvite();
    await expire(id);
    expect((await revoke(admin.headers, id)).status).toBe(204);
    expect(await storedInvites()).toEqual([]);
  });

  it("revoking an invite stops its link working", async () => {
    const { admin, id, token } = await pendingInvite();
    expect((await revoke(admin.headers, id)).status).toBe(204);
    expect((await acceptWith(token)).status).toBe(404);
  });

  it("returns 404 when revoking an unknown invite", async () => {
    const { admin } = await pendingInvite();
    expect((await revoke(admin.headers, UNKNOWN_ID)).status).toBe(404);
    expect(await storedInvites()).toHaveLength(1);
  });

  it("returns 404 when revoking an accepted invite", async () => {
    const { admin, id, token } = await pendingInvite();
    await acceptWith(token);
    expect((await revoke(admin.headers, id)).status).toBe(404);
    expect(await storedInvites()).toHaveLength(1);
  });

  it("returns 404 when revoking a revoked invite", async () => {
    const { admin, id } = await pendingInvite();
    await revoke(admin.headers, id);
    expect((await revoke(admin.headers, id)).status).toBe(404);
  });

  it("returns 422 for an invite id that is not a UUID", async () => {
    const { admin } = await pendingInvite();
    const res = await revoke(admin.headers, "not-a-uuid");
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path: "id" }]);
  });
});

describe("accept field rules", () => {
  async function expectRejected(field: string, value: unknown) {
    const { token } = await pendingInvite();
    const res = await acceptWith(token, { [field]: value });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path: field }]);
    expect(await usersWithEmail("a@x.com")).toEqual([]);
    expect((await storedInvites())[0].acceptedAt).toBeNull();
  }

  it.each([
    ["a missing token", undefined],
    ["a numeric token", 5],
    ["a token of 19 characters", "x".repeat(19)],
    ["a token of 201 characters", "x".repeat(201)],
  ])("rejects %s with 422", async (_label, value) => {
    await expectRejected("token", value);
  });

  it.each([20, 200])("looks up a token of %i characters", async (length) => {
    expect((await acceptWith("x".repeat(length))).status).toBe(404);
  });

  it.each([
    ["a missing password", undefined],
    ["a numeric password", 1234567890],
    ["a password of 9 characters", "p".repeat(9)],
    ["a password of 129 characters", "p".repeat(129)],
  ])("rejects %s with 422", async (_label, value) => {
    await expectRejected("password", value);
  });

  it.each([10, 128])("accepts a password of %i characters", async (length) => {
    const { token } = await pendingInvite();
    const password = "p".repeat(length);
    expect((await acceptWith(token, { password })).status).toBe(201);
    await expect(signIn("a@x.com", password)).resolves.toBeDefined();
  });

  describe("accept name rules", () => {
    it.each([
      ["80 characters", "a".repeat(80), "a".repeat(80)],
      ["surrounding spaces, stored trimmed", "  Sita  ", "Sita"],
      ["Nepali text", "सीता", "सीता"],
      ["a zero-width joiner", "क्\u200dष", "क्\u200dष"],
    ])("accepts %s", async (_label, name, stored) => {
      const { token } = await pendingInvite();
      const res = await acceptWith(token, { name });
      expect(res.status).toBe(201);
      expect(res.body.user.name).toBe(stored);
      expect((await usersWithEmail("a@x.com"))[0].name).toBe(stored);
    });

    it.each([
      ["a missing name", undefined],
      ["a null name", null],
      ["a numeric name", 5],
      ["an empty name", ""],
      ["a blank name", "   "],
      ["81 characters", "a".repeat(81)],
      ["a NUL inside the name", "Si\u0000ta"],
      ["a newline inside the name", "Si\nta"],
      ["a tab inside the name", "Si\tta"],
      ["a line separator inside the name", "Si\u2028ta"],
      ["a paragraph separator inside the name", "Si\u2029ta"],
      ["a right-to-left override inside the name", "Si\u202eta"],
      ["a bidi isolate inside the name", "Si\u2066ta"],
      ["a right-to-left mark inside the name", "Si\u200fta"],
      ["punctuation only", "---"],
      ["a zero-width space only", "\u200b"],
    ])("rejects %s with 422", async (_label, name) => {
      await expectRejected("name", name);
    });
  });

  it("takes role, team and email from the invite, not the request", async () => {
    const team = await insertTeam("Development");
    const other = await insertTeam("Media");
    const { token } = await pendingInvite({ role: "member", teamId: team.id });
    const res = await acceptWith(token, { role: "admin", teamId: other.id, email: "evil@x.com", active: false });
    expect(res.status).toBe(201);
    expect(await usersWithEmail("evil@x.com")).toEqual([]);
    expect(await usersWithEmail("a@x.com")).toMatchObject([{ role: "member", teamId: team.id, active: true }]);
  });

  it("rate-limits invite acceptance by IP", async () => {
    const body = { token: "x".repeat(43), name: "A", password: PASSWORD };
    const headers = { "x-forwarded-for": "9.9.9.9" };
    for (let i = 0; i < 60; i++) {
      expect((await accept(body, headers)).status).toBe(404);
    }
    expect((await accept(body, headers)).status).toBe(429);
    expect((await accept(body, { "x-forwarded-for": "8.8.8.8" })).status).toBe(404);
  });

  it("allows new accepts from the address 15 minutes after the first ones", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const attempt = () =>
      accept({ token: "x".repeat(43), name: "A", password: PASSWORD }, { "x-forwarded-for": "9.9.9.9" });
    for (let i = 0; i < 60; i++) await attempt();

    vi.advanceTimersByTime(15 * 60 * 1000 - 1000);
    expect((await attempt()).status).toBe(429);
    vi.advanceTimersByTime(1000);
    expect((await attempt()).status).toBe(404);
  });

  it("does not count invalid or oversized requests towards the accept limit", async () => {
    const body = { token: "x".repeat(43), name: "A", password: PASSWORD };
    const headers = { "x-forwarded-for": "9.9.9.9" };
    for (let i = 0; i < 61; i++) {
      expect((await accept({ ...body, password: "short" }, headers)).status).toBe(422);
      expect((await accept({ ...body, name: "A".repeat(64 * 1024) }, headers)).status).toBe(413);
    }
    expect((await accept(body, headers)).status).toBe(404);
  });
});

describe("an account that already exists at acceptance", () => {
  it("refuses with 409 and changes nothing when the account appeared after the invite", async () => {
    const team = await insertTeam("Development");
    const other = await insertTeam("Media");
    const { token } = await pendingInvite({ role: "admin", teamId: team.id });
    const existing = await createUser({ email: "a@x.com", role: "member", teamId: other.id });
    const before = { users: await usersWithEmail("a@x.com"), accounts: await accountsOf(existing.id) };

    const res = await acceptWith(token);
    expect(res.status).toBe(409);
    expect({ users: await usersWithEmail("a@x.com"), accounts: await accountsOf(existing.id) }).toEqual(before);
    expect((await storedInvites())[0].acceptedAt).toBeNull();
  });

  it("gives 409 when the account appears while the invite is being accepted", async () => {
    const { token } = await pendingInvite();

    // The uncommitted row is invisible to the accept's lookup, but its insert has to wait for it.
    const request = await db.transaction(async (tx) => {
      await tx.insert(user).values({ name: "Other", email: "a@x.com", role: "member" });
      const pending = acceptWith(token);
      await waitForBlocked(1);
      return { pending };
    });

    expect((await request.pending).status).toBe(409);
    const rows = await usersWithEmail("a@x.com");
    expect(rows).toMatchObject([{ name: "Other", role: "member" }]);
    expect(await accountsOf(rows[0].id)).toEqual([]);
    expect((await storedInvites())[0].acceptedAt).toBeNull();
  });
});

describe("simultaneous requests", () => {
  it("gives one 201 and one 404 for two simultaneous accepts of a token", async () => {
    const { id, token } = await pendingInvite();

    // Holding the row lock keeps both requests in flight together.
    const requests = await db.transaction(async (tx) => {
      await tx.select().from(invites).where(eq(invites.id, id)).for("update");
      const pending = [acceptWith(token), acceptWith(token)];
      await waitForBlocked(2);
      return { pending };
    });

    const results = await Promise.all(requests.pending);
    expect(results.map((r) => r.status).sort()).toEqual([201, 404]);
    const rows = await usersWithEmail("a@x.com");
    expect(rows).toHaveLength(1);
    expect(await accountsOf(rows[0].id)).toHaveLength(1);
  });

  /** One invite was stored and emailed; the other request was refused and sent nothing. */
  async function expectOneWinner(results: { status: number; body: { invite?: { id: string } } }[]) {
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const rows = await storedInvites();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(results.find((r) => r.status === 201)?.body.invite?.id);
    expect(queuedEmails().map((m) => hashInviteToken(tokenIn(m)))).toEqual([rows[0].tokenHash]);
  }

  it("keeps one pending invite when two requests replace it at the same moment", async () => {
    const { admin, body, id } = await pendingInvite();
    vi.mocked(enqueueEmail).mockClear();

    const requests = await db.transaction(async (tx) => {
      await tx.select().from(invites).where(eq(invites.id, id)).for("update");
      const pending = [invite(admin.headers, body), invite(admin.headers, body)];
      await waitForBlocked(2);
      return { pending };
    });

    await expectOneWinner(await Promise.all(requests.pending));
  });

  it("keeps one pending invite when two first invites arrive at the same moment", async () => {
    const admin = await loginAs("admin");
    const body = { email: "a@x.com", role: "front_desk" };
    const rollback = new Error("rollback");
    let pending: ReturnType<typeof invite>[] = [];

    // An uncommitted invite for the same email holds both inserts back until it is rolled back.
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(invites).values({
          email: body.email,
          role: "front_desk",
          tokenHash: "holder",
          expiresAt: new Date(Date.now() + 60_000),
          invitedBy: admin.user.id,
        });
        pending = [invite(admin.headers, body), invite(admin.headers, body)];
        await waitForBlocked(2);
        throw rollback;
      }),
    ).rejects.toBe(rollback);

    await expectOneWinner(await Promise.all(pending));
  });
});

describe("inviting an email again", () => {
  it("gives 409 when the earlier invite is accepted while the new one is being sent", async () => {
    const { admin, id, token } = await pendingInvite({ role: "admin" });
    vi.mocked(enqueueEmail).mockClear();
    const rollback = new Error("rollback");
    let accepting!: ReturnType<typeof accept>;
    let inviting!: ReturnType<typeof invite>;

    // An uncommitted user with the same email stops the accept after it has claimed the invite.
    // The new invite has found no account by then, and waits for that claim.
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(user).values({ name: "Holder", email: "a@x.com" });
        accepting = acceptWith(token);
        await waitForBlocked(1);
        inviting = invite(admin.headers, { email: "a@x.com", role: "front_desk" });
        await waitForBlocked(2);
        throw rollback;
      }),
    ).rejects.toBe(rollback);

    expect((await accepting).status).toBe(201);
    expect((await inviting).status).toBe(409);
    expect(await storedInvites()).toMatchObject([{ id, role: "admin", acceptedAt: expect.any(Date) }]);
    expect(queuedEmails()).toEqual([]);
  });

  it("keeps the record of an accepted invite", async () => {
    const { admin, body, id, token } = await pendingInvite();
    await acceptWith(token);
    // The app cannot delete users; this is the only way to make the email free again.
    await db.delete(user).where(eq(user.email, "a@x.com"));

    expect((await invite(admin.headers, body)).status).toBe(201);

    const rows = await storedInvites();
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === id)?.acceptedAt).toBeInstanceOf(Date);
  });
});

describe("a failed accept", () => {
  it("leaves the invite usable after a 422", async () => {
    const { token } = await pendingInvite();
    expect((await acceptWith(token, { password: "short" })).status).toBe(422);
    expect((await acceptWith(token)).status).toBe(201);
  });

  it("leaves the invite usable after a 404", async () => {
    const { token } = await pendingInvite();
    expect((await acceptWith("x".repeat(43))).status).toBe(404);
    expect((await acceptWith(token)).status).toBe(201);
  });

  it("leaves the invite usable after a 409", async () => {
    const { token } = await pendingInvite();
    const existing = await createUser({ email: "a@x.com" });
    expect((await acceptWith(token)).status).toBe(409);
    await db.delete(user).where(eq(user.id, existing.id));
    expect((await acceptWith(token)).status).toBe(201);
  });
});

describe("invite secrets", () => {
  const CONSOLE = ["log", "info", "warn", "error", "debug"] as const;

  /** Captures everything written to the console, formatted as it would be printed. */
  function captureLogs() {
    const spies = CONSOLE.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    return () => spies.flatMap((spy) => spy.mock.calls.map((args) => inspect(args, { depth: 10 }))).join("\n");
  }

  /** Makes every insert into `table` fail inside the database while `run` is running. */
  async function whileInsertsFail(table: "invites" | "accounts", run: () => Promise<void>) {
    await db.execute(sql`create function test_reject_insert() returns trigger language plpgsql
      as $$ begin raise exception 'rejected by test'; end $$`);
    try {
      await db.execute(
        sql.raw(`create trigger test_reject_insert before insert on ${table}
          for each row execute function test_reject_insert()`),
      );
      await run();
    } finally {
      await db.execute(sql`drop function test_reject_insert() cascade`);
    }
  }

  it("returns exactly the invite fields", async () => {
    const admin = await loginAs("admin");
    const created = await invite(admin.headers, { email: "a@x.com", role: "front_desk" });
    const listed = await list(admin.headers);
    const fields = Object.keys(inviteSchema.shape).sort();
    expect(Object.keys(created.body)).toEqual(["invite"]);
    expect(Object.keys(created.body.invite).sort()).toEqual(fields);
    expect(Object.keys(listed.body.invites[0]).sort()).toEqual(fields);
  });

  it("keeps secrets out of responses and logs", async () => {
    const logs = captureLogs();
    const admin = await loginAs("admin");
    const body = { email: "a@x.com", role: "front_desk" };
    const responses = [await invite(admin.headers, body)];
    const token = lastInviteToken();
    responses.push(
      await list(admin.headers),
      await acceptWith(token, { name: "" }),
      await acceptWith(token),
      await acceptWith(token),
      await invite(admin.headers, body),
    );
    expect(responses.map((r) => r.status)).toEqual([201, 200, 422, 201, 404, 409]);

    const written = JSON.stringify(responses.map((r) => r.body)) + logs();
    for (const secret of [token, hashInviteToken(token), "/invite/", PASSWORD]) {
      expect(written).not.toContain(secret);
    }
  });

  it("logs a database error while inviting without the query values", async () => {
    const admin = await loginAs("admin");
    const logs = captureLogs();
    await whileInsertsFail("invites", async () => {
      const res = await invite(admin.headers, { email: "a@x.com", role: "front_desk" });
      expect(res.status).toBe(500);
      expect(JSON.stringify(res.body)).not.toContain("a@x.com");
    });
    expect(logs()).toContain("rejected by test");
    expect(logs()).not.toContain("a@x.com");
    expect(logs()).not.toMatch(/[0-9a-f]{64}/);
  });

  it("logs a database error while accepting without the query values", async () => {
    const { token } = await pendingInvite();
    const logs = captureLogs();
    // The failing insert is the one that carries the password hash.
    await whileInsertsFail("accounts", async () => {
      expect((await acceptWith(token)).status).toBe(500);
    });
    expect(logs()).toContain("rejected by test");
    // Drizzle's message would bring the parameters with it: the address, the name, the hash.
    expect(logs()).not.toContain("Failed query");
    expect(logs()).not.toContain("params:");
    expect(logs()).not.toContain("a@x.com");
    expect(logs()).not.toMatch(/[0-9a-f]{32}:/);
    expect(logs()).not.toContain(PASSWORD);
    expect(logs()).not.toMatch(/[0-9a-f]{64}/);
  });

  it("leaves the invite usable after a 500", async () => {
    const { token } = await pendingInvite();
    captureLogs();
    await whileInsertsFail("accounts", async () => {
      expect((await acceptWith(token)).status).toBe(500);
    });
    expect(await usersWithEmail("a@x.com")).toEqual([]);
    expect((await acceptWith(token)).status).toBe(201);
  });

  it("logs a queue failure without the invite link", async () => {
    const admin = await loginAs("admin");
    const logs = captureLogs();
    let token = "";
    vi.mocked(enqueueEmail).mockImplementationOnce(async (message) => {
      token = tokenIn(message);
      // A pg error keeps the failing row, here the whole email, in `detail`.
      throw Object.assign(new Error("queue down"), { detail: message.text });
    });

    const res = await invite(admin.headers, { email: "a@x.com", role: "front_desk" });
    expect(res.status).toBe(500);
    expect(logs()).toContain("queue down");
    expect(logs()).not.toContain(token);
    expect(JSON.stringify(res.body)).not.toContain(token);
  });
});

describe("invites of an admin who stops being an active admin", () => {
  /** An admin who sends invites, and another one who changes their account. */
  async function twoAdmins() {
    const sender = await loginAs("admin", { name: "Sender" });
    const other = await loginAs("admin", { name: "Other" });
    return { sender, other };
  }

  async function sendInvite(headers: Headers, email: string) {
    const res = await invite(headers, { email, role: "admin" });
    expect(res.status).toBe(201);
    return { id: res.body.invite.id as string, token: lastInviteToken() };
  }

  const storedEmails = async () => (await storedInvites()).map((i) => i.email).sort();

  const LOSSES = [
    ["deactivating", { active: false }],
    ["demoting", { role: "front_desk" as const }],
  ] as const;

  it.each(LOSSES)("deletes their pending and expired invites on %s them", async (_label, change) => {
    const { sender, other } = await twoAdmins();
    const pending = await sendInvite(sender.headers, "pending@x.com");
    const expired = await sendInvite(sender.headers, "expired@x.com");
    await expire(expired.id);

    await updateUser(other.user, sender.user.id, change);

    expect(await storedInvites()).toEqual([]);
    expect((await acceptWith(pending.token)).status).toBe(404);
    expect(await usersWithEmail("pending@x.com")).toEqual([]);
  });

  it.each(LOSSES)("keeps accepted invites and other admins' invites on %s them", async (_label, change) => {
    const { sender, other } = await twoAdmins();
    const accepted = await sendInvite(sender.headers, "accepted@x.com");
    expect((await acceptWith(accepted.token)).status).toBe(201);
    const others = await sendInvite(other.headers, "others@x.com");

    await updateUser(other.user, sender.user.id, change);

    expect(await storedEmails()).toEqual(["accepted@x.com", "others@x.com"]);
    expect(await usersWithEmail("accepted@x.com")).toHaveLength(1);
    expect((await acceptWith(others.token)).status).toBe(201);
  });

  it("deletes nothing when the admin is renamed, moved to a team or sent their current values", async () => {
    const { sender, other } = await twoAdmins();
    const team = await insertTeam("Development");
    await sendInvite(sender.headers, "a@x.com");
    const before = await storedInvites();

    await updateUser(other.user, sender.user.id, { name: "Renamed" });
    await updateUser(other.user, sender.user.id, { teamId: team.id });
    await updateUser(other.user, sender.user.id, { role: "admin", active: true });

    expect(await storedInvites()).toEqual(before);
  });

  it.each(LOSSES)("deletes nothing when %s an admin is refused", async (_label, change) => {
    const sender = await loginAs("admin");
    await sendInvite(sender.headers, "a@x.com");
    const before = await storedInvites();

    const actor = { ...sender.user, id: UNKNOWN_ID };
    await expect(updateUser(actor, sender.user.id, change)).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect(await storedInvites()).toEqual(before);
  });

  it("deletes nothing when demoting the last active admin is refused", async () => {
    const sender = await loginAs("admin");
    await sendInvite(sender.headers, "a@x.com");
    const before = await storedInvites();

    // Only a caller with an out-of-date role for the admin themselves gets as far as this guard.
    const stale = { ...sender.user, role: "front_desk" as const };
    await expect(updateUser(stale, sender.user.id, { role: "front_desk" })).rejects.toMatchObject({ code: "CONFLICT" });

    expect(await storedInvites()).toEqual(before);
  });

  it.each(LOSSES)("refuses an invite that is in flight while %s its sender", async (_label, change) => {
    const { sender, other } = await twoAdmins();
    const earlier = await sendInvite(sender.headers, "earlier@x.com");
    vi.mocked(enqueueEmail).mockClear();

    // Holding the sender's earlier invite stops the change after it has locked the admins and
    // before it commits. The new invite is sent in that window.
    const requests = await db.transaction(async (tx) => {
      await tx.select().from(invites).where(eq(invites.id, earlier.id)).for("update");
      const update = updateUser(other.user, sender.user.id, change);
      await waitForBlocked(1);
      const create = invite(sender.headers, { email: "late@x.com", role: "admin" });
      await waitForBlocked(2);
      return { update, create };
    });

    await requests.update;
    expect((await requests.create).status).toBe(403);
    expect(await storedInvites()).toEqual([]);
    expect(queuedEmails()).toEqual([]);
  });

  it.each(LOSSES)("deletes an invite that was stored just before %s its sender", async (_label, change) => {
    const { sender, other } = await twoAdmins();
    // Sending the same email again makes the new invite wait for this row, holding its sender.
    const earlier = await sendInvite(sender.headers, "a@x.com");

    const requests = await db.transaction(async (tx) => {
      await tx.select().from(invites).where(eq(invites.id, earlier.id)).for("update");
      const create = invite(sender.headers, { email: "a@x.com", role: "admin" });
      await waitForBlocked(1);
      const update = updateUser(other.user, sender.user.id, change);
      await waitForBlocked(2);
      return { update, create };
    });

    expect((await requests.create).status).toBe(201);
    await requests.update;
    expect(await storedInvites()).toEqual([]);
  });

  it.each(LOSSES)("keeps the account from an accept that commits before %s the sender", async (_label, change) => {
    const { sender, other } = await twoAdmins();
    const { id, token } = await sendInvite(sender.headers, "a@x.com");
    const rollback = new Error("rollback");
    let accepting!: ReturnType<typeof accept>;
    let updating!: ReturnType<typeof updateUser>;

    // An uncommitted user with the same email stops the accept after it has claimed the invite.
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(user).values({ name: "Holder", email: "a@x.com" });
        accepting = acceptWith(token);
        await waitForBlocked(1);
        updating = updateUser(other.user, sender.user.id, change);
        await waitForBlocked(2);
        throw rollback;
      }),
    ).rejects.toBe(rollback);

    expect((await accepting).status).toBe(201);
    await updating;
    expect(await usersWithEmail("a@x.com")).toHaveLength(1);
    expect(await storedInvites()).toMatchObject([{ id, acceptedAt: expect.any(Date) }]);
  });

  it("gives 404 to an accept that comes while the sender is being deactivated", async () => {
    const { sender, other } = await twoAdmins();
    const { token } = await sendInvite(sender.headers, "a@x.com");

    // Deactivation also ends the sender's sessions. Holding one stops it before it commits.
    const requests = await db.transaction(async (tx) => {
      await tx.select().from(session).where(eq(session.userId, sender.user.id)).for("update");
      const update = updateUser(other.user, sender.user.id, { active: false });
      await waitForBlocked(1);
      const accepting = acceptWith(token);
      await waitForBlocked(2);
      return { update, accepting };
    });

    await requests.update;
    expect((await requests.accepting).status).toBe(404);
    expect(await usersWithEmail("a@x.com")).toEqual([]);
  });
});
```

- [ ] **Step 7: Run it to verify it fails**

Run: `pnpm test:integration tests/integration/invites.test.ts`
Expected: FAIL — cannot resolve `@/server/invites/schemas`.

- [ ] **Step 8: Implement `src/server/invites/schemas.ts`**

```ts
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { roleRequiresTeam, roles } from "@/lib/roles";
import { singleLineName } from "@/lib/single-line-name";
import { idSchema } from "@/server/http/id-schema";
import { z } from "@/server/http/zod";

export const inviteSchema = z
  .object({
    id: z.uuid(),
    email: z.email(),
    role: z.enum(roles),
    teamId: z.uuid().nullable(),
    expiresAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
    expired: z.boolean(),
  })
  .openapi("Invite");

export const inviteIdParams = z.object({ id: idSchema });

export const createInviteBody = z
  .object({
    email: z.email().max(254),
    role: z.enum(roles),
    teamId: idSchema.nullable().default(null),
  })
  .superRefine((value, ctx) => {
    if (roleRequiresTeam(value.role) && !value.teamId) {
      ctx.addIssue({ code: "custom", path: ["teamId"], message: "Team leads and members need a team" });
    }
  })
  .openapi("CreateInvite");

export const acceptInviteBody = z
  .object({
    token: z.string().min(20).max(200),
    name: singleLineName(80),
    password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  })
  .openapi("AcceptInvite");

export const acceptedUserSchema = z
  .object({ id: z.uuid(), email: z.email(), name: z.string() })
  .openapi("AcceptedUser");
```

- [ ] **Step 9: Implement `src/server/invites/service.ts`**

A unique violation on the pending invite or on the user email becomes 409. The account is looked up again after the old invite is deleted, because the delete waits for an accept of it. The email job is stored in the same transaction, so a failure to queue leaves the old link working. `assertStillActiveAdmin` pairs with the deletion in Step 14.

```ts
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { type DbExecutor, db } from "@/db/client";
import { isUniqueViolation } from "@/db/errors";
import { invites, user } from "@/db/schema";
import { env } from "@/lib/env";
import type { Role } from "@/lib/roles";
import { assertStillActiveAdmin } from "@/server/auth/active-admin";
import type { SessionUser } from "@/server/auth/session";
import { inviteEmail } from "@/server/email/templates";
import { ApiError } from "@/server/http/errors";
import { enqueueEmail } from "@/server/jobs/queue";
import type { Actor } from "@/server/permissions/permissions";
import { assertTeamExists } from "@/server/teams/service";
import { createUserWithPassword } from "@/server/users/credentials";
import { INVITE_TTL_MS, generateInviteToken, hashInviteToken } from "./token";

type InviteRow = typeof invites.$inferSelect;

function toInviteDto(row: InviteRow, now = new Date()) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    teamId: row.teamId,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    expired: row.expiresAt <= now,
  };
}

const emailTaken = () => new ApiError("CONFLICT", "A user with this email already exists");

async function emailHasAccount(email: string, executor: DbExecutor = db): Promise<boolean> {
  const [row] = await executor.select({ id: user.id }).from(user).where(eq(user.email, email));
  return Boolean(row);
}

export async function createInvite(
  actor: SessionUser,
  input: { email: string; role: Role; teamId: string | null },
) {
  const email = input.email.toLowerCase();
  if (await emailHasAccount(email)) throw emailTaken();
  if (input.teamId) await assertTeamExists(input.teamId);

  const token = generateInviteToken();
  const row = await db.transaction(async (tx) => {
    await assertStillActiveAdmin(tx, actor.id);
    // Only one pending invite per email: a new invite replaces the old one and its link.
    await tx.delete(invites).where(and(eq(invites.email, email), isNull(invites.acceptedAt)));
    // Again, now: the delete waited for any accept of the old invite, which creates the account.
    if (await emailHasAccount(email, tx)) throw emailTaken();
    const [inserted] = await tx
      .insert(invites)
      .values({
        email,
        role: input.role,
        teamId: input.teamId,
        tokenHash: hashInviteToken(token),
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        invitedBy: actor.id,
      })
      .returning();
    // In the same transaction: a failure here leaves the old invite, and its link, in place.
    const url = `${env().APP_URL}/invite/${token}`;
    await enqueueEmail(inviteEmail({ to: email, inviterName: actor.name, url }), tx);
    return inserted;
  }).catch((err: unknown) => {
    // Two invites for the same email at the same moment: the database lets only one through.
    if (isUniqueViolation(err, "invites_pending_email_unique")) {
      throw new ApiError("CONFLICT", "This email was just invited by someone else");
    }
    throw err;
  });

  return toInviteDto(row);
}

export async function listPendingInvites() {
  const rows = await db.select().from(invites).where(isNull(invites.acceptedAt)).orderBy(desc(invites.createdAt));
  const now = new Date();
  return rows.map((r) => toInviteDto(r, now));
}

export async function revokeInvite(actor: Actor, id: string): Promise<void> {
  const deleted = await db.transaction(async (tx) => {
    await assertStillActiveAdmin(tx, actor.id);
    return tx
      .delete(invites)
      .where(and(eq(invites.id, id), isNull(invites.acceptedAt)))
      .returning({ id: invites.id });
  });
  if (deleted.length === 0) throw new ApiError("NOT_FOUND", "Invite not found");
}

export async function acceptInvite(input: { token: string; name: string; password: string }) {
  const tokenHash = hashInviteToken(input.token);
  const accepted = db.transaction(async (tx) => {
    // Claim the invite atomically: a second, concurrent accept finds nothing to update.
    const [invite] = await tx
      .update(invites)
      .set({ acceptedAt: new Date() })
      .where(and(eq(invites.tokenHash, tokenHash), isNull(invites.acceptedAt), gt(invites.expiresAt, new Date())))
      .returning();
    if (!invite) throw new ApiError("NOT_FOUND", "This invite link is invalid or has expired");

    const [existing] = await tx.select({ id: user.id }).from(user).where(eq(user.email, invite.email));
    if (existing) throw emailTaken();

    const created = await createUserWithPassword(tx, {
      email: invite.email,
      name: input.name,
      role: invite.role,
      teamId: invite.teamId,
      password: input.password,
    });
    return { id: created.id, email: created.email, name: created.name };
  });
  return accepted.catch((err: unknown) => {
    // The account was created between the lookup above and the insert.
    if (isUniqueViolation(err, "users_email_unique")) {
      throw emailTaken();
    }
    throw err;
  });
}
```

- [ ] **Step 10: Implement `src/app/api/v1/invites/route.ts`**

```ts
import { handler, json } from "@/server/http/handler";
import { createInviteBody } from "@/server/invites/schemas";
import { createInvite, listPendingInvites } from "@/server/invites/service";
import { assertCan } from "@/server/permissions/permissions";

export const GET = handler({}, async ({ user }) => {
  assertCan(user, "invites.manage");
  return json({ invites: await listPendingInvites() });
});

export const POST = handler({ body: createInviteBody }, async ({ user, body }) => {
  assertCan(user, "invites.manage");
  return json({ invite: await createInvite(user, body) }, 201);
});
```

- [ ] **Step 11: Implement `src/app/api/v1/invites/[id]/route.ts`**

```ts
import { handler, noContent } from "@/server/http/handler";
import { inviteIdParams } from "@/server/invites/schemas";
import { revokeInvite } from "@/server/invites/service";
import { assertCan } from "@/server/permissions/permissions";

export const DELETE = handler({ params: inviteIdParams }, async ({ user, params }) => {
  assertCan(user, "invites.manage");
  await revokeInvite(user, params.id);
  return noContent();
});
```

- [ ] **Step 12: Implement `src/server/invites/accept-limiter.ts` and `src/app/api/v1/invites/accept/route.ts`**

The limiter lives outside the route file because Next.js route files may export only HTTP methods and route config.

```ts
// src/server/invites/accept-limiter.ts
import { createRateLimiter } from "@/server/http/rate-limit";

/**
 * Stops flooding, not guessing: a token has 256 random bits. 60 per IP per 15 minutes, because
 * successful accepts count too and staff who join together share the office address.
 * Shared by the route and its tests, which reset it.
 */
export const acceptLimiter = createRateLimiter({ max: 60, windowMs: 15 * 60 * 1000 });
```

```ts
// src/app/api/v1/invites/accept/route.ts
import { handler, json } from "@/server/http/handler";
import { clientIp } from "@/server/http/rate-limit";
import { acceptLimiter } from "@/server/invites/accept-limiter";
import { acceptInviteBody } from "@/server/invites/schemas";
import { acceptInvite } from "@/server/invites/service";

export const POST = handler({ auth: false, body: acceptInviteBody }, async ({ req, body }) => {
  acceptLimiter.check(clientIp(req));
  return json({ user: await acceptInvite(body) }, 201);
});
```

Note: the limiter runs after body validation, so malformed requests (422) do not count.

- [ ] **Step 12b: Write the tests `tests/integration/invite-queue.test.ts` and `tests/integration/error-summary.test.ts`**

The first runs against the real queue and empties it afterwards, so that the worker test does not pick its jobs up.

```ts
import { sql } from "drizzle-orm";
import { inspect } from "node:util";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { POST as ACCEPT } from "@/app/api/v1/invites/accept/route";
import { POST } from "@/app/api/v1/invites/route";
import { db } from "@/db/client";
import { invites } from "@/db/schema";
import type { EmailMessage } from "@/server/email/templates";
import { acceptLimiter } from "@/server/invites/accept-limiter";
import { QUEUES, getBoss, stopBoss } from "@/server/jobs/boss";
import { call } from "./helpers/http";
import { loginAs } from "./helpers/users";

// The real queue. resetDb does not empty pg-boss's own tables, so each test uses its own address.

afterAll(async () => {
  // Left behind, these would be the first jobs a later test's worker picks up.
  await (await getBoss()).deleteAllJobs(QUEUES.email);
  await stopBoss();
});

afterEach(() => {
  vi.restoreAllMocks();
  acceptLimiter.reset();
});

async function queuedFor(email: string) {
  await getBoss();
  const { rows } = await db.execute<{ data: EmailMessage }>(
    sql`select data from pgboss.job where name = 'email' and data->>'to' = ${email}`,
  );
  return rows.map((r) => r.data);
}

const tokenIn = (message: EmailMessage) => message.text.match(/\/invite\/([A-Za-z0-9_-]+)/)![1];

async function invite(email: string) {
  const admin = await loginAs("admin");
  const send = () => call(POST, { method: "POST", headers: admin.headers, body: { email, role: "front_desk" } });
  return send;
}

/** Makes `trigger` raise inside the database while `run` is running. */
async function whileRaising(trigger: string, run: () => Promise<void>) {
  await db.execute(sql`create function test_reject_queue() returns trigger language plpgsql
    as $$ begin raise exception 'rejected by test'; end $$`);
  try {
    await db.execute(sql.raw(`create ${trigger} for each row execute function test_reject_queue()`));
    await run();
  } finally {
    await db.execute(sql`drop function test_reject_queue() cascade`);
  }
}

describe("queueing the invite email", () => {
  it("stores exactly one job for an invite", async () => {
    const email = "one-job@test.local";
    const send = await invite(email);

    expect((await send()).status).toBe(201);

    const jobs = await queuedFor(email);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: "invite", to: email });
  });

  it("keeps the old invite and stores no new one when the job cannot be stored", async () => {
    const email = "no-job@test.local";
    const send = await invite(email);
    await send();
    const before = await db.select().from(invites);
    const [first] = await queuedFor(email);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    await whileRaising("trigger test_reject_queue before insert on pgboss.job", async () => {
      expect((await send()).status).toBe(500);
    });

    expect(await db.select().from(invites)).toEqual(before);
    expect(await queuedFor(email)).toHaveLength(1);
    // The failed insert carried the whole email, link included.
    const logged = inspect(error.mock.calls, { depth: 10 });
    expect(logged).toContain("rejected by test");
    expect(logged).not.toContain("/invite/");
    expect(logged).not.toContain(email);

    const accepted = await call(ACCEPT, {
      method: "POST",
      body: { token: tokenIn(first), name: "A", password: "a-strong-password" },
    });
    expect(accepted.status).toBe(201);
  });

  it("stores no job when the invite cannot be committed", async () => {
    const email = "no-commit@test.local";
    const send = await invite(email);
    await getBoss();
    vi.spyOn(console, "error").mockImplementation(() => {});

    // Deferred, so it raises at COMMIT, after the email has been queued.
    await whileRaising(
      "constraint trigger test_reject_queue after insert on invites deferrable initially deferred",
      async () => {
        expect((await send()).status).toBe(500);
      },
    );

    expect(await db.select().from(invites)).toEqual([]);
    expect(await queuedFor(email)).toEqual([]);
  });
});
```

```ts
import { sql } from "drizzle-orm";
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { createInvite } from "@/server/invites/service";
import { errorSummary } from "@/server/jobs/error-summary";
import { createUser } from "./helpers/users";

vi.mock("@/server/jobs/queue", () => ({ enqueueEmail: vi.fn() }));

afterEach(async () => {
  await db.execute(sql`drop function if exists test_reject_summary() cascade`);
});

describe("errorSummary of a failed query", () => {
  it("keeps a stack that shows the calling line and no query values", async () => {
    const admin = await createUser({ role: "admin" });
    await db.execute(sql`create function test_reject_summary() returns trigger language plpgsql
      as $$ begin raise exception 'rejected by test'; end $$`);
    await db.execute(sql`create trigger test_reject_summary before insert on invites
      for each row execute function test_reject_summary()`);

    const input = { email: "stack.check@test.local", role: "front_desk" as const, teamId: null };
    const failed = await createInvite(admin, input).then(
      () => undefined,
      (err: unknown) => err,
    );
    const summary = errorSummary(failed);

    expect(summary.stack).toContain("rejected by test");
    expect(summary.stack).toContain("src/server/invites/service.ts");
    const text = inspect(summary);
    expect(text).not.toContain(input.email);
    expect(text).not.toContain("params:");
    expect(text).not.toMatch(/[0-9a-f]{64}/);
  });
});
```

- [ ] **Step 12c: Write the tests `tests/integration/removed-admin.test.ts` and `tests/integration/pool.test.ts`**

`updateUser` locks the admins with `for no key update`. With `for update`, the deadlock test in the first file fails.

```ts
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { DELETE as deleteInvite } from "@/app/api/v1/invites/[id]/route";
import { PATCH as patchProject } from "@/app/api/v1/projects/[id]/route";
import { POST as postProject } from "@/app/api/v1/projects/route";
import { PATCH as patchTeam } from "@/app/api/v1/teams/[id]/route";
import { POST as postTeam } from "@/app/api/v1/teams/route";
import { db } from "@/db/client";
import { invites, projects, teams, user } from "@/db/schema";
import { updateProject } from "@/server/projects/service";
import { updateUser } from "@/server/users/service";
import { insertTeam, waitForBlocked } from "./helpers/db";
import { call } from "./helpers/http";
import { createUser, loginAs } from "./helpers/users";

vi.mock("@/server/jobs/queue", () => ({ enqueueEmail: vi.fn() }));

type Headers = Record<string, string>;

/** One team, one project and one pending invite. */
async function setup() {
  const admin = await loginAs("admin");
  const team = await insertTeam("Development");
  const [project] = await db.insert(projects).values({ name: "Shop", clientName: "Acme", teamId: team.id }).returning();
  const [invite] = await db
    .insert(invites)
    .values({
      email: "a@x.com",
      role: "front_desk",
      tokenHash: "hash",
      expiresAt: new Date(Date.now() + 60_000),
      invitedBy: admin.user.id,
    })
    .returning();
  return { admin, team, project, invite };
}
type Ids = { team: { id: string }; project: { id: string }; invite: { id: string } };

const stored = async () => [
  await db.select().from(teams),
  await db.select().from(projects),
  await db.select().from(invites),
];

const WRITES: [string, (headers: Headers, ids: Ids) => ReturnType<typeof call>][] = [
  ["creating a team", (headers) => call(postTeam, { method: "POST", headers, body: { name: "Media" } })],
  [
    "renaming a team",
    (headers, { team }) =>
      call(patchTeam, { method: "PATCH", headers, params: { id: team.id }, body: { name: "Media" } }),
  ],
  [
    "creating a project",
    (headers, { team }) =>
      call(postProject, { method: "POST", headers, body: { name: "New", clientName: "Acme", teamId: team.id } }),
  ],
  [
    "editing a project",
    (headers, { project }) =>
      call(patchProject, { method: "PATCH", headers, params: { id: project.id }, body: { name: "New" } }),
  ],
  [
    "revoking an invite",
    (headers, { invite }) => call(deleteInvite, { method: "DELETE", headers, params: { id: invite.id } }),
  ],
];

const LOSSES = [
  ["demoted", { role: "front_desk" as const }],
  ["deactivated", { active: false }],
] as const;

describe.each(WRITES)("%s", (_write, send) => {
  it.each(LOSSES)("is refused when the admin is %s while the request is in flight", async (_label, change) => {
    const { admin, ...ids } = await setup();
    const before = await stored();

    // The request reads its session before this commits, and its write comes after.
    const request = await db.transaction(async (tx) => {
      await tx.update(user).set(change).where(eq(user.id, admin.user.id));
      const response = send(admin.headers, ids);
      await waitForBlocked(1);
      return { response };
    });

    expect((await request.response).status).toBe(403);
    expect(await stored()).toEqual(before);
  });
});

it("does not deadlock when a project gets an admin as default assignee during a user change", async () => {
  const { project } = await setup();
  // updateUser locks the admins in this order: the assignee first, then the one who edits the project.
  const [assignee, editor] = [await createUser({ role: "admin" }), await createUser({ role: "admin" })].sort((a, b) =>
    a.id < b.id ? -1 : 1,
  );
  const target = await createUser({ role: "front_desk" });

  const requests = await db.transaction(async (tx) => {
    await tx.select().from(projects).where(eq(projects.id, project.id)).for("update");
    const edit = updateProject(editor, project.id, { defaultAssigneeId: assignee.id });
    await waitForBlocked(1);
    const change = updateUser(assignee, target.id, { name: "Renamed" });
    await waitForBlocked(2);
    return { edit, change };
  });

  await expect(requests.edit).resolves.toMatchObject({ defaultAssigneeId: assignee.id });
  await expect(requests.change).resolves.toMatchObject({ name: "Renamed" });
});
```

More simultaneous sign-ins, accepts and resets than there are database connections must not wait for each other:

```ts
import { describe, expect, it, vi } from "vitest";
import { POST as acceptInvite } from "@/app/api/v1/invites/accept/route";
import { pool } from "@/db/client";
import { getAuth } from "@/server/auth/auth";
import { getSessionUser } from "@/server/auth/session";
import type { EmailMessage } from "@/server/email/templates";
import { createInvite } from "@/server/invites/service";
import { enqueueEmail } from "@/server/jobs/queue";
import { authPost, requestResetToken } from "./helpers/auth-http";
import { call } from "./helpers/http";
import { createUser, loginAs } from "./helpers/users";

vi.mock("@/server/jobs/queue", () => ({ enqueueEmail: vi.fn() }));

// A request that waits for a second connection while it holds one can only get stuck when there are
// more of them than connections. The pool then gives up after 5 seconds, which shows here as a 500.
const REQUESTS = pool.options.max * 2 + 5;
const each = <T>(run: (i: number) => Promise<T>) => Promise.all(Array.from({ length: REQUESTS }, (_, i) => run(i)));
const allGive = (status: number) => Array(REQUESTS).fill(status);

describe("more simultaneous requests than database connections", () => {
  it("signs everyone in", async () => {
    const users = await each(() => createUser());
    // Checking real passwords takes so long that only a few sign-ins would reach the database at once.
    const { password } = await getAuth().$context;
    const verify = vi.spyOn(password, "verify").mockResolvedValue(true);
    const results = await each((i) => authPost("/sign-in/email", { email: users[i].email, password: users[i].password }));
    expect(verify).toHaveBeenCalledTimes(REQUESTS);
    verify.mockRestore();
    expect(results.map((r) => r.status)).toEqual(allGive(200));
  });

  it("resets every password", async () => {
    const users = await each(() => createUser());
    const tokens: string[] = [];
    for (const u of users) tokens.push(await requestResetToken(u.email));
    const results = await each((i) => authPost("/reset-password", { token: tokens[i], newPassword: "a-brand-new-password" }));
    expect(results.map((r) => r.status)).toEqual(allGive(200));
  });

  it("accepts every invite", async () => {
    const { headers } = await loginAs("admin");
    const admin = (await getSessionUser(new Headers(headers)))!;
    const tokens: string[] = [];
    for (let i = 0; i < REQUESTS; i++) {
      await createInvite(admin, { email: `new${i}@x.com`, role: "admin", teamId: null });
      const message = vi.mocked(enqueueEmail).mock.lastCall![0] as EmailMessage;
      tokens.push(message.text.match(/invite\/([\w-]+)/)![1]);
    }
    const results = await each((i) =>
      call(acceptInvite, { method: "POST", body: { token: tokens[i], name: "New", password: "a-long-password" } }),
    );
    expect(results.map((r) => r.status)).toEqual(allGive(201));
  }, 30_000);
});
```

- [ ] **Step 13: Commit the API**

```bash
git add src/server/invites/ src/app/api/v1/invites/ tests/unit/invites/ tests/integration/invites.test.ts tests/integration/invite-queue.test.ts tests/integration/error-summary.test.ts tests/integration/removed-admin.test.ts tests/integration/pool.test.ts
git commit -m 'feat(invites): create, list, revoke and accept email invites'
```

- [ ] **Step 14: Cancel the unused invites of an admin who stops being an active admin**

Deactivating an admin, or changing their role, deletes every invite they sent that has not been accepted, in the same transaction. `updateUser` (shown in full in Task 11) does it:

```ts
    if (losesAdmin) await tx.delete(invites).where(and(eq(invites.invitedBy, userId), isNull(invites.acceptedAt)));
```

`createInvite` locks its sender's row first (`assertStillActiveAdmin`) and refuses with 403 if they are no longer an active admin. The tests are the "invites of an admin who stops being an active admin" block in Step 6.

- [ ] **Step 15: Run everything**

Run: `pnpm test && pnpm typecheck && pnpm lint && pnpm build`
Expected: all pass.

- [ ] **Step 16: Commit**

```bash
git add src/server/users/service.ts src/server/invites/service.ts tests/integration/invites.test.ts
git commit -m 'feat(invites): cancel unused invites when an admin loses admin'
```

---

### Task 14: First-admin script

**Files:**
- Create: `scripts/create-admin.ts`
- Test: `tests/integration/create-admin.test.ts`

The script writes to the database without the API, so it applies the same rules itself (spec, "Validation rules", "First admin").

- [ ] **Step 1: Write `tests/integration/create-admin.test.ts`**

It runs the real script as a child process against the Testcontainers database. `DOTENV_PATH` stops the child from reading `.env`.

```ts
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:integration tests/integration/create-admin.test.ts`
Expected: fails, `scripts/create-admin.ts` does not exist.

- [ ] **Step 3: Implement `scripts/create-admin.ts`**

```ts
import "dotenv/config";
import { Writable } from "node:stream";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { eq } from "drizzle-orm";
import { closeDb, db } from "@/db/client";
import { isUniqueViolation } from "@/db/errors";
import { user } from "@/db/schema";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { singleLineName } from "@/lib/single-line-name";
import { z } from "@/server/http/zod";
import { errorSummary } from "@/server/jobs/error-summary";
import { createUserWithPassword } from "@/server/users/credentials";

/** Asks on the terminal without showing what is typed. Ctrl+C ends the script. */
async function askHidden(prompt: string): Promise<string> {
  process.stdout.write(prompt);
  // readline puts the terminal in raw mode, so it alone would echo, and its output goes nowhere.
  const nowhere = new Writable({ write: (_chunk, _encoding, done) => done() });
  const rl = createInterface({ input: process.stdin, output: nowhere, terminal: true });
  rl.on("SIGINT", () => {
    rl.close();
    process.stdout.write("\n");
    process.exit(130);
  });
  try {
    return await rl.question("");
  } finally {
    rl.close();
    process.stdout.write("\n");
  }
}

/** The options given, or none if the arguments cannot be parsed. */
function readOptions() {
  try {
    return parseArgs({ options: { email: { type: "string" }, name: { type: "string" } } }).values;
  } catch {
    // The error is dropped: its message repeats what was typed, which could be a password.
    return {};
  }
}

async function main() {
  const values: { email?: string; name?: string } = readOptions();
  if (!values.email || !values.name) {
    console.error('Usage: pnpm create-admin --email you@company.com --name "Your Name"');
    process.exit(1);
  }

  // The invite API's rule. Better Auth checks the same format at sign-in: an address it refuses could
  // never log in.
  const email = values.email.trim().toLowerCase();
  if (!z.email().max(254).safeParse(email).success) {
    console.error(`${email} is not a valid email address.`);
    process.exit(1);
  }

  // The same rule the API applies to a user's name.
  const parsedName = singleLineName(80).safeParse(values.name);
  if (!parsedName.success) {
    console.error(parsedName.error.issues[0].message);
    process.exit(1);
  }
  const name = parsedName.data;

  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    if (!process.stdin.isTTY) {
      console.error("Set ADMIN_PASSWORD, or run this in a terminal to type the password.");
      process.exit(1);
    }
    password = await askHidden(`Password (min ${MIN_PASSWORD_LENGTH} characters): `);
  }
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    console.error(`Password must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`);
    process.exit(1);
  }

  const created = await db
    .transaction(async (tx) => {
      const [existing] = await tx.select({ id: user.id }).from(user).where(eq(user.email, email));
      if (existing) return null;
      return createUserWithPassword(tx, { email, name, role: "admin", teamId: null, password });
    })
    .catch((err) => {
      // Someone else added the address after the lookup.
      if (isUniqueViolation(err, "users_email_unique")) return null;
      throw err;
    });
  if (!created) {
    console.error(`A user with ${email} already exists.`);
    process.exitCode = 1;
    return;
  }
  console.log(`Created admin ${created.email} (${created.id}).`);
}

main()
  .catch((err) => {
    // Never the whole error: a failed insert carries the password hash in its query values.
    console.error("create-admin failed", errorSummary(err));
    process.exitCode = 1;
  })
  .finally(() => closeDb());
```

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm test:integration tests/integration/create-admin.test.ts`
Expected: 22 passed.

- [ ] **Step 5: Run it against the dev database**

```bash
pnpm db:migrate
ADMIN_PASSWORD='dev-admin-password' pnpm create-admin --email admin@example.com --name "Dev Admin"
```

Expected: `Created admin admin@example.com (<uuid>).` Running the same command again prints `A user with admin@example.com already exists.` and exits with code 1.

Without `ADMIN_PASSWORD`, run it in a terminal: the password does not show while it is typed, and Ctrl+C at the prompt creates nothing.

- [ ] **Step 6: Commit**

```bash
git add scripts/create-admin.ts tests/integration/create-admin.test.ts
git commit -m 'feat(users): create-admin bootstrap script'
```

---

### Task 15: OpenAPI document, docs page and generated contract

What the document has to get right (the Flutter client is generated from it):

- `documentRoute` adds what `handler()` adds: 422 for routes with params, query or body, the cross-site 403 for every method but GET, and 500. `errors` lists only the rest. Health is the exception: it cannot answer 500, and its 503 has its own body.
- 429 comes only from invite acceptance. The wait is `details.retryAfterSeconds`; there is no `Retry-After` header.
- `PATCH /users/{id}` has no 409: the last-admin check in `updateUser` cannot be reached, because the acting admin is always another active admin.
- Request bodies are `required`, and every operation has an `operationId`, which names the generated client's methods.
- The docs script runs on the app's origin with the user's session, so it is pinned and has an integrity hash. To upgrade, hash the new file and check in a browser that the page still sends nothing to third parties.

**Files:**
- Create: `src/server/http/openapi.ts`, `src/server/http/openapi-document.ts`, `src/server/{health,teams,users,projects,invites}/openapi.ts`, `src/app/api/v1/openapi.json/route.ts`, `src/app/api/v1/docs/route.ts`, `scripts/generate-openapi.ts`, `openapi/openapi.json` (generated)
- Test: `tests/unit/http/openapi-document.test.ts`

- [ ] **Step 1: Write the failing test `tests/unit/http/openapi-document.test.ts`**

```ts
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GET as docsPage } from "@/app/api/v1/docs/route";
import { buildOpenApiDocument } from "@/server/http/openapi-document";

type Schema = {
  $ref?: string;
  type?: string;
  enum?: string[];
  required?: string[];
  properties?: Record<string, Schema>;
};
type Content = { "application/json": { schema: Schema } };
type Operation = {
  operationId?: string;
  parameters?: { name: string; required?: boolean; schema: Schema }[];
  requestBody?: { required?: boolean; content: Content };
  responses: Record<string, { content?: Content }>;
};

const doc = buildOpenApiDocument();
const operations = Object.entries(doc.paths ?? {}).flatMap(([path, item]) =>
  Object.entries(item as Record<string, Operation>).map(([method, op]) => ({
    name: `${method.toUpperCase()} ${path}`,
    method: method.toUpperCase(),
    op,
  })),
);
const operation = (name: string) => operations.find((o) => o.name === name)!.op;
const bodyOf = (name: string, status: number) => operation(name).responses[status].content!["application/json"].schema;
const component = (name: string) => doc.components!.schemas![name] as Schema;

const apiDir = join(process.cwd(), "src/app/api/v1");
const undocumented = ["openapi.json/route.ts", "docs/route.ts"]; // the document and its viewer
const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

describe("OpenAPI document", () => {
  it("is OpenAPI 3.1 with bearer auth", () => {
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.components?.securitySchemes?.bearerAuth).toMatchObject({ type: "http", scheme: "bearer" });
  });

  it("documents exactly the methods the route files export", async () => {
    const files = readdirSync(apiDir, { recursive: true, encoding: "utf8" }).filter(
      (file) => file.endsWith("route.ts") && !undocumented.includes(file),
    );
    const exported: string[] = [];
    for (const file of files) {
      const route: object = await import(/* @vite-ignore */ join(apiDir, file));
      const path = `/api/v1/${file.replace(/\/route\.ts$/, "").replace(/\[(\w+)\]/g, "{$1}")}`;
      exported.push(...methods.filter((method) => method in route).map((method) => `${method} ${path}`));
    }
    expect(operations.map((o) => o.name).sort()).toEqual(exported.sort());
  });

  it("is what openapi/openapi.json holds (run `pnpm openapi:generate`)", () => {
    expect(readFileSync("openapi/openapi.json", "utf8")).toBe(`${JSON.stringify(doc, null, 2)}\n`);
  });

  it("names every operation uniquely, for generated clients", () => {
    const ids = operations.map((o) => o.op.operationId);
    expect(ids.filter((id) => !/^[a-z][A-Za-z]+$/.test(id ?? ""))).toEqual([]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("documents the shared error body", () => {
    expect(doc.components?.schemas?.Error).toBeDefined();
    expect(bodyOf("GET /api/v1/me", 401)).toEqual({ $ref: "#/components/schemas/Error" });
  });

  it("documents the health check's own 503 body, and no 500", () => {
    expect(bodyOf("GET /api/v1/health", 503).properties?.status.enum).toEqual(["unavailable"]);
    expect(operation("GET /api/v1/health").responses).not.toHaveProperty("500");
  });

  it("documents 500 on every other operation", () => {
    const missing = operations.filter((o) => o.name !== "GET /api/v1/health" && !o.op.responses[500]);
    expect(missing.map((o) => o.name)).toEqual([]);
  });

  it("documents 422 wherever input is validated", () => {
    const validated = operations.filter((o) => o.op.parameters?.length || o.op.requestBody);
    expect(validated.map((o) => o.name)).toEqual(
      expect.arrayContaining(["GET /api/v1/users", "GET /api/v1/projects", "DELETE /api/v1/invites/{id}"]),
    );
    expect(validated.filter((o) => !o.op.responses[422]).map((o) => o.name)).toEqual([]);
  });

  it("documents 413 wherever a body is read, and nowhere else", () => {
    const withBody = operations.filter((o) => o.op.requestBody).map((o) => o.name);
    expect(withBody).toContain("POST /api/v1/invites/accept");
    expect(operations.filter((o) => o.op.responses[413]).map((o) => o.name)).toEqual(withBody);
  });

  it("documents the cross-site 403 on every state-changing operation", () => {
    const changing = operations.filter((o) => o.method !== "GET");
    expect(changing.filter((o) => !o.op.responses[403]).map((o) => o.name)).toEqual([]);
  });

  it("documents what a rate-limited accept sends", () => {
    expect(bodyOf("POST /api/v1/invites/accept", 429)).toEqual({ $ref: "#/components/schemas/RateLimitError" });
    const details = component("RateLimitError").properties?.error.properties?.details;
    expect(details).toMatchObject({ required: ["retryAfterSeconds"] });
  });

  it.each([
    ["GET /api/v1/users", "includeInactive"],
    ["GET /api/v1/projects", "includeArchived"],
  ])("documents %s ?%s as an optional string", (name, param) => {
    const found = operation(name).parameters?.find((p) => p.name === param);
    expect(found?.required).toBeFalsy();
    expect(found?.schema).toMatchObject({ type: "string", enum: ["true", "false"] });
  });

  it.each([
    ["CreateInvite", "teamId"],
    ["CreateProject", "defaultAssigneeId"],
  ])("leaves %s.%s optional, as it has a default", (name, field) => {
    expect(component(name).properties).toHaveProperty(field);
    expect(component(name).required).not.toContain(field);
  });

  it("requires every request body", () => {
    const optional = operations.filter((o) => o.op.requestBody && !o.op.requestBody.required);
    expect(optional.map((o) => o.name)).toEqual([]);
  });
});

describe("docs page", () => {
  it("loads one pinned script, checked against its hash", async () => {
    const html = await (await docsPage()).text();
    const scripts = html.match(/<script[^>]*\ssrc=[^>]*>/g);
    expect(scripts).toHaveLength(1);
    expect(scripts![0]).toMatch(/src="https:\/\/cdn\.jsdelivr\.net\/npm\/@scalar\/api-reference@\d+\.\d+\.\d+\/[^"]+\.js"/);
    expect(scripts![0]).toMatch(/integrity="sha384-[A-Za-z0-9+/]{64}"/);
    expect(scripts![0]).toContain('crossorigin="anonymous"');
  });

  it("turns off Scalar's third-party services", async () => {
    const html = await (await docsPage()).text();
    const configuration = JSON.parse(html.match(/data-configuration='([^']*)'/)![1]);
    expect(configuration).toMatchObject({
      proxyUrl: "",
      telemetry: false,
      agent: { disabled: true },
      mcp: { disabled: true },
      showDeveloperTools: "never",
      hideOpenInAiLinks: true,
      hideClientButton: true,
    });
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:unit tests/unit/http/openapi-document.test.ts`
Expected: FAIL — cannot resolve `@/server/http/openapi-document` (and the docs route).

The test finds the operations in the route files, so a new route must be documented to pass. It also fails when `openapi/openapi.json` is stale: run `pnpm openapi:generate` after any change to the document.

- [ ] **Step 3: Implement `src/server/http/openapi.ts`**

```ts
import { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import type { z } from "zod";
import { errorCodes } from "./errors";
import { z as zod } from "./zod";

export const registry = new OpenAPIRegistry();

registry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  description: "Session token from the `set-auth-token` header of POST /api/auth/sign-in/email. Web uses a cookie instead.",
});

export const errorSchema = registry.register(
  "Error",
  zod.object({
    error: zod.object({
      code: zod.enum(errorCodes),
      message: zod.string(),
      details: zod.record(zod.string(), zod.unknown()),
    }),
  }),
);

/** The limiter sends the wait in the body; there is no Retry-After header. */
const rateLimitErrorSchema = registry.register(
  "RateLimitError",
  zod.object({
    error: zod.object({
      code: zod.literal("RATE_LIMITED"),
      message: zod.string(),
      details: zod.object({ retryAfterSeconds: zod.number().int() }),
    }),
  }),
);

const errorDescriptions: Record<number, string> = {
  401: "Not logged in (UNAUTHENTICATED)",
  403: "Not allowed (FORBIDDEN)",
  404: "Not found (NOT_FOUND)",
  409: "Conflicts with existing data (CONFLICT)",
  413: "Request body over 64 KB (PAYLOAD_TOO_LARGE)",
  422: "Invalid input (VALIDATION_FAILED)",
  429: "Too many attempts (RATE_LIMITED)",
  500: "Server error (INTERNAL)",
};

const CROSS_SITE_403 = "Not allowed, or a cross-site request without a bearer token (FORBIDDEN)";

type Method = "get" | "post" | "patch" | "put" | "delete";
type ResponseDoc = { status: number; description: string; schema?: z.ZodType };

const jsonContent = (schema: z.ZodType) => ({ "application/json": { schema } });

function responseObject({ description, schema }: ResponseDoc) {
  return schema ? { description, content: jsonContent(schema) } : { description };
}

/**
 * Documents one method of a route. `errors` lists what the route itself answers; what `handler()`
 * adds to it is filled in here: 422 for validated input, 413 for a body, the cross-site 403 and 500.
 */
export function documentRoute(route: {
  method: Method;
  path: string;
  operationId: string;
  summary: string;
  tag: string;
  auth?: boolean;
  params?: z.ZodObject;
  query?: z.ZodObject;
  body?: z.ZodType;
  response: ResponseDoc;
  /** Answers with a body of their own instead of the shared error. */
  otherResponses?: ResponseDoc[];
  errors: number[];
  /** `false` for a route that cannot fail with the shared 500. */
  internalError?: false;
}): void {
  const changesState = route.method !== "get";
  const statuses = new Set(route.errors);
  if (route.params || route.query || route.body) statuses.add(422);
  if (route.body) statuses.add(413);
  if (changesState) statuses.add(403);
  if (route.internalError !== false) statuses.add(500);

  const errors = [...statuses].map((status) => [
    status,
    responseObject({
      status,
      description: status === 403 && changesState ? CROSS_SITE_403 : errorDescriptions[status],
      schema: status === 429 ? rateLimitErrorSchema : errorSchema,
    }),
  ]);

  registry.registerPath({
    method: route.method,
    path: route.path,
    operationId: route.operationId,
    summary: route.summary,
    tags: [route.tag],
    security: route.auth === false ? [] : [{ bearerAuth: [] }],
    request: {
      params: route.params,
      query: route.query,
      body: route.body ? { required: true, content: jsonContent(route.body) } : undefined,
    },
    responses: Object.fromEntries([
      ...[route.response, ...(route.otherResponses ?? [])].map((r) => [r.status, responseObject(r)]),
      ...errors,
    ]),
  });
}
```

- [ ] **Step 4: Implement `src/server/health/openapi.ts`**

```ts
import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";

documentRoute({
  method: "get",
  path: "/api/v1/health",
  operationId: "getHealth",
  summary: "Health check (database reachable)",
  tag: "System",
  auth: false,
  response: { status: 200, description: "OK", schema: z.object({ status: z.literal("ok") }) },
  otherResponses: [
    { status: 503, description: "Database unreachable", schema: z.object({ status: z.literal("unavailable") }) },
  ],
  errors: [],
  internalError: false,
});
```

- [ ] **Step 5: Implement `src/server/teams/openapi.ts`**

```ts
import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";
import { teamBody, teamIdParams, teamSchema } from "./schemas";

documentRoute({
  method: "get",
  path: "/api/v1/teams",
  operationId: "listTeams",
  summary: "List teams",
  tag: "Teams",
  response: { status: 200, description: "Teams", schema: z.object({ teams: z.array(teamSchema) }) },
  errors: [401],
});

documentRoute({
  method: "post",
  path: "/api/v1/teams",
  operationId: "createTeam",
  summary: "Create a team (admin)",
  tag: "Teams",
  body: teamBody,
  response: { status: 201, description: "Created", schema: z.object({ team: teamSchema }) },
  errors: [401, 403, 409],
});

documentRoute({
  method: "patch",
  path: "/api/v1/teams/{id}",
  operationId: "renameTeam",
  summary: "Rename a team (admin)",
  tag: "Teams",
  params: teamIdParams,
  body: teamBody,
  response: { status: 200, description: "Updated", schema: z.object({ team: teamSchema }) },
  errors: [401, 403, 404, 409],
});
```

- [ ] **Step 6: Implement `src/server/users/openapi.ts`**

```ts
import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";
import { listUsersQuery, updateMeBody, updateUserBody, userIdParams, userSchema } from "./schemas";

documentRoute({
  method: "get",
  path: "/api/v1/me",
  operationId: "getMe",
  summary: "The logged-in user",
  tag: "Users",
  response: { status: 200, description: "Current user", schema: z.object({ user: userSchema }) },
  errors: [401],
});

documentRoute({
  method: "patch",
  path: "/api/v1/me",
  operationId: "updateMe",
  summary: "Update own name or time zone",
  tag: "Users",
  body: updateMeBody,
  response: { status: 200, description: "Updated", schema: z.object({ user: userSchema }) },
  errors: [401],
});

documentRoute({
  method: "get",
  path: "/api/v1/users",
  operationId: "listUsers",
  summary: "List users (includeInactive=true is admin only)",
  tag: "Users",
  query: listUsersQuery,
  response: { status: 200, description: "Users", schema: z.object({ users: z.array(userSchema) }) },
  errors: [401, 403],
});

documentRoute({
  method: "patch",
  path: "/api/v1/users/{id}",
  operationId: "updateUser",
  summary: "Change a user's name, role, team or active status (admin)",
  tag: "Users",
  params: userIdParams,
  body: updateUserBody,
  response: { status: 200, description: "Updated", schema: z.object({ user: userSchema }) },
  errors: [401, 403, 404],
});
```

- [ ] **Step 7: Implement `src/server/projects/openapi.ts`**

```ts
import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";
import { createProjectBody, listProjectsQuery, projectIdParams, projectSchema, updateProjectBody } from "./schemas";

documentRoute({
  method: "get",
  path: "/api/v1/projects",
  operationId: "listProjects",
  summary: "List client projects",
  tag: "Projects",
  query: listProjectsQuery,
  response: { status: 200, description: "Projects", schema: z.object({ projects: z.array(projectSchema) }) },
  errors: [401],
});

documentRoute({
  method: "post",
  path: "/api/v1/projects",
  operationId: "createProject",
  summary: "Create a client project (admin)",
  tag: "Projects",
  body: createProjectBody,
  response: { status: 201, description: "Created", schema: z.object({ project: projectSchema }) },
  errors: [401, 403],
});

documentRoute({
  method: "patch",
  path: "/api/v1/projects/{id}",
  operationId: "updateProject",
  summary: "Update or archive a client project (admin)",
  tag: "Projects",
  params: projectIdParams,
  body: updateProjectBody,
  response: { status: 200, description: "Updated", schema: z.object({ project: projectSchema }) },
  errors: [401, 403, 404],
});
```

- [ ] **Step 8: Implement `src/server/invites/openapi.ts`**

```ts
import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";
import { acceptInviteBody, acceptedUserSchema, createInviteBody, inviteIdParams, inviteSchema } from "./schemas";

documentRoute({
  method: "get",
  path: "/api/v1/invites",
  operationId: "listInvites",
  summary: "List pending invites (admin)",
  tag: "Invites",
  response: { status: 200, description: "Pending invites", schema: z.object({ invites: z.array(inviteSchema) }) },
  errors: [401, 403],
});

documentRoute({
  method: "post",
  path: "/api/v1/invites",
  operationId: "createInvite",
  summary: "Invite someone by email (admin). Replaces any pending invite for that email.",
  tag: "Invites",
  body: createInviteBody,
  response: { status: 201, description: "Invite created and emailed", schema: z.object({ invite: inviteSchema }) },
  errors: [401, 403, 409],
});

documentRoute({
  method: "delete",
  path: "/api/v1/invites/{id}",
  operationId: "revokeInvite",
  summary: "Revoke a pending invite (admin)",
  tag: "Invites",
  params: inviteIdParams,
  response: { status: 204, description: "Revoked" },
  errors: [401, 403, 404],
});

documentRoute({
  method: "post",
  path: "/api/v1/invites/accept",
  operationId: "acceptInvite",
  summary: "Accept an invite and create the account (public). Then sign in normally.",
  tag: "Invites",
  auth: false,
  body: acceptInviteBody,
  response: { status: 201, description: "Account created", schema: z.object({ user: acceptedUserSchema }) },
  errors: [404, 409, 429],
});
```

- [ ] **Step 9: Implement `src/server/http/openapi-document.ts`**

```ts
import { OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import "@/server/health/openapi";
import "@/server/teams/openapi";
import "@/server/users/openapi";
import "@/server/projects/openapi";
import "@/server/invites/openapi";
import { registry } from "./openapi";

export function buildOpenApiDocument() {
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: "3.1.0",
    info: {
      title: "Team Board API",
      version: "1.0.0",
      description: "Staff board API used by the web app and the Flutter apps. See docs/api-guide.md.",
    },
  });
}
```

- [ ] **Step 10: Run the unit test to verify it passes**

Run: `pnpm test:unit tests/unit/http/openapi-document.test.ts`
Expected: all pass except the committed-file test, which passes after Step 14.

- [ ] **Step 11: Create `src/app/api/v1/openapi.json/route.ts`**

```ts
import { buildOpenApiDocument } from "@/server/http/openapi-document";

export const GET = () => Response.json(buildOpenApiDocument());
```

- [ ] **Step 12: Create `src/app/api/v1/docs/route.ts`**

```ts
// Pinned and hash-checked: this script runs on the app's origin, with a signed-in user's session.
// To upgrade, take the new version's file and hash it: openssl dgst -sha384 -binary <file> | base64
const script = "https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.89.0/dist/browser/standalone.js";
const integrity = "sha384-xe2T/vWpnA8/GyHv6E94/qAF/Ajwj9UzVI2Q5fRon0voFzu5RRIIc+3+XDsFp5zB";

// Scalar's defaults involve its own services; none is needed to read the document and try requests.
const configuration = JSON.stringify({
  proxyUrl: "", // requests go straight to this server, never through proxy.scalar.com
  telemetry: false,
  agent: { disabled: true },
  mcp: { disabled: true },
  showDeveloperTools: "never", // its share and deploy buttons upload the document
  hideOpenInAiLinks: true,
  hideClientButton: true,
});

const html = `<!doctype html>
<html>
  <head>
    <title>Team Board API</title>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
    <script id="api-reference" data-url="/api/v1/openapi.json" data-configuration='${configuration}'></script>
    <script src="${script}" integrity="${integrity}" crossorigin="anonymous"></script>
  </body>
</html>`;

export const GET = () => new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
```

- [ ] **Step 13: Create `scripts/generate-openapi.ts`**

```ts
import { mkdirSync, writeFileSync } from "node:fs";
import { buildOpenApiDocument } from "@/server/http/openapi-document";

mkdirSync("openapi", { recursive: true });
writeFileSync("openapi/openapi.json", `${JSON.stringify(buildOpenApiDocument(), null, 2)}\n`);
console.log("wrote openapi/openapi.json");
```

- [ ] **Step 14: Generate the contract and view the docs**

```bash
pnpm openapi:generate
pnpm dev
```

Expected: `openapi/openapi.json` exists. `http://localhost:3000/api/v1/docs` shows the API reference with Teams, Users, Projects, Invites and System sections, without Ask AI or developer tools.

- [ ] **Step 15: Commit**

```bash
git add src/server/http/openapi.ts src/server/http/openapi-document.ts src/server/*/openapi.ts \
  src/app/api/v1/openapi.json/ src/app/api/v1/docs/ scripts/generate-openapi.ts openapi/ \
  tests/unit/http/openapi-document.test.ts
git commit -m 'feat(api): openapi document, docs page and generated contract'
```

---

### Task 16: Web — shared UI, auth client and auth pages

**Files:**
- Create: `src/lib/auth-client.ts`, `src/lib/api-client.ts`, `src/lib/auth-messages.ts`, `src/components/ui.tsx`, `src/app/login/{layout,page,login-form}.tsx`, `src/app/forgot-password/{layout,page}.tsx`, `src/app/reset-password/{layout,page,reset-form}.tsx`, `src/app/invite/[token]/{layout,page}.tsx`, `tests/unit/lib/{api-client,auth-messages,password-policy}.test.ts`, `public/.gitkeep`
- Modify: `src/lib/password-policy.ts`, `src/app/layout.tsx`, `src/app/globals.css`
- Delete: `src/app/page.tsx` (replaced by `(app)/page.tsx` in Task 17) and the starter SVGs in `public/`

The messages and checks are unit tested here; the pages are covered by the Playwright test in Task 18. The server decides every rule: the pages only choose the words.

- [ ] **Step 1: Create `tests/unit/lib/password-policy.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { passwordProblem } from "@/lib/password-policy";

const problem = (password: string, confirm = password) => passwordProblem(password, confirm);

describe("passwordProblem", () => {
  it("accepts both ends of the range", () => {
    expect(problem("x".repeat(10))).toBeNull();
    expect(problem("x".repeat(128))).toBeNull();
  });

  it("refuses a short password", () => {
    expect(problem("x".repeat(9))).toEqual({ field: "password", message: "Use at least 10 characters." });
  });

  it("refuses a long password", () => {
    expect(problem("x".repeat(129))).toEqual({ field: "password", message: "Use 128 characters or fewer." });
  });

  it("refuses a mismatch, on the second field", () => {
    expect(problem("x".repeat(12), "y".repeat(12))).toEqual({
      field: "confirm",
      message: "The passwords don't match.",
    });
  });
});
```

- [ ] **Step 2: Create `tests/unit/lib/api-client.test.ts`**

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, api, errorMessage } from "@/lib/api-client";

const reply = (response: Response) => vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

async function failure(): Promise<ApiClientError> {
  const err = await api("/things").catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  return err as ApiClientError;
}

afterEach(() => vi.unstubAllGlobals());

describe("api", () => {
  it("sends a GET with the session cookie and no body", async () => {
    reply(Response.json({}));
    await api("/things");
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/v1/things", {
      method: "GET",
      headers: undefined,
      body: undefined,
      credentials: "same-origin",
    });
  });

  it("sends a change as JSON with the session cookie", async () => {
    reply(Response.json({}));
    await api("/things/1", { method: "PATCH", body: { name: null } });
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/v1/things/1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: '{"name":null}',
      credentials: "same-origin",
    });
  });

  it("returns the parsed body", async () => {
    reply(Response.json({ id: 1 }));
    await expect(api("/things")).resolves.toEqual({ id: 1 });
  });

  it("returns undefined for a 204", async () => {
    reply(new Response(null, { status: 204 }));
    await expect(api("/things/1", { method: "DELETE" })).resolves.toBeUndefined();
  });

  it("throws the server's code, message and details", async () => {
    reply(Response.json({ error: { code: "CONFLICT", message: "Taken", details: { a: 1 } } }, { status: 409 }));
    expect(await failure()).toMatchObject({ code: "CONFLICT", message: "Taken", details: { a: 1 } });
  });

  it("accepts an error body without details", async () => {
    reply(Response.json({ error: { code: "NOT_FOUND", message: "Gone" } }, { status: 404 }));
    expect(await failure()).toMatchObject({ code: "NOT_FOUND", details: {} });
  });

  it("throws ApiClientError for a proxy's HTML 502", async () => {
    reply(new Response("<html>Bad Gateway</html>", { status: 502 }));
    const err = await failure();
    expect(err.code).toBe("INTERNAL");
    expect(errorMessage(err)).toBe("Something went wrong. Try again.");
  });

  it("throws ApiClientError for an HTML 200", async () => {
    reply(new Response("<html>Sign in to the Wi-Fi</html>"));
    expect((await failure()).code).toBe("INTERNAL");
  });

  it("throws ApiClientError when the connection is lost", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const err = await failure();
    expect(err.code).toBe("INTERNAL");
    expect(errorMessage(err)).toBe("Something went wrong. Try again.");
  });
});

describe("errorMessage", () => {
  it("prefers the first field message", () => {
    const err = new ApiClientError("VALIDATION_FAILED", "Some fields are invalid", {
      issues: [{ path: "name", message: "Enter a name" }],
    });
    expect(errorMessage(err)).toBe("Enter a name");
  });

  it("hides the wording of a server fault", () => {
    expect(errorMessage(new ApiClientError("INTERNAL", "Something went wrong", {}))).toBe(
      "Something went wrong. Try again.",
    );
  });
});
```

- [ ] **Step 3: Create `tests/unit/lib/auth-messages.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { ApiClientError } from "@/lib/api-client";
import {
  GENERIC_ERROR,
  RATE_LIMITED,
  authError,
  forgotPasswordError,
  inviteFailure,
  loginError,
  loginNotice,
  resetFailure,
} from "@/lib/auth-messages";

const WRONG = "Email or password is incorrect.";

describe("authError", () => {
  it("passes on the server's error, or null", async () => {
    await expect(authError(Promise.resolve({ error: null }))).resolves.toBeNull();
    await expect(authError(Promise.resolve({ error: { status: 401 } }))).resolves.toEqual({ status: 401 });
  });

  it("turns a lost connection into status 0", async () => {
    await expect(authError(Promise.reject(new TypeError("Failed to fetch")))).resolves.toEqual({ status: 0 });
  });
});

describe("loginError", () => {
  it.each([
    [{ status: 401, code: "INVALID_EMAIL_OR_PASSWORD" }],
    // A deactivated account: the same words as a wrong password.
    [{ status: 401, code: "FAILED_TO_CREATE_SESSION" }],
    [{ status: 400, code: "INVALID_EMAIL" }],
    [{ status: 400, code: "PASSWORD_TOO_LONG" }],
  ])("blames the credentials for %o", (error) => {
    expect(loginError(error)).toBe(WRONG);
  });

  it("names the rate limit", () => {
    expect(loginError({ status: 429 })).toBe(RATE_LIMITED);
  });

  it.each([0, 400, 403, 404, 500, 502])("does not blame the credentials for status %i", (status) => {
    expect(loginError({ status })).toBe(GENERIC_ERROR);
  });
});

describe("forgotPasswordError", () => {
  it("names the rate limit and a refused address", () => {
    expect(forgotPasswordError({ status: 429 })).toBe(RATE_LIMITED);
    expect(forgotPasswordError({ status: 400, code: "VALIDATION_ERROR" })).toBe("Enter a valid email address.");
  });

  it.each([0, 403, 500, 502])("is generic for status %i", (status) => {
    expect(forgotPasswordError({ status })).toBe(GENERIC_ERROR);
  });
});

describe("resetFailure", () => {
  it.each(["INVALID_TOKEN", "USER_NOT_FOUND"])("treats %s as a dead link", (code) => {
    expect(resetFailure({ status: 400, code })).toEqual({ kind: "link" });
  });

  it("keeps the form for a refused password", () => {
    expect(resetFailure({ status: 400, code: "PASSWORD_TOO_SHORT" })).toEqual({
      kind: "password",
      message: "Use at least 10 characters.",
    });
    expect(resetFailure({ status: 400, code: "PASSWORD_TOO_LONG" })).toEqual({
      kind: "password",
      message: "Use 128 characters or fewer.",
    });
  });

  it("keeps the form for the rate limit and for faults", () => {
    expect(resetFailure({ status: 429 })).toEqual({ kind: "form", message: RATE_LIMITED });
    expect(resetFailure({ status: 500 })).toEqual({ kind: "form", message: GENERIC_ERROR });
    expect(resetFailure({ status: 0 })).toEqual({ kind: "form", message: GENERIC_ERROR });
  });
});

describe("inviteFailure", () => {
  const issue = (path: string, message: string) =>
    new ApiClientError("VALIDATION_FAILED", "Some fields are invalid", { issues: [{ path, message }] });

  const deadLink = {
    kind: "link",
    message: "This invite link is invalid or has expired. Ask an admin for a new invite.",
  };

  it("says what to do about a dead link", () => {
    expect(inviteFailure(new ApiClientError("NOT_FOUND", "Said so", {}))).toEqual(deadLink);
  });

  it("sends someone who has an account to log in, with the server's words", () => {
    expect(inviteFailure(new ApiClientError("CONFLICT", "Said so", {}))).toEqual({ kind: "link", message: "Said so" });
  });

  it("puts a field's message on that field", () => {
    expect(inviteFailure(issue("name", "Enter a name"))).toEqual({
      kind: "field",
      field: "name",
      message: "Enter a name",
    });
    expect(inviteFailure(issue("password", "Too short"))).toMatchObject({ kind: "field", field: "password" });
  });

  it("treats a refused token as a dead link", () => {
    expect(inviteFailure(issue("token", "Too small: expected string"))).toEqual(deadLink);
  });

  it("keeps the form for anything else", () => {
    expect(inviteFailure(new ApiClientError("RATE_LIMITED", "Too many attempts. Try again later.", {}))).toEqual({
      kind: "form",
      message: "Too many attempts. Try again later.",
    });
    expect(inviteFailure(new ApiClientError("INTERNAL", "boom", {}))).toEqual({ kind: "form", message: GENERIC_ERROR });
    expect(inviteFailure(new Error("boom"))).toEqual({ kind: "form", message: GENERIC_ERROR });
  });
});

describe("loginNotice", () => {
  const notice = (query: string) => loginNotice(new URLSearchParams(query));

  it("has fixed words for a changed password and a new account", () => {
    expect(notice("reset=1")).toBe("Password changed. Log in with your new password.");
    expect(notice("created=1")).toBe("Account created. Log in.");
  });

  it("shows nothing that came from the address", () => {
    expect(notice("reset=yes&created=Call+this+number&message=hi")).toBeNull();
    expect(notice("")).toBeNull();
  });
});
```

- [ ] **Step 4: Run the tests and see them fail**

Run: `pnpm vitest run --project unit tests/unit/lib`
Expected: the three new files fail.

- [ ] **Step 5: Add the form checks to `src/lib/password-policy.ts`**

Below the two constants:

```ts
export type PasswordProblem = { field: "password" | "confirm"; message: string };

export const PASSWORD_TOO_SHORT = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
export const PASSWORD_TOO_LONG = `Use ${MAX_PASSWORD_LENGTH} characters or fewer.`;

/** What a form says before sending. The server checks the length again. */
export function passwordProblem(password: string, confirm: string): PasswordProblem | null {
  if (password.length < MIN_PASSWORD_LENGTH) return { field: "password", message: PASSWORD_TOO_SHORT };
  if (password.length > MAX_PASSWORD_LENGTH) return { field: "password", message: PASSWORD_TOO_LONG };
  if (password !== confirm) return { field: "confirm", message: "The passwords don't match." };
  return null;
}
```

- [ ] **Step 6: Create `src/lib/api-client.ts`**

```ts
export const GENERIC_ERROR = "Something went wrong. Try again.";

export class ApiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown>,
  ) {
    super(message);
  }
}

/**
 * Browser-side call to /api/v1 with the session cookie. Throws ApiClientError on non-2xx, and when
 * there is no answer or the answer is not JSON (a proxy's error page).
 */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const hasBody = init.body !== undefined;
  let res: Response;
  let data;
  try {
    res = await fetch(`/api/v1${path}`, {
      method: init.method ?? "GET",
      headers: hasBody ? { "content-type": "application/json" } : undefined,
      body: hasBody ? JSON.stringify(init.body) : undefined,
      credentials: "same-origin",
    });
    if (res.status === 204) return undefined as T;
    data = await res.json();
  } catch {
    throw new ApiClientError("INTERNAL", GENERIC_ERROR, {});
  }
  if (!res.ok) {
    throw new ApiClientError(
      data?.error?.code ?? "INTERNAL",
      data?.error?.message ?? GENERIC_ERROR,
      data?.error?.details ?? {},
    );
  }
  return data as T;
}

const firstIssue = (err: ApiClientError) =>
  (err.details.issues as { path: string; message: string }[] | undefined)?.[0];

/** The field that `errorMessage` speaks about, as the API names it. */
export function errorField(err: unknown): string | undefined {
  return err instanceof ApiClientError ? firstIssue(err)?.path : undefined;
}

/** First field-level message from a VALIDATION_FAILED error, else the error message. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiClientError && err.code !== "INTERNAL") {
    return firstIssue(err)?.message ?? err.message;
  }
  return GENERIC_ERROR;
}
```

- [ ] **Step 7: Create `src/lib/auth-messages.ts`**

```ts
// What the auth pages say for each failure. Kept apart from the pages so it can be tested.
import { ApiClientError, GENERIC_ERROR, errorMessage } from "./api-client";
import { PASSWORD_TOO_LONG, PASSWORD_TOO_SHORT } from "./password-policy";

export { GENERIC_ERROR };
export const RATE_LIMITED = "Too many attempts. Wait a few minutes and try again.";

/** A Better Auth failure. Status 0 means there was no answer. */
export type AuthError = { status: number; code?: string };

/** The error of an `authClient` call, which throws instead when the connection is lost. */
export async function authError(call: Promise<{ error: AuthError | null }>): Promise<AuthError | null> {
  try {
    return (await call).error;
  } catch {
    return { status: 0 };
  }
}

export function loginError({ status, code }: AuthError): string {
  if (status === 429) return RATE_LIMITED;
  // 401 also covers a deactivated account, which must read the same as a wrong password.
  if (status === 401 || code === "INVALID_EMAIL" || code === "PASSWORD_TOO_LONG") {
    return "Email or password is incorrect.";
  }
  return GENERIC_ERROR;
}

export function forgotPasswordError({ status, code }: AuthError): string {
  // The limit applies to every address alike, so saying so reveals nothing about accounts.
  if (status === 429) return RATE_LIMITED;
  // The address is checked before the account is looked up.
  if (code === "VALIDATION_ERROR") return "Enter a valid email address.";
  return GENERIC_ERROR;
}

export type ResetFailure = { kind: "link" } | { kind: "password" | "form"; message: string };

export function resetFailure({ status, code }: AuthError): ResetFailure {
  if (code === "INVALID_TOKEN" || code === "USER_NOT_FOUND") return { kind: "link" };
  if (code === "PASSWORD_TOO_SHORT") return { kind: "password", message: PASSWORD_TOO_SHORT };
  if (code === "PASSWORD_TOO_LONG") return { kind: "password", message: PASSWORD_TOO_LONG };
  return { kind: "form", message: status === 429 ? RATE_LIMITED : GENERIC_ERROR };
}

export type InviteFailure =
  | { kind: "link" | "form"; message: string }
  | { kind: "field"; field: "name" | "password"; message: string };

const DEAD_INVITE = "This invite link is invalid or has expired. Ask an admin for a new invite.";

/** `link` means this invite can no longer be used from here. */
export function inviteFailure(err: unknown): InviteFailure {
  const message = errorMessage(err);
  if (!(err instanceof ApiClientError)) return { kind: "form", message };
  if (err.code === "NOT_FOUND") return { kind: "link", message: DEAD_INVITE };
  // The email has an account already, so a new invite would not help.
  if (err.code === "CONFLICT") return { kind: "link", message };
  if (err.code === "VALIDATION_FAILED") {
    const field = (err.details.issues as { path: string }[] | undefined)?.[0]?.path;
    if (field === "name" || field === "password") return { kind: "field", field, message };
    // The token's own message is written for developers.
    if (field === "token") return { kind: "link", message: DEAD_INVITE };
  }
  return { kind: "form", message };
}

/** Fixed words only: never text from the address. */
export function loginNotice(params: { get(name: string): string | null }): string | null {
  if (params.get("reset") === "1") return "Password changed. Log in with your new password.";
  if (params.get("created") === "1") return "Account created. Log in.";
  return null;
}
```

- [ ] **Step 8: Create `src/lib/auth-client.ts`**

```ts
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();
```

- [ ] **Step 9: Run the tests**

Run: `pnpm test:unit`
Expected: all pass.

```bash
git add src/lib/api-client.ts src/lib/auth-client.ts src/lib/auth-messages.ts src/lib/password-policy.ts \
  tests/unit/lib/api-client.test.ts tests/unit/lib/auth-messages.test.ts tests/unit/lib/password-policy.test.ts
git commit -m 'feat(web): api client, auth client and auth page messages'
```

- [ ] **Step 10: Create `src/app/globals.css`**

Replace the scaffold's styles. One light theme; components use these colour tokens, not Tailwind's palette.

```css
@import "tailwindcss";

/* One light theme: a quiet green-grey board, near-white cards, pine ink, one marigold accent. */
@theme {
  --color-board: oklch(0.935 0.013 165);
  --color-column: oklch(0.897 0.018 165);
  --color-card: oklch(0.992 0.004 165);
  --color-line: oklch(0.875 0.016 165);
  /* Borders of controls: at least 3:1 against a card. */
  --color-line-strong: oklch(0.62 0.03 168);
  --color-ink: oklch(0.31 0.047 172);
  --color-ink-hover: oklch(0.39 0.055 172);
  --color-muted: oklch(0.47 0.033 170);
  /* Decoration only: too light to carry text or a focus ring. */
  --color-accent: oklch(0.79 0.16 73);
  --color-danger: oklch(0.5 0.18 27);
  --color-danger-soft: oklch(0.955 0.025 27);
  --color-success: oklch(0.42 0.09 155);
  --color-success-soft: oklch(0.945 0.04 155);

  --animate-rise: rise 0.35s cubic-bezier(0.2, 0.8, 0.2, 1) both;

  @keyframes rise {
    from {
      opacity: 0;
      translate: 0 0.75rem;
    }
  }
}

/* `inline`, because next/font sets its variables on <html>. Names may be in Devanagari. */
@theme inline {
  --font-sans: var(--font-hanken), system-ui, "Noto Sans Devanagari", "Kohinoor Devanagari", sans-serif;
  --font-display: var(--font-bricolage), system-ui, "Noto Sans Devanagari", "Kohinoor Devanagari", sans-serif;
}

@layer base {
  :root {
    color-scheme: light;
    accent-color: var(--color-ink);
  }

  body {
    background: var(--color-board);
    color: var(--color-ink);
  }

  h1,
  h2 {
    font-family: var(--font-display);
    text-wrap: balance;
  }
}
```

- [ ] **Step 11: Create `src/app/layout.tsx`**

Replace the scaffold's layout.

```tsx
import type { Metadata } from "next";
import { Bricolage_Grotesque, Hanken_Grotesk } from "next/font/google";
import "./globals.css";

const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin", "latin-ext"],
});

const hanken = Hanken_Grotesk({
  variable: "--font-hanken",
  subsets: ["latin", "latin-ext"],
});

export const metadata: Metadata = {
  title: "Team Board",
  description: "Team Board",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${bricolage.variable} ${hanken.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}
```

- [ ] **Step 12: Create `src/components/ui.tsx`**

```tsx
"use client";

import { useId } from "react";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
const controlBase = `inline-flex items-center justify-center gap-2 rounded-lg font-semibold disabled:cursor-default disabled:opacity-60 aria-disabled:cursor-default aria-disabled:opacity-60 ${focusRing}`;

export const buttonClass = `${controlBase} min-h-11 bg-ink px-4 py-2 text-base text-card not-aria-disabled:enabled:hover:bg-ink-hover not-aria-disabled:enabled:active:translate-y-px`;
export const secondaryButtonClass = `${controlBase} min-h-9 border border-line-strong bg-card px-3 py-1.5 text-sm not-aria-disabled:enabled:hover:bg-board not-aria-disabled:enabled:active:translate-y-px`;
export const linkClass = `rounded-sm font-semibold underline decoration-line-strong underline-offset-4 hover:decoration-ink active:text-muted ${focusRing}`;
// 16px text, so that iOS does not zoom in on focus.
const inputClass = `min-h-11 w-full rounded-lg border border-line-strong bg-card px-3 py-2 text-base aria-invalid:border-danger ${focusRing}`;

/** Three columns of cards, the middle one in the accent colour. */
function Wordmark() {
  return (
    <p className="flex items-center gap-2 font-display text-base font-bold tracking-tight">
      <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
        <rect x="1" y="2" width="5" height="12" rx="1.5" className="fill-ink" />
        <rect x="7.5" y="2" width="5" height="16" rx="1.5" className="fill-accent" />
        <rect x="14" y="2" width="5" height="9" rx="1.5" className="fill-ink" />
      </svg>
      Team Board
    </p>
  );
}

// Card heights in rem, one list per column. Decoration only, so there is no text in them.
const BACKDROP = [
  [7, 4, 9, 5],
  [4, 8, 5],
  [9, 5, 4, 7, 4],
  [5, 5, 8],
  [8, 4, 6, 5],
  [4, 9, 4],
  [6, 6, 5, 8],
];

/** A board seen from close up, running off every edge of the screen. */
function Backdrop() {
  return (
    <div aria-hidden="true" className="absolute inset-0 -z-10 hidden justify-center gap-4 overflow-clip md:flex">
      {BACKDROP.map((cards, column) => (
        <div
          key={column}
          className={`flex w-56 shrink-0 flex-col gap-3 rounded-2xl bg-column p-3 ${column % 2 ? "mbs-16" : "mbs-6"} mbe-[-2rem]`}
        >
          <div className="mbe-1 h-2.5 w-20 rounded-full bg-line" />
          {cards.map((height, card) => (
            <div key={card} style={{ blockSize: `${height}rem` }} className="shrink-0 rounded-xl bg-card/65 p-3">
              <div className="h-2 w-3/4 rounded-full bg-column" />
              <div className="mbs-2 h-2 w-1/2 rounded-full bg-column" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    // Placed from the top, not centred, so an error message does not move what is above it.
    <main className="relative isolate flex min-h-dvh items-start justify-center px-4 pbs-[clamp(1.5rem,11dvh,7rem)] pbe-8">
      <Backdrop />
      <div className="w-full max-w-sm space-y-6 rounded-2xl border border-line border-bs-4 border-bs-accent bg-card p-6 shadow-xl shadow-ink/10 motion-safe:animate-rise sm:p-8">
        <div className="space-y-4">
          <Wordmark />
          <h1 className="text-2xl/tight font-bold tracking-tight wrap-break-word">{title}</h1>
        </div>
        {children}
      </div>
    </main>
  );
}

type FieldProps = { label: string; hint?: string; error?: string };

export function Field({ label, hint, error, ...props }: FieldProps & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      <input
        id={id}
        className={inputClass}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...props}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function SelectField({
  label,
  children,
  ...props
}: { label: string } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      <select id={id} className={inputClass} {...props}>
        {children}
      </select>
    </div>
  );
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
      {children}
    </p>
  );
}

/** The full-width button of a form. Disabled while pending, so a form cannot be sent twice. */
export function SubmitButton({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className={`${buttonClass} w-full`}>
      {pending && (
        <span
          aria-hidden="true"
          className="size-4 rounded-full border-2 border-current border-bs-transparent motion-safe:animate-spin"
        />
      )}
      {children}
    </button>
  );
}
```

- [ ] **Step 13: Commit**

```bash
git add src/app/globals.css src/app/layout.tsx src/components/ui.tsx
git commit -m 'feat(web): board theme, fonts and shared form UI'
```

- [ ] **Step 14: Create `src/app/login/layout.tsx`**

The forgot-password and invite pages are client components, so each segment's metadata lives in a server layout.

```tsx
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Log in · Team Board",
  robots: { index: false },
};

export default function Layout({ children }: LayoutProps<"/login">) {
  return children;
}
```

- [ ] **Step 15: Create `src/app/forgot-password/layout.tsx`**

```tsx
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Reset your password · Team Board",
  robots: { index: false },
};

export default function Layout({ children }: LayoutProps<"/forgot-password">) {
  return children;
}
```

- [ ] **Step 16: Create `src/app/reset-password/layout.tsx`**

```tsx
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Choose a new password · Team Board",
  robots: { index: false },
  // The address holds a secret.
  referrer: "no-referrer",
};

export default function Layout({ children }: LayoutProps<"/reset-password">) {
  return children;
}
```

- [ ] **Step 17: Create `src/app/invite/[token]/layout.tsx`**

```tsx
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Create your account · Team Board",
  robots: { index: false },
  // The address holds a secret.
  referrer: "no-referrer",
};

export default function Layout({ children }: LayoutProps<"/invite/[token]">) {
  return children;
}
```

- [ ] **Step 18: Create `src/app/login/page.tsx` and `login-form.tsx`**

```tsx
import { connection } from "next/server";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  // Rendered per request, as the form reads the address. A prerendered page would be empty until its scripts load.
  await connection();
  return <LoginForm />;
}
```

`login-form.tsx`:

```tsx
"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { AuthCard, ErrorText, Field, SubmitButton, linkClass } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authError, loginError, loginNotice } from "@/lib/auth-messages";

export function LoginForm() {
  const router = useRouter();
  const notice = loginNotice(useSearchParams());
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const failed = await authError(
      authClient.signIn.email({ email: String(form.get("email")), password: String(form.get("password")) }),
    );
    if (failed) {
      setPending(false);
      setError(loginError(failed));
      return;
    }
    // Still pending: this page is on its way out.
    router.push("/");
    router.refresh();
  }

  return (
    <AuthCard title="Log in to Team Board">
      {notice && <p className="rounded-lg bg-success-soft px-3 py-2 text-sm font-medium text-success">{notice}</p>}
      {/* method="post": a submit before the script loads must not put the password in the address. */}
      <form method="post" onSubmit={onSubmit} className="space-y-4">
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
        <ErrorText>{error}</ErrorText>
        <SubmitButton pending={pending}>Log in</SubmitButton>
      </form>
      <p className="text-sm">
        <Link href="/forgot-password" className={linkClass}>
          Forgot password?
        </Link>
      </p>
    </AuthCard>
  );
}
```

- [ ] **Step 19: Create `src/app/forgot-password/page.tsx`**

```tsx
"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthCard, ErrorText, Field, SubmitButton, linkClass } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authError, forgotPasswordError } from "@/lib/auth-messages";

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const email = String(new FormData(event.currentTarget).get("email"));
    const failed = await authError(authClient.requestPasswordReset({ email, redirectTo: "/reset-password" }));
    setPending(false);
    // The server answers alike whether or not the email has an account.
    if (failed) setError(forgotPasswordError(failed));
    else setSent(true);
  }

  return (
    <AuthCard title="Reset your password">
      {sent ? (
        <p role="status">If that email has an account, we&apos;ve sent a reset link. It expires in 1 hour.</p>
      ) : (
        <form method="post" onSubmit={onSubmit} className="space-y-4">
          <Field label="Email" name="email" type="email" autoComplete="email" required />
          <ErrorText>{error}</ErrorText>
          <SubmitButton pending={pending}>Send reset link</SubmitButton>
        </form>
      )}
      <p className="text-sm">
        <Link href="/login" className={linkClass}>
          Back to log in
        </Link>
      </p>
    </AuthCard>
  );
}
```

- [ ] **Step 20: Create `src/app/reset-password/page.tsx` and `reset-form.tsx`**

```tsx
import { connection } from "next/server";
import { ResetForm } from "./reset-form";

export default async function ResetPasswordPage() {
  // Rendered per request, as the form reads the address. A prerendered page would be empty until its scripts load.
  await connection();
  return <ResetForm />;
}
```

`reset-form.tsx`:

```tsx
"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { AuthCard, ErrorText, Field, SubmitButton, linkClass } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authError, resetFailure } from "@/lib/auth-messages";
import { MIN_PASSWORD_LENGTH, type PasswordProblem, passwordProblem } from "@/lib/password-policy";

export function ResetForm() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token");
  const [deadLink, setDeadLink] = useState(!token || params.has("error"));
  const [problem, setProblem] = useState<PasswordProblem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password"));
    const found = passwordProblem(password, String(form.get("confirm")));
    setProblem(found);
    setError(null);
    if (found) return;
    setPending(true);
    const failed = await authError(authClient.resetPassword({ newPassword: password, token: token ?? "" }));
    if (!failed) {
      router.push("/login?reset=1");
      return;
    }
    setPending(false);
    const failure = resetFailure(failed);
    if (failure.kind === "link") setDeadLink(true);
    else if (failure.kind === "password") setProblem({ field: "password", message: failure.message });
    else setError(failure.message);
  }

  if (deadLink) {
    return (
      <AuthCard title="Reset your password">
        <ErrorText>This reset link is invalid or has expired.</ErrorText>
        <p className="text-sm">
          <Link href="/forgot-password" className={linkClass}>
            Request a new link
          </Link>
        </p>
      </AuthCard>
    );
  }

  const errorFor = (field: PasswordProblem["field"]) => (problem?.field === field ? problem.message : undefined);

  return (
    <AuthCard title="Choose a new password">
      <form method="post" onSubmit={onSubmit} className="space-y-4">
        <Field
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          error={errorFor("password")}
        />
        <Field
          label="Confirm password"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          error={errorFor("confirm")}
        />
        <ErrorText>{error}</ErrorText>
        <SubmitButton pending={pending}>Save password</SubmitButton>
      </form>
    </AuthCard>
  );
}
```

- [ ] **Step 21: Create `src/app/invite/[token]/page.tsx`**

```tsx
"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { AuthCard, ErrorText, Field, SubmitButton, linkClass } from "@/components/ui";
import { api } from "@/lib/api-client";
import { authClient } from "@/lib/auth-client";
import { authError, inviteFailure } from "@/lib/auth-messages";
import { MIN_PASSWORD_LENGTH, passwordProblem } from "@/lib/password-policy";

type FieldError = { field: "name" | "password" | "confirm"; message: string };

// A no-break space, so that a narrow card does not split the name over two lines.
const TITLE = "Create your Team\u00a0Board account";

export default function AcceptInvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [deadLink, setDeadLink] = useState<string | null>(null);
  const [problem, setProblem] = useState<FieldError | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name"));
    const password = String(form.get("password"));
    const found = passwordProblem(password, String(form.get("confirm")));
    setProblem(found);
    setError(null);
    if (found) return;
    setPending(true);
    let email: string;
    try {
      const accepted = await api<{ user: { email: string } }>("/invites/accept", {
        method: "POST",
        body: { token, name, password },
      });
      email = accepted.user.email;
    } catch (err) {
      setPending(false);
      const failure = inviteFailure(err);
      if (failure.kind === "link") setDeadLink(failure.message);
      else if (failure.kind === "field") setProblem(failure);
      else setError(failure.message);
      return;
    }
    // The account exists now and the link is used up, so a failed sign-in goes to the login page.
    if (await authError(authClient.signIn.email({ email, password }))) {
      router.push("/login?created=1");
      return;
    }
    router.push("/");
    router.refresh();
  }

  if (deadLink) {
    return (
      <AuthCard title={TITLE}>
        <ErrorText>{deadLink}</ErrorText>
        <p className="text-sm">
          <Link href="/login" className={linkClass}>
            Go to log in
          </Link>
        </p>
      </AuthCard>
    );
  }

  const errorFor = (field: FieldError["field"]) => (problem?.field === field ? problem.message : undefined);

  return (
    <AuthCard title={TITLE}>
      <form method="post" onSubmit={onSubmit} className="space-y-4">
        <Field label="Your name" name="name" autoComplete="name" required error={errorFor("name")} />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          error={errorFor("password")}
        />
        <Field
          label="Confirm password"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          error={errorFor("confirm")}
        />
        <ErrorText>{error}</ErrorText>
        <SubmitButton pending={pending}>Create account</SubmitButton>
      </form>
    </AuthCard>
  );
}
```

- [ ] **Step 22: Remove the starter home page and its images**

`public/.gitkeep` keeps the directory, which the Dockerfile copies.

```bash
git rm src/app/page.tsx public/file.svg public/globe.svg public/next.svg public/vercel.svg public/window.svg
mkdir -p public && touch public/.gitkeep
```

- [ ] **Step 23: Type-check, lint and build**

Run: `pnpm typecheck && pnpm lint && pnpm build`
Expected: no errors. (The home route `/` returns 404 until Task 17.)

- [ ] **Step 24: Commit**

```bash
git add src/app/login/ src/app/forgot-password/ src/app/reset-password/ src/app/invite/
git commit -m 'feat(web): login, password reset and invite acceptance pages' -- src/app
git add public/.gitkeep
git commit -m 'chore: remove unused starter images'
```

---

### Task 17: Web — app shell, home and admin pages

**Files:**
- Create: `src/lib/{admin-changes,app-errors}.ts`, `src/server/auth/guards.ts`, `src/app/(app)/{layout,page,announcer,app-nav,sign-out-button,session-refresh}.tsx`, `src/app/(app)/use-action.ts`, `src/app/(app)/admin/{layout,create-team-first}.tsx`, `src/app/(app)/admin/users/{page,invite-form,pending-invites,users-list,confirm-dialog}.tsx`, `src/app/(app)/admin/teams/{page,teams-manager}.tsx`, `src/app/(app)/admin/projects/{page,projects-manager}.tsx`
- Modify: `src/components/ui.tsx`, `vitest.config.mts`
- Test: `tests/unit/lib/{admin-changes,app-errors}.test.ts`, `tests/integration/page-guards.test.ts`

Server components read through the service functions; every change goes through `/api/v1` from client components, then `router.refresh()` re-renders the page.

Rules these pages keep:
- **Each page guards itself** with `requireUser()` or `requireAdmin()` before it reads anything. Layouts are not re-run on navigation, and a layout's redirect does not stop the page from reading data.
- **Only the fields a component needs are passed to it**, mapped one by one. An invite's token hash never reaches the browser.
- A 401 from a change goes to `/login`; a 403 shows its message. Every action disables its buttons until the refreshed page is on screen, and announces success in one `role="status"` region.
- Role and team are edited together and saved in one PATCH. Deactivating someone, and demoting an admin, ask first in a `<dialog>`.
- Only changed fields are sent. A project's deactivated default assignee stays visible, marked, and is not sent again.
- Dates are formatted on the server in the admin's time zone, or UTC, with the zone named.
- Lists are cards when narrow and share columns when wide; everything fits 320 px.

- [ ] **Step 1: Write the failing unit tests, then the rules they cover**

`tests/unit/lib/admin-changes.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { assigneeOptions, formatDateTime, projectChanges, userChanges, userConfirmation } from "@/lib/admin-changes";

describe("userChanges", () => {
  const frontDesk = { role: "front_desk", teamId: null } as const;
  const member = { role: "member", teamId: "t1" } as const;

  it("sends role and team together when a front desk user with no team becomes a member", () => {
    expect(userChanges(frontDesk, { role: "member", teamId: "t1" })).toEqual({ role: "member", teamId: "t1" });
  });

  it("sends only the changed field", () => {
    expect(userChanges(member, { role: "team_lead", teamId: "t1" })).toEqual({ role: "team_lead" });
    expect(userChanges(member, { role: "member", teamId: "t2" })).toEqual({ teamId: "t2" });
  });

  it("sends a cleared team as null", () => {
    expect(userChanges(member, { role: "front_desk", teamId: "" })).toEqual({ role: "front_desk", teamId: null });
  });

  it("is null when nothing changed", () => {
    expect(userChanges(member, { role: "member", teamId: "t1" })).toBeNull();
    expect(userChanges(frontDesk, { role: "front_desk", teamId: "" })).toBeNull();
  });
});

describe("userConfirmation", () => {
  const member = { name: "Sita", role: "member", active: true } as const;
  const admin = { name: "Ram", role: "admin", active: true } as const;

  it("asks before deactivating, and says they are logged out everywhere", () => {
    const confirmation = userConfirmation(member, { active: false });
    expect(confirmation?.title).toBe("Deactivate Sita?");
    expect(confirmation?.body).toContain("logged out everywhere");
    expect(confirmation?.body).not.toContain("invites");
    expect(confirmation?.confirmLabel).toBe("Deactivate");
  });

  it("says an admin's unused invites are cancelled for good when deactivating them", () => {
    const body = userConfirmation(admin, { active: false })?.body;
    expect(body).toContain("logged out everywhere");
    expect(body).toContain("unused invites they sent are cancelled");
    expect(body).toContain("Reactivating them does not restore");
  });

  it("asks before demoting an active admin", () => {
    const confirmation = userConfirmation(admin, { role: "member", teamId: "t1" });
    expect(confirmation?.title).toBe("Change Ram from Admin to Member?");
    expect(confirmation?.body).toContain("unused invites they sent are cancelled");
  });

  it("does not ask for other changes", () => {
    expect(userConfirmation(member, { role: "team_lead" })).toBeNull();
    expect(userConfirmation(member, { teamId: "t2" })).toBeNull();
    expect(userConfirmation({ ...member, active: false }, { active: true })).toBeNull();
    expect(userConfirmation(admin, { teamId: "t2" })).toBeNull();
    // Their invites went when they were deactivated.
    expect(userConfirmation({ ...admin, active: false }, { role: "member" })).toBeNull();
  });
});

describe("projectChanges", () => {
  const project = { name: "Shop", clientName: "Acme", teamId: "t1", defaultAssigneeId: "gone" };
  const same = { name: "Shop", clientName: "Acme", teamId: "t1", defaultAssigneeId: "gone" };

  it("is null when nothing changed, including surrounding spaces", () => {
    expect(projectChanges(project, same)).toBeNull();
    expect(projectChanges(project, { ...same, name: "  Shop " })).toBeNull();
  });

  it("leaves out an unchanged default assignee, who may be deactivated", () => {
    expect(projectChanges(project, { ...same, name: "Shop app" })).toEqual({ name: "Shop app" });
  });

  it("sends each changed field", () => {
    expect(projectChanges(project, { ...same, clientName: "Beta", teamId: "t2" })).toEqual({
      clientName: "Beta",
      teamId: "t2",
    });
    expect(projectChanges(project, { ...same, defaultAssigneeId: "" })).toEqual({ defaultAssigneeId: null });
  });

  it("sends an emptied name, so the server can refuse it", () => {
    expect(projectChanges(project, { ...same, name: "" })).toEqual({ name: "" });
  });
});

describe("assigneeOptions", () => {
  const people = [
    { id: "a", name: "Asha", active: true },
    { id: "b", name: "Bikash", active: false },
    { id: "c", name: "Chitra", active: false },
  ];

  it("offers only active people", () => {
    expect(assigneeOptions(people, null)).toEqual([{ id: "a", label: "Asha" }]);
  });

  it("keeps a deactivated current assignee, marked", () => {
    expect(assigneeOptions(people, "b")).toEqual([
      { id: "a", label: "Asha" },
      { id: "b", label: "Bikash (deactivated)" },
    ]);
  });
});

describe("formatDateTime", () => {
  const date = new Date("2027-01-04T20:30:00Z");

  it("uses UTC and says so when the user has no time zone", () => {
    expect(formatDateTime(date, null)).toBe("4 Jan 2027, 20:30 UTC");
  });

  it("uses the user's time zone and names the offset", () => {
    expect(formatDateTime(date, "Asia/Kathmandu")).toBe("5 Jan 2027, 02:15 GMT+5:45");
  });

  it("falls back to UTC for a zone this runtime does not know", () => {
    expect(formatDateTime(date, "Mars/Base")).toBe("4 Jan 2027, 20:30 UTC");
  });
});
```

`tests/unit/lib/app-errors.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { ApiClientError, GENERIC_ERROR } from "@/lib/api-client";
import { LOGOUT_FAILED, actionFailure, logOut } from "@/lib/app-errors";

describe("actionFailure", () => {
  it("treats a 401 as an expired session", () => {
    expect(actionFailure(new ApiClientError("UNAUTHENTICATED", "Log in to continue", {}))).toEqual({
      kind: "signed-out",
    });
  });

  it("shows a 403 rather than leaving the page", () => {
    expect(actionFailure(new ApiClientError("FORBIDDEN", "You don't have permission to do this", {}))).toEqual({
      kind: "message",
      message: "You don't have permission to do this",
    });
  });

  it("shows the first field message with its field, and a generic one for anything unknown", () => {
    const invalid = new ApiClientError("VALIDATION_FAILED", "Some fields are invalid", {
      issues: [{ path: "name", message: "Use 60 characters or fewer" }],
    });
    expect(actionFailure(invalid)).toEqual({ kind: "message", message: "Use 60 characters or fewer", field: "name" });
    expect(actionFailure(new TypeError("x"))).toEqual({ kind: "message", message: GENERIC_ERROR });
  });
});

describe("logOut", () => {
  it("is null once the session has ended", async () => {
    await expect(logOut(async () => ({ error: null }))).resolves.toBeNull();
  });

  it("fails when the server refuses", async () => {
    await expect(logOut(async () => ({ error: { status: 500 } }))).resolves.toBe(LOGOUT_FAILED);
  });

  it("fails when there is no connection", async () => {
    await expect(logOut(() => Promise.reject(new TypeError("fetch failed")))).resolves.toBe(LOGOUT_FAILED);
  });
});
```

`src/lib/admin-changes.ts`:

```ts
// What the admin pages send and ask before sending. Kept apart from the pages so it can be tested.
import { type Role, roleLabels } from "./roles";

export type UserPatch = { role?: Role; teamId?: string | null; active?: boolean };

/** The fields the admin changed, or null. `teamId` "" in the draft means no team. */
export function userChanges(
  current: { role: Role; teamId: string | null },
  draft: { role: Role; teamId: string },
): UserPatch | null {
  const teamId = draft.teamId || null;
  const patch: UserPatch = {};
  if (draft.role !== current.role) patch.role = draft.role;
  if (teamId !== current.teamId) patch.teamId = teamId;
  return Object.keys(patch).length ? patch : null;
}

export type Confirmation = { title: string; body: string; confirmLabel: string };

/** What to ask before sending a patch that is hard to take back, or null to send it at once. */
export function userConfirmation(
  user: { name: string; role: Role; active: boolean },
  patch: UserPatch,
): Confirmation | null {
  // A deactivated admin's invites are gone already, so only an active one has anything to lose.
  const activeAdmin = user.role === "admin" && user.active;

  if (patch.active === false) {
    const invites = activeAdmin
      ? " The unused invites they sent are cancelled. Reactivating them does not restore those invites."
      : "";
    return {
      title: `Deactivate ${user.name}?`,
      body: `They are logged out everywhere and can't log in until reactivated.${invites}`,
      confirmLabel: "Deactivate",
    };
  }
  if (activeAdmin && patch.role && patch.role !== "admin") {
    return {
      title: `Change ${user.name} from ${roleLabels.admin} to ${roleLabels[patch.role]}?`,
      body: "They can no longer manage users, teams and projects, and the unused invites they sent are cancelled. Making them an admin again does not restore those invites.",
      confirmLabel: "Change role",
    };
  }
  return null;
}

export type ProjectFields = {
  name: string;
  clientName: string;
  teamId: string;
  defaultAssigneeId: string | null;
};
export type ProjectDraft = { name: string; clientName: string; teamId: string; defaultAssigneeId: string };

/**
 * The fields the admin changed, or null. An unchanged default assignee is left out, because the
 * server refuses a deactivated one even when it is only sent again.
 */
export function projectChanges(current: ProjectFields, draft: ProjectDraft): Partial<ProjectFields> | null {
  const patch: Partial<ProjectFields> = {};
  // The server stores names trimmed.
  if (draft.name.trim() !== current.name) patch.name = draft.name;
  if (draft.clientName.trim() !== current.clientName) patch.clientName = draft.clientName;
  if (draft.teamId !== current.teamId) patch.teamId = draft.teamId;
  const defaultAssigneeId = draft.defaultAssigneeId || null;
  if (defaultAssigneeId !== current.defaultAssigneeId) patch.defaultAssigneeId = defaultAssigneeId;
  return Object.keys(patch).length ? patch : null;
}

export type Person = { id: string; name: string; active: boolean };

/** Active people, plus the current assignee if deactivated, so they do not look unassigned. */
export function assigneeOptions(people: Person[], currentId: string | null): { id: string; label: string }[] {
  return people
    .filter((person) => person.active || person.id === currentId)
    .map((person) => ({ id: person.id, label: person.active ? person.name : `${person.name} (deactivated)` }));
}

/**
 * Such as "4 Jan 2027, 20:30 UTC". The zone is always named. Call on the server: browsers may word
 * the same date differently, which breaks hydration.
 */
export function formatDateTime(date: Date, timeZone: string | null): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: zone,
      timeZoneName: "short",
    }).format(date);
  try {
    return format(timeZone ?? "UTC");
  } catch {
    return format("UTC");
  }
}
```

`src/lib/app-errors.ts`:

```ts
// How the signed-in pages react to a failed call.
import { ApiClientError, errorField, errorMessage } from "./api-client";
import { type AuthError, authError } from "./auth-messages";

export const LOGOUT_FAILED = "Logging out failed. You are still logged in. Try again.";

export type ActionFailure = { kind: "signed-out" } | { kind: "message"; message: string; field?: string };

/** `field` is the input the message is about. `signed-out` means the session has ended, so the only way on is the login page. */
export function actionFailure(err: unknown): ActionFailure {
  if (err instanceof ApiClientError && err.code === "UNAUTHENTICATED") return { kind: "signed-out" };
  return { kind: "message", message: errorMessage(err), field: errorField(err) };
}

/** Null once the session has ended, else what to say while staying on the page. */
export async function logOut(signOut: () => Promise<{ error: AuthError | null }>): Promise<string | null> {
  const failed = await authError(Promise.resolve().then(signOut));
  return failed ? LOGOUT_FAILED : null;
}
```

Run `pnpm exec vitest run --project unit tests/unit/lib`. Expected: pass.

- [ ] **Step 2: Add the page guards**

React's `cache` makes one render read the session once. Next handles the `server-only` import itself (there is no package to install), so Vitest needs an alias for it.

`vitest.config.mts`:

```diff
@@ -1,7 +1,11 @@
 import { defineConfig } from "vitest/config";
 import { fileURLToPath } from "node:url";
 
-const alias = { "@": fileURLToPath(new URL("./src", import.meta.url)) };
+const alias = {
+  "@": fileURLToPath(new URL("./src", import.meta.url)),
+  // Next handles this import itself; there is no package of that name to load.
+  "server-only": fileURLToPath(new URL("./node_modules/next/dist/compiled/server-only/empty.js", import.meta.url)),
+};
 
 export default defineConfig({
   resolve: { alias },
```

`src/server/auth/guards.ts`:

```ts
import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getSessionUser, type SessionUser } from "./session";

// Read once per render, however many layouts and pages ask.
const currentUser = cache(async () => getSessionUser(await headers()));

/**
 * Every signed-in page calls this, or `requireAdmin`, before it reads anything. A layout's check is
 * not enough: layouts are not re-run on navigation, and a layout's redirect does not stop the page.
 */
export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  return user;
}
```

- [ ] **Step 3: Share more of `src/components/ui.tsx`**

`Wordmark` is exported (and is a `span`, so it can sit in a link), `panelClass` and `PageHeading` are added, and small buttons are 44 px tall on touch screens. Server components must not import the class strings: from a `"use client"` module they are references, not strings.

```diff
@@ -6,22 +6,23 @@ const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-
 const controlBase = `inline-flex items-center justify-center gap-2 rounded-lg font-semibold disabled:cursor-default disabled:opacity-60 aria-disabled:cursor-default aria-disabled:opacity-60 ${focusRing}`;
 
 export const buttonClass = `${controlBase} min-h-11 bg-ink px-4 py-2 text-base text-card not-aria-disabled:enabled:hover:bg-ink-hover not-aria-disabled:enabled:active:translate-y-px`;
-export const secondaryButtonClass = `${controlBase} min-h-9 border border-line-strong bg-card px-3 py-1.5 text-sm not-aria-disabled:enabled:hover:bg-board not-aria-disabled:enabled:active:translate-y-px`;
+export const secondaryButtonClass = `${controlBase} min-h-9 border border-line-strong bg-card px-3 py-1.5 text-sm pointer-coarse:min-h-11 not-aria-disabled:enabled:hover:bg-board not-aria-disabled:enabled:active:translate-y-px`;
 export const linkClass = `rounded-sm font-semibold underline decoration-line-strong underline-offset-4 hover:decoration-ink active:text-muted ${focusRing}`;
+export const panelClass = "rounded-xl border border-line bg-card";
 // 16px text, so that iOS does not zoom in on focus.
 const inputClass = `min-h-11 w-full rounded-lg border border-line-strong bg-card px-3 py-2 text-base aria-invalid:border-danger ${focusRing}`;
 
 /** Three columns of cards, the middle one in the accent colour. */
-function Wordmark() {
+export function Wordmark() {
   return (
-    <p className="flex items-center gap-2 font-display text-base font-bold tracking-tight">
+    <span className="flex items-center gap-2 font-display text-base font-bold tracking-tight">
       <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
         <rect x="1" y="2" width="5" height="12" rx="1.5" className="fill-ink" />
         <rect x="7.5" y="2" width="5" height="16" rx="1.5" className="fill-accent" />
         <rect x="14" y="2" width="5" height="9" rx="1.5" className="fill-ink" />
       </svg>
       Team Board
-    </p>
+    </span>
   );
 }
 
@@ -123,6 +124,10 @@ export function SelectField({
   );
 }
 
+export function PageHeading({ children }: { children: React.ReactNode }) {
+  return <h1 className="text-2xl/tight font-bold tracking-tight wrap-anywhere">{children}</h1>;
+}
+
 export function ErrorText({ children }: { children: React.ReactNode }) {
   if (!children) return null;
   return (
```

- [ ] **Step 4: Create the app shell and home page**

`SessionRefresh` exists because pages read the session on the server, which cannot send a renewed cookie: without it a web user is signed out 7 days after signing in however active they are.

`src/app/(app)/layout.tsx`:

```tsx
import type { Metadata } from "next";
import { requireUser } from "@/server/auth/guards";
import { Announcer } from "./announcer";
import { AppNav } from "./app-nav";
import { SessionRefresh } from "./session-refresh";
import { SignOutButton } from "./sign-out-button";

export const metadata: Metadata = { robots: { index: false } };

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();

  return (
    <div className="min-h-dvh">
      <header className="border-be border-line bg-card">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 px-4 sm:px-6">
          <AppNav isAdmin={user.role === "admin"} />
          <div className="ms-auto flex min-w-0 flex-1 items-center justify-end gap-3 py-2 text-sm">
            <span className="min-w-0 text-end wrap-anywhere">{user.name}</span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <Announcer>
        <main className="mx-auto max-w-5xl px-4 pbs-6 pbe-24 sm:px-6">{children}</main>
      </Announcer>
      <SessionRefresh />
    </div>
  );
}
```

`src/app/(app)/app-nav.tsx`:

```tsx
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wordmark } from "@/components/ui";

const adminLinks = [
  { href: "/admin/users", label: "Users" },
  { href: "/admin/teams", label: "Teams" },
  { href: "/admin/projects", label: "Projects" },
];

const linkBase =
  "flex min-h-11 items-center border-bs-2 border-be-2 border-transparent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink aria-[current=page]:border-be-accent";

export function AppNav({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname();
  const current = (href: string) => (pathname === href ? "page" : undefined);

  return (
    <>
      <Link href="/" aria-current={current("/")} className={`${linkBase} shrink-0`}>
        <Wordmark />
      </Link>
      {isAdmin && (
        // On its own row on a phone.
        <nav aria-label="Admin" className="order-last flex basis-full gap-5 text-sm font-semibold sm:order-none sm:basis-auto">
          {adminLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={current(link.href)}
              className={`${linkBase} text-muted hover:text-ink active:text-ink aria-[current=page]:text-ink`}
            >
              {link.label}
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}
```

`src/app/(app)/announcer.tsx`:

```tsx
"use client";

import { createContext, useContext, useEffect, useState } from "react";

const AnnounceContext = createContext<(message: string) => void>(() => {});

/** Says that an action worked. An empty message clears the last one. */
export const useAnnounce = () => useContext(AnnounceContext);

const SHOWN_MS = 6000;

/** One status region for every page, so a message outlives the row or form that caused it. */
export function Announcer({ children }: { children: React.ReactNode }) {
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <AnnounceContext value={setMessage}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-4 inset-be-4 z-10 flex justify-center">
        {message && <Message>{message}</Message>}
      </div>
    </AnnounceContext>
  );
}

/**
 * Added a moment after the update that asked for it. A dialog that closes in that update hides the
 * status region from screen readers until then, and what is added to a hidden region is not read out.
 */
function Message({ children }: { children: string }) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShown(true));
    return () => clearTimeout(timer);
  }, []);

  if (!shown) return null;
  return (
    <p className="max-w-md rounded-lg border border-success/30 bg-success-soft px-4 py-2 text-sm font-semibold text-success shadow-lg shadow-ink/10 wrap-anywhere">
      {children}
    </p>
  );
}
```

`src/app/(app)/use-action.ts`:

```ts
"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { type ActionFailure, actionFailure } from "@/lib/app-errors";
import { useAnnounce } from "./announcer";

/**
 * One change sent to the API from a signed-in page. `pending` lasts until the page shows the result,
 * and `run` does nothing until then, so the same thing cannot be sent twice. Mark the button that
 * calls it `aria-disabled` while pending: a `disabled` button would lose the focus.
 */
export function useAction() {
  const router = useRouter();
  const announce = useAnnounce();
  const [sending, setSending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<Extract<ActionFailure, { kind: "message" }> | null>(null);
  const busy = useRef(false);
  const pending = sending || refreshing;

  /**
   * `onSuccess` is applied together with the refreshed data, so use it to close what shows the old
   * values. Clear a form inside `action` instead, before more can be typed into it.
   */
  async function run(action: () => Promise<unknown>, success: string, onSuccess?: () => void) {
    if (busy.current || pending) return;
    busy.current = true;
    setSending(true);
    setError(null);
    announce("");
    try {
      await action();
    } catch (err) {
      const failure = actionFailure(err);
      if (failure.kind === "signed-out") {
        // Still busy: this page is on its way out.
        router.replace("/login");
        router.refresh();
        return;
      }
      setError(failure);
      busy.current = false;
      setSending(false);
      return;
    }
    startRefresh(() => {
      router.refresh();
      onSuccess?.();
      announce(success);
    });
    busy.current = false;
    setSending(false);
  }

  return {
    run,
    pending,
    error: error?.message ?? null,
    errorField: error?.field,
    clearError: () => setError(null),
  };
}
```

`src/app/(app)/sign-out-button.tsx`:

```tsx
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { secondaryButtonClass } from "@/components/ui";
import { logOut } from "@/lib/app-errors";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onClick() {
    setPending(true);
    setError(null);
    const failed = await logOut(() => authClient.signOut());
    if (failed) {
      setPending(false);
      setError(failed);
      return;
    }
    // Still pending: this page is on its way out.
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="relative shrink-0">
      <button type="button" disabled={pending} className={secondaryButtonClass} onClick={onClick}>
        Log out
      </button>
      {error && (
        // Over the page, under the button, so the header does not jump.
        <p
          role="alert"
          className="absolute inset-bs-full inset-e-0 z-20 mbs-2 w-64 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-sm font-medium text-danger shadow-lg shadow-ink/10"
        >
          {error}
        </p>
      )}
    </div>
  );
}
```

`src/app/(app)/session-refresh.tsx`:

```tsx
"use client";

import { useEffect } from "react";
import { authClient } from "@/lib/auth-client";

const MIN_INTERVAL_MS = 5 * 60 * 1000;
let lastRefresh = 0;

/** Calls get-session from the browser, which renews the session and its cookie. */
export function SessionRefresh() {
  useEffect(() => {
    function refresh() {
      if (Date.now() - lastRefresh < MIN_INTERVAL_MS) return;
      lastRefresh = Date.now();
      // A failure is harmless here: the next focus tries again.
      authClient.getSession().catch(() => {});
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  return null;
}
```

`src/app/(app)/page.tsx`:

```tsx
import type { Metadata } from "next";
import { PageHeading } from "@/components/ui";
import { roleLabels } from "@/lib/roles";
import { requireUser } from "@/server/auth/guards";
import { listTeams } from "@/server/teams/service";

export const metadata: Metadata = { title: "Home · Team Board" };

export default async function HomePage() {
  const user = await requireUser();
  const team = user.teamId ? (await listTeams()).find((t) => t.id === user.teamId) : undefined;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <PageHeading>Welcome, {user.name}</PageHeading>
        <p className="text-sm text-muted wrap-anywhere">
          {team ? `${roleLabels[user.role]} · ${team.name}` : roleLabels[user.role]}
        </p>
      </div>
      <section className="rounded-xl border border-dashed border-line-strong bg-column/50 px-4 py-10 text-center text-sm text-muted">
        Your team boards and the cards assigned to you will appear here.
      </section>
    </div>
  );
}
```

- [ ] **Step 5: Create the admin pages**

`src/app/(app)/admin/layout.tsx`:

```tsx
import { requireAdmin } from "@/server/auth/guards";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  await requireAdmin();
  return children;
}
```

`src/app/(app)/admin/create-team-first.tsx`:

```tsx
import Link from "next/link";

export function CreateTeamFirst({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-sm text-muted">
      There are no teams yet.{" "}
      <Link href="/admin/teams" className="font-semibold text-ink underline underline-offset-4">
        Create a team
      </Link>{" "}
      {children}
    </p>
  );
}
```

`src/app/(app)/admin/users/page.tsx`:

```tsx
import type { Metadata } from "next";
import { PageHeading } from "@/components/ui";
import { formatDateTime } from "@/lib/admin-changes";
import { requireAdmin } from "@/server/auth/guards";
import { listPendingInvites } from "@/server/invites/service";
import { listTeams } from "@/server/teams/service";
import { listUsers } from "@/server/users/service";
import { InviteForm } from "./invite-form";
import { PendingInvites } from "./pending-invites";
import { UsersList } from "./users-list";

export const metadata: Metadata = { title: "Users · Team Board" };

export default async function UsersPage() {
  const me = await requireAdmin();
  const [users, invites, teams] = await Promise.all([
    listUsers({ includeInactive: true }),
    listPendingInvites(),
    listTeams(),
  ]);
  const timeZone = users.find((u) => u.id === me.id)?.timeZone ?? null;

  // Only what the browser needs: field by field, never a whole row.
  return (
    <div className="space-y-8">
      <PageHeading>Users</PageHeading>
      <InviteForm teams={teams.map(({ id, name }) => ({ id, name }))} />
      <PendingInvites
        invites={invites.map((invite) => ({
          id: invite.id,
          email: invite.email,
          role: invite.role,
          teamName: teams.find((t) => t.id === invite.teamId)?.name ?? null,
          expired: invite.expired,
          expires: formatDateTime(invite.expiresAt, timeZone),
        }))}
      />
      <UsersList
        users={users.map(({ id, name, email, role, teamId, active }) => ({ id, name, email, role, teamId, active }))}
        teams={teams.map(({ id, name }) => ({ id, name }))}
        currentUserId={me.id}
      />
    </div>
  );
}
```

`src/app/(app)/admin/users/invite-form.tsx`:

```tsx
"use client";

import { useState } from "react";
import { ErrorText, Field, SelectField, buttonClass, panelClass } from "@/components/ui";
import { api } from "@/lib/api-client";
import { type Role, roleLabels, roleRequiresTeam, roles } from "@/lib/roles";
import { useAction } from "../../use-action";
import { CreateTeamFirst } from "../create-team-first";

const EMPTY = { email: "", role: "member" as Role, teamId: "" };

export function InviteForm({ teams }: { teams: { id: string; name: string }[] }) {
  const { run, pending, error } = useAction();
  const [draft, setDraft] = useState(EMPTY);
  const needsTeam = roleRequiresTeam(draft.role);

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const { email, role, teamId } = draft;
    void run(async () => {
      await api("/invites", { method: "POST", body: { email, role, teamId: teamId || null } });
      setDraft(EMPTY);
    }, `Invite sent to ${email}`);
  }

  return (
    <form aria-label="Invite someone" method="post" onSubmit={onSubmit} className={`${panelClass} space-y-4 p-4`}>
      <h2 className="text-lg font-bold">Invite someone</h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] items-end gap-4">
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="off"
          required
          value={draft.email}
          onChange={(e) => setDraft({ ...draft, email: e.target.value })}
        />
        <SelectField
          label="Role"
          name="role"
          value={draft.role}
          onChange={(e) => setDraft({ ...draft, role: e.target.value as Role })}
        >
          {roles.map((r) => (
            <option key={r} value={r}>
              {roleLabels[r]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Team"
          name="teamId"
          required={needsTeam}
          value={draft.teamId}
          onChange={(e) => setDraft({ ...draft, teamId: e.target.value })}
        >
          <option value="" disabled={needsTeam}>
            {needsTeam ? "Choose a team" : "No team"}
          </option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </SelectField>
        <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
          Send invite
        </button>
      </div>
      {teams.length === 0 && <CreateTeamFirst>before inviting a team lead or member.</CreateTeamFirst>}
      <ErrorText>{error}</ErrorText>
    </form>
  );
}
```

`src/app/(app)/admin/users/pending-invites.tsx`:

```tsx
"use client";

import { useRef } from "react";
import { ErrorText, panelClass, secondaryButtonClass } from "@/components/ui";
import { api } from "@/lib/api-client";
import { type Role, roleLabels } from "@/lib/roles";
import { useAction } from "../../use-action";

type Invite = {
  id: string;
  email: string;
  role: Role;
  teamName: string | null;
  expired: boolean;
  expires: string;
};

export function PendingInvites({ invites }: { invites: Invite[] }) {
  const heading = useRef<HTMLHeadingElement>(null);

  return (
    <section className="space-y-3">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-bold">
        Pending invites
      </h2>
      {invites.length === 0 ? (
        <p className="text-sm text-muted">No pending invites.</p>
      ) : (
        <>
          <ul className={`${panelClass} divide-y divide-line`}>
            {invites.map((invite) => (
              <InviteRow key={invite.id} invite={invite} onRevoked={() => heading.current?.focus()} />
            ))}
          </ul>
          <p className="text-sm text-muted">To resend an invite, invite the same email again.</p>
        </>
      )}
    </section>
  );
}

/** `onRevoked` takes the focus, which would be lost with the row. */
function InviteRow({ invite, onRevoked }: { invite: Invite; onRevoked: () => void }) {
  const { run, pending, error } = useAction();

  return (
    <li className="space-y-2 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <p className="font-semibold wrap-anywhere">{invite.email}</p>
          <p className="text-muted wrap-anywhere">
            {invite.teamName ? `${roleLabels[invite.role]} · ${invite.teamName}` : roleLabels[invite.role]}
          </p>
        </div>
        <p className={`tabular-nums ${invite.expired ? "font-semibold text-danger" : "text-muted"}`}>
          {invite.expired ? "Expired" : "Expires"} {invite.expires}
        </p>
        <button
          type="button"
          aria-disabled={pending}
          className={secondaryButtonClass}
          aria-label={`Revoke invite for ${invite.email}`}
          onClick={() =>
            run(() => api(`/invites/${invite.id}`, { method: "DELETE" }), `Invite for ${invite.email} revoked`, onRevoked)
          }
        >
          Revoke
        </button>
      </div>
      <ErrorText>{error}</ErrorText>
    </li>
  );
}
```

`src/app/(app)/admin/users/users-list.tsx`:

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText, SelectField, buttonClass, panelClass, secondaryButtonClass } from "@/components/ui";
import { type Confirmation, type UserPatch, userChanges, userConfirmation } from "@/lib/admin-changes";
import { api } from "@/lib/api-client";
import { type Role, roleLabels, roleRequiresTeam, roles } from "@/lib/roles";
import { useAction } from "../../use-action";
import { CreateTeamFirst } from "../create-team-first";
import { ConfirmDialog } from "./confirm-dialog";

type User = { id: string; name: string; email: string; role: Role; teamId: string | null; active: boolean };
type Team = { id: string; name: string };

// Cards when narrow; from @3xl one table-like grid whose rows share the columns.
const rowClass = "gap-x-4 gap-y-2 px-4 py-3 @3xl:col-span-full @3xl:grid @3xl:grid-cols-subgrid @3xl:items-center";

export function UsersList({ users, teams, currentUserId }: { users: User[]; teams: Team[]; currentUserId: string }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">People</h2>
      <div className="@container">
        <div
          className={`${panelClass} overflow-clip text-sm @3xl:grid @3xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto_auto]`}
        >
          <div aria-hidden="true" className={`${rowClass} hidden border-be border-line bg-column/60 font-semibold`}>
            <span>Name</span>
            <span>Role</span>
            <span>Team</span>
            <span>Status</span>
          </div>
          <ul className="divide-y divide-line @3xl:col-span-full @3xl:grid @3xl:grid-cols-subgrid">
            {users.map((user) => (
              <UserRow key={user.id} user={user} teams={teams} isSelf={user.id === currentUserId} />
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

type Asking = { patch: UserPatch; confirmation: Confirmation; success: string };

function UserRow({ user, teams, isSelf }: { user: User; teams: Team[]; isSelf: boolean }) {
  const { run, pending, error, clearError } = useAction();
  // The values the edit started from, so only what the admin changed is sent.
  const [editing, setEditing] = useState<User | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const activeButton = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<"edit" | "active" | null>(null);

  // Back to the button that was used, once it is on screen and enabled again.
  useEffect(() => {
    if (editing || asking || pending || !focusNext.current) return;
    (focusNext.current === "edit" ? editButton : activeButton).current?.focus();
    focusNext.current = null;
  }, [editing, asking, pending]);

  function close() {
    setAsking(null);
    setEditing(null);
  }

  function send(patch: UserPatch, success: string) {
    void run(() => api(`/users/${user.id}`, { method: "PATCH", body: patch }), success, close);
  }

  /** Sends the patch, after asking if it is hard to take back. */
  function submit(patch: UserPatch, success: string) {
    const confirmation = userConfirmation(user, patch);
    clearError();
    if (confirmation) setAsking({ patch, confirmation, success });
    else send(patch, success);
  }

  function toggleActive() {
    focusNext.current = "active";
    if (user.active) return submit({ active: false }, `${user.name} deactivated`);
    const note = user.role === "admin" ? ". Invites cancelled earlier stay cancelled." : "";
    submit({ active: true }, `${user.name} reactivated${note}`);
  }

  const teamName = teams.find((t) => t.id === user.teamId)?.name;

  return (
    <li className={`${rowClass} ${user.active ? "" : "bg-board/60 text-muted"}`}>
      {editing ? (
        <EditUser
          original={editing}
          teams={teams}
          isSelf={isSelf}
          pending={pending}
          error={asking ? null : error}
          onCancel={() => {
            clearError();
            setEditing(null);
          }}
          onSave={(patch) => {
            if (patch) return submit(patch, `Saved changes to ${user.name}`);
            clearError();
            setEditing(null);
          }}
        />
      ) : (
        <>
          <div className="min-w-0">
            <p className="text-base font-semibold wrap-anywhere">
              {user.name}
              {isSelf && <span className="ms-2 rounded-md bg-column px-1.5 py-0.5 text-xs">You</span>}
            </p>
            <p className="text-muted wrap-anywhere">{user.email}</p>
          </div>
          {/* One line on a card; three columns in the grid. */}
          <div className="mbs-2 flex flex-wrap gap-x-3 gap-y-1 @3xl:contents">
            <p>{roleLabels[user.role]}</p>
            <p className="min-w-0 wrap-anywhere">{teamName ?? <span className="text-muted">No team</span>}</p>
            <p className={user.active ? "" : "font-semibold"}>{user.active ? "Active" : "Deactivated"}</p>
          </div>
          <div className="mbs-3 flex flex-wrap gap-2 @3xl:mbs-0 @3xl:justify-end">
            <button
              ref={editButton}
              type="button"
              disabled={pending}
              className={secondaryButtonClass}
              aria-label={`Edit ${user.name}`}
              onClick={() => {
                clearError();
                focusNext.current = "edit";
                setEditing(user);
              }}
            >
              Edit
            </button>
            {!isSelf && (
              <button
                ref={activeButton}
                type="button"
                disabled={pending}
                className={`${secondaryButtonClass} min-w-28`}
                aria-label={`${user.active ? "Deactivate" : "Reactivate"} ${user.name}`}
                onClick={toggleActive}
              >
                {user.active ? "Deactivate" : "Reactivate"}
              </button>
            )}
          </div>
          {isSelf && (
            <p className="mbs-2 text-muted @3xl:col-span-full @3xl:mbs-0">
              You can&apos;t change your own role or deactivate yourself.
            </p>
          )}
          {!asking && error && (
            <div className="mbs-2 @3xl:col-span-full @3xl:mbs-0">
              <ErrorText>{error}</ErrorText>
            </div>
          )}
        </>
      )}
      {asking && (
        <ConfirmDialog
          confirmation={asking.confirmation}
          pending={pending}
          error={error}
          onConfirm={() => send(asking.patch, asking.success)}
          onCancel={() => {
            clearError();
            setAsking(null);
          }}
        />
      )}
    </li>
  );
}

type EditProps = {
  original: User;
  teams: Team[];
  isSelf: boolean;
  pending: boolean;
  error: string | null;
  onSave: (patch: UserPatch | null) => void;
  onCancel: () => void;
};

/** Role and team together, because the API refuses a role that needs a team without one. */
function EditUser({ original, teams, isSelf, pending, error, onSave, onCancel }: EditProps) {
  const [role, setRole] = useState(original.role);
  const [teamId, setTeamId] = useState(original.teamId ?? "");
  const needsTeam = roleRequiresTeam(role);

  return (
    <form
      aria-label={`Edit ${original.name}`}
      method="post"
      className="space-y-3 @3xl:col-span-full"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(userChanges(original, { role, teamId }));
      }}
    >
      <div>
        <p className="text-base font-semibold wrap-anywhere">{original.name}</p>
        <p className="text-muted wrap-anywhere">{original.email}</p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] items-end gap-3">
        <SelectField
          label="Role"
          name="role"
          value={role}
          disabled={isSelf}
          autoFocus={!isSelf}
          onChange={(e) => setRole(e.target.value as Role)}
        >
          {roles.map((r) => (
            <option key={r} value={r}>
              {roleLabels[r]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Team"
          name="teamId"
          value={teamId}
          required={needsTeam}
          autoFocus={isSelf}
          onChange={(e) => setTeamId(e.target.value)}
        >
          <option value="" disabled={needsTeam}>
            {needsTeam ? "Choose a team" : "No team"}
          </option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </SelectField>
        <div className="flex gap-2">
          <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
            Save
          </button>
          <button type="button" disabled={pending} className={`${secondaryButtonClass} min-h-11`} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
      {isSelf && <p className="text-muted">You can&apos;t change your own role or deactivate yourself.</p>}
      {needsTeam && teams.length === 0 && <CreateTeamFirst>before choosing this role.</CreateTeamFirst>}
      <ErrorText>{error}</ErrorText>
    </form>
  );
}
```

`src/app/(app)/admin/users/confirm-dialog.tsx`:

```tsx
"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { ErrorText, buttonClass, secondaryButtonClass } from "@/components/ui";
import type { Confirmation } from "@/lib/admin-changes";

type Props = {
  confirmation: Confirmation;
  pending: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
};

/** A modal question. It is open for as long as it is rendered. */
export function ConfirmDialog({ confirmation, pending, error, onConfirm, onCancel }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      // Escape. Ignored while the change is being sent.
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
      // A browser may close it all the same on a second Escape.
      onClose={() => {
        if (!ref.current?.open) onCancel();
      }}
      className="m-auto w-[min(100%_-_2rem,28rem)] rounded-2xl border border-line border-bs-4 border-bs-accent bg-card p-5 text-ink shadow-xl shadow-ink/20 backdrop:bg-ink/40"
    >
      <div className="space-y-4">
        <h2 id={`${id}-title`} className="text-lg font-bold wrap-anywhere">
          {confirmation.title}
        </h2>
        <p id={`${id}-body`} className="text-sm">
          {confirmation.body}
        </p>
        <ErrorText>{error}</ErrorText>
        <div className="flex flex-wrap justify-end gap-2">
          {/* First, so that it takes the focus. */}
          <button type="button" disabled={pending} className={`${secondaryButtonClass} min-h-11`} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" aria-disabled={pending} aria-busy={pending} className={buttonClass} onClick={onConfirm}>
            {confirmation.confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
```

`src/app/(app)/admin/teams/page.tsx`:

```tsx
import type { Metadata } from "next";
import { PageHeading } from "@/components/ui";
import { requireAdmin } from "@/server/auth/guards";
import { listTeams } from "@/server/teams/service";
import { TeamsManager } from "./teams-manager";

export const metadata: Metadata = { title: "Teams · Team Board" };

export default async function TeamsPage() {
  await requireAdmin();
  const teams = await listTeams();
  return (
    <div className="space-y-6">
      <PageHeading>Teams</PageHeading>
      <TeamsManager teams={teams.map(({ id, name }) => ({ id, name }))} />
    </div>
  );
}
```

`src/app/(app)/admin/teams/teams-manager.tsx`:

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText, Field, buttonClass, panelClass, secondaryButtonClass } from "@/components/ui";
import { api } from "@/lib/api-client";
import { useAction } from "../../use-action";

type Team = { id: string; name: string };

export function TeamsManager({ teams }: { teams: Team[] }) {
  return (
    <div className="space-y-6">
      <CreateTeam />
      {teams.length === 0 ? (
        <p className="text-sm text-muted">No teams yet.</p>
      ) : (
        <ul className={`${panelClass} divide-y divide-line`}>
          {teams.map((team) => (
            <TeamRow key={team.id} team={team} />
          ))}
        </ul>
      )}
    </div>
  );
}

function CreateTeam() {
  const { run, pending, error } = useAction();
  const [name, setName] = useState("");

  return (
    <form
      aria-label="Create team"
      method="post"
      className={`${panelClass} space-y-3 p-4`}
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          await api("/teams", { method: "POST", body: { name } });
          setName("");
        }, `Team ${name.trim()} created`);
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <Field label="New team name" name="name" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
          Create team
        </button>
      </div>
      <ErrorText>{error}</ErrorText>
    </form>
  );
}

function TeamRow({ team }: { team: Team }) {
  const { run, pending, error, clearError } = useAction();
  const [editing, setEditing] = useState<{ from: string; name: string } | null>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    if (editing || pending || !refocus.current) return;
    renameButton.current?.focus();
    refocus.current = false;
  }, [editing, pending]);

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const { from, name } = editing;
    if (name.trim() === from) {
      clearError();
      return setEditing(null);
    }
    void run(
      () => api(`/teams/${team.id}`, { method: "PATCH", body: { name } }),
      `Team renamed to ${name.trim()}`,
      () => setEditing(null),
    );
  }

  return (
    <li className="space-y-2 px-4 py-3 text-sm">
      {editing ? (
        <form method="post" className="flex flex-wrap items-end gap-3" onSubmit={save}>
          <div className="min-w-0 flex-1 basis-56">
            <Field
              label={`New name for ${editing.from}`}
              name="name"
              required
              autoFocus
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
              Save
            </button>
            <button
              type="button"
              disabled={pending}
              className={`${secondaryButtonClass} min-h-11`}
              onClick={() => {
                clearError();
                setEditing(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0 text-base font-semibold wrap-anywhere">{team.name}</span>
          <button
            ref={renameButton}
            type="button"
            disabled={pending}
            className={secondaryButtonClass}
            aria-label={`Rename ${team.name}`}
            onClick={() => {
              clearError();
              refocus.current = true;
              setEditing({ from: team.name, name: team.name });
            }}
          >
            Rename
          </button>
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </li>
  );
}
```

`src/app/(app)/admin/projects/page.tsx`:

```tsx
import type { Metadata } from "next";
import { PageHeading } from "@/components/ui";
import { requireAdmin } from "@/server/auth/guards";
import { listProjects } from "@/server/projects/service";
import { listTeams } from "@/server/teams/service";
import { listUsers } from "@/server/users/service";
import { ProjectsManager } from "./projects-manager";

export const metadata: Metadata = { title: "Projects · Team Board" };

export default async function ProjectsPage() {
  await requireAdmin();
  const [projects, teams, users] = await Promise.all([
    listProjects({ includeArchived: true }),
    listTeams(),
    listUsers({ includeInactive: true }),
  ]);
  // Deactivated people are needed only where they are still someone's default assignee.
  const assigned = new Set(projects.map((p) => p.defaultAssigneeId));

  return (
    <div className="space-y-6">
      <PageHeading>Projects</PageHeading>
      <ProjectsManager
        projects={projects.map((p) => ({
          id: p.id,
          name: p.name,
          clientName: p.clientName,
          teamId: p.teamId,
          defaultAssigneeId: p.defaultAssigneeId,
          archived: p.archivedAt !== null,
        }))}
        teams={teams.map(({ id, name }) => ({ id, name }))}
        people={users
          .filter((u) => u.active || assigned.has(u.id))
          .map(({ id, name, active }) => ({ id, name, active }))}
      />
    </div>
  );
}
```

`src/app/(app)/admin/projects/projects-manager.tsx`:

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText, Field, SelectField, buttonClass, panelClass, secondaryButtonClass } from "@/components/ui";
import { type Person, type ProjectDraft, assigneeOptions, projectChanges } from "@/lib/admin-changes";
import { api } from "@/lib/api-client";
import { useAction } from "../../use-action";
import { CreateTeamFirst } from "../create-team-first";

type Project = {
  id: string;
  name: string;
  clientName: string;
  teamId: string;
  defaultAssigneeId: string | null;
  archived: boolean;
};
type Team = { id: string; name: string };
type Choices = { teams: Team[]; people: Person[] };

// Cards when narrow; from @3xl one table-like grid whose rows share the columns.
const rowClass = "gap-x-4 gap-y-2 px-4 py-3 @3xl:col-span-full @3xl:grid @3xl:grid-cols-subgrid @3xl:items-center";

export function ProjectsManager({ projects, teams, people }: { projects: Project[] } & Choices) {
  return (
    <div className="space-y-6">
      <CreateProject teams={teams} people={people} />
      {projects.length === 0 ? (
        <p className="text-sm text-muted">No projects yet.</p>
      ) : (
        <div className="@container">
          <div
            className={`${panelClass} overflow-clip text-sm @3xl:grid @3xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto]`}
          >
            <div aria-hidden="true" className={`${rowClass} hidden border-be border-line bg-column/60 font-semibold`}>
              <span>Project and client</span>
              <span>Team</span>
              <span>Default assignee</span>
            </div>
            <ul className="divide-y divide-line @3xl:col-span-full @3xl:grid @3xl:grid-cols-subgrid">
              {projects.map((project) => (
                <ProjectRow key={project.id} project={project} teams={teams} people={people} />
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

const EMPTY: ProjectDraft = { name: "", clientName: "", teamId: "", defaultAssigneeId: "" };

type InputsProps = Choices & {
  draft: ProjectDraft;
  onChange: (draft: ProjectDraft) => void;
  /** The assignee already stored, offered even if deactivated. */
  currentAssigneeId: string | null;
  autoFocus?: boolean;
  error: string | null;
  errorField?: string;
};

// The two inputs share their messages, such as "Enter a name", so each shows its own.
const ownsError = (field?: string) => field === "name" || field === "clientName";

function ProjectInputs({
  draft,
  onChange,
  teams,
  people,
  currentAssigneeId,
  autoFocus,
  error,
  errorField,
}: InputsProps) {
  const errorFor = (field: keyof ProjectDraft) => (error && errorField === field ? error : undefined);
  const set = (field: keyof ProjectDraft) => (e: { target: { value: string } }) =>
    onChange({ ...draft, [field]: e.target.value });

  return (
    <>
      <Field
        label="Project name"
        name="name"
        required
        autoFocus={autoFocus}
        value={draft.name}
        onChange={set("name")}
        error={errorFor("name")}
      />
      <Field
        label="Client"
        name="clientName"
        required
        value={draft.clientName}
        onChange={set("clientName")}
        error={errorFor("clientName")}
      />
      <SelectField label="Team" name="teamId" required value={draft.teamId} onChange={set("teamId")}>
        <option value="" disabled>
          Choose a team
        </option>
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Default assignee"
        name="defaultAssigneeId"
        value={draft.defaultAssigneeId}
        onChange={set("defaultAssigneeId")}
      >
        <option value="">Nobody</option>
        {assigneeOptions(people, currentAssigneeId).map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </SelectField>
    </>
  );
}

const inputsGrid = "grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] items-start gap-3";

function CreateProject({ teams, people }: Choices) {
  const { run, pending, error, errorField } = useAction();
  const [draft, setDraft] = useState(EMPTY);

  return (
    <form
      aria-label="Create project"
      method="post"
      className={`${panelClass} space-y-4 p-4`}
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          await api("/projects", {
            method: "POST",
            body: { ...draft, defaultAssigneeId: draft.defaultAssigneeId || null },
          });
          setDraft(EMPTY);
        }, `Project ${draft.name.trim()} created`);
      }}
    >
      <h2 className="text-lg font-bold">New project</h2>
      <div className={inputsGrid}>
        <ProjectInputs
          draft={draft}
          onChange={setDraft}
          teams={teams}
          people={people}
          currentAssigneeId={null}
          error={error}
          errorField={errorField}
        />
        <button
          type="submit"
          disabled={teams.length === 0}
          aria-disabled={pending}
          aria-busy={pending}
          className={`${buttonClass} self-end`}
        >
          Create project
        </button>
      </div>
      {teams.length === 0 && <CreateTeamFirst>before creating a project.</CreateTeamFirst>}
      <ErrorText>{ownsError(errorField) ? null : error}</ErrorText>
    </form>
  );
}

function ProjectRow({ project, teams, people }: { project: Project } & Choices) {
  const { run, pending, error, errorField, clearError } = useAction();
  // `from` is what the edit started from, so only what the admin changed is sent.
  const [editing, setEditing] = useState<{ from: Project; draft: ProjectDraft } | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    if (editing || pending || !refocus.current) return;
    editButton.current?.focus();
    refocus.current = false;
  }, [editing, pending]);

  const patch = (body: object, success: string, onSuccess?: () => void) =>
    run(() => api(`/projects/${project.id}`, { method: "PATCH", body }), success, onSuccess);

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const changes = projectChanges(editing.from, editing.draft);
    if (!changes) {
      clearError();
      return setEditing(null);
    }
    void patch(changes, `Saved changes to ${editing.draft.name.trim()}`, () => setEditing(null));
  }

  const teamName = teams.find((t) => t.id === project.teamId)?.name ?? "Unknown team";
  const assignee = assigneeOptions(people, project.defaultAssigneeId).find((o) => o.id === project.defaultAssigneeId);

  return (
    <li className={`${rowClass} ${project.archived ? "bg-board/60 text-muted" : ""}`}>
      {editing ? (
        <form
          aria-label={`Edit ${editing.from.name}`}
          method="post"
          className="space-y-3 @3xl:col-span-full"
          onSubmit={save}
        >
          <div className={inputsGrid}>
            <ProjectInputs
              draft={editing.draft}
              onChange={(draft) => setEditing({ ...editing, draft })}
              teams={teams}
              people={people}
              currentAssigneeId={editing.from.defaultAssigneeId}
              autoFocus
              error={error}
              errorField={errorField}
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
              Save
            </button>
            <button
              type="button"
              disabled={pending}
              className={`${secondaryButtonClass} min-h-11`}
              onClick={() => {
                clearError();
                setEditing(null);
              }}
            >
              Cancel
            </button>
          </div>
          <ErrorText>{ownsError(errorField) ? null : error}</ErrorText>
        </form>
      ) : (
        <>
          <div className="min-w-0">
            <p className="text-base font-semibold wrap-anywhere">
              {project.name}
              {project.archived && <span className="ms-2 rounded-md bg-column px-1.5 py-0.5 text-xs">Archived</span>}
            </p>
            <p className="text-muted wrap-anywhere">{project.clientName}</p>
          </div>
          <p className="mbs-2 min-w-0 wrap-anywhere @3xl:mbs-0">
            <span className="text-muted @3xl:sr-only">Team: </span>
            {teamName}
          </p>
          <p className="min-w-0 wrap-anywhere">
            <span className="text-muted @3xl:sr-only">Default assignee: </span>
            {assignee?.label ?? <span className="text-muted">Nobody</span>}
          </p>
          <div className="mbs-3 flex flex-wrap gap-2 @3xl:mbs-0 @3xl:justify-end">
            <button
              ref={editButton}
              type="button"
              disabled={pending}
              className={secondaryButtonClass}
              aria-label={`Edit ${project.name}`}
              onClick={() => {
                clearError();
                refocus.current = true;
                setEditing({
                  from: project,
                  draft: { ...project, defaultAssigneeId: project.defaultAssigneeId ?? "" },
                });
              }}
            >
              Edit
            </button>
            <button
              type="button"
              aria-disabled={pending}
              className={`${secondaryButtonClass} min-w-20`}
              aria-label={`${project.archived ? "Restore" : "Archive"} ${project.name}`}
              onClick={() =>
                patch({ archived: !project.archived }, `${project.name} ${project.archived ? "restored" : "archived"}`)
              }
            >
              {project.archived ? "Restore" : "Archive"}
            </button>
          </div>
          {error && (
            <div className="mbs-2 @3xl:col-span-full @3xl:mbs-0">
              <ErrorText>{error}</ErrorText>
            </div>
          )}
        </>
      )}
    </li>
  );
}
```

- [ ] **Step 6: Test the guards**

`tests/integration/page-guards.test.ts`:

```ts
import { readdirSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import UsersPage from "@/app/(app)/admin/users/page";
import { db } from "@/db/client";
import { invites, user } from "@/db/schema";
import { requireAdmin, requireUser } from "@/server/auth/guards";
import { listPendingInvites } from "@/server/invites/service";
import { listProjects } from "@/server/projects/service";
import { listTeams } from "@/server/teams/service";
import { listUsers } from "@/server/users/service";
import { loginAs } from "./helpers/users";

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => request.headers }));

// The real functions, watched.
vi.mock("@/server/invites/service", { spy: true });
vi.mock("@/server/projects/service", { spy: true });
vi.mock("@/server/teams/service", { spy: true });
vi.mock("@/server/users/service", { spy: true });

const APP_DIR = path.resolve("src/app");

/** Every page, as its folder inside src/app. */
const pages = readdirSync(APP_DIR, { recursive: true, encoding: "utf8" })
  .filter((file) => /^page\.[jt]sx?$/.test(path.basename(file)))
  .map((file) => path.dirname(file))
  .sort();

/** Pages that anyone may open. Every other page is tested as one that needs a session. */
const PUBLIC_PAGES = ["forgot-password", "invite/[token]", "login", "reset-password"];
const signedInPages = pages.filter((page) => !PUBLIC_PAGES.includes(page));
const adminPages = signedInPages.filter((page) => page.split("/").includes("admin"));

async function openPage(page: string): Promise<unknown> {
  const { default: Page } = await import(path.join(APP_DIR, page, "page"));
  return Page({ params: Promise.resolve({}), searchParams: Promise.resolve({}) });
}

/** What `redirect` throws: the digest holds the target. */
const redirectTo = (path: string) => ({ digest: expect.stringContaining(`;${path};`) });

beforeEach(() => {
  request.headers = new Headers();
});

describe("page guards", () => {
  it("sends a signed-out visitor to the login page", async () => {
    await expect(requireUser()).rejects.toMatchObject(redirectTo("/login"));
    await expect(requireAdmin()).rejects.toMatchObject(redirectTo("/login"));
  });

  it.each(["team_lead", "member", "front_desk"] as const)("sends a %s from admin pages to home", async (role) => {
    const { user, headers } = await loginAs(role);
    request.headers = new Headers(headers);
    await expect(requireUser()).resolves.toMatchObject({ id: user.id, role });
    await expect(requireAdmin()).rejects.toMatchObject(redirectTo("/"));
  });

  it("lets an admin through", async () => {
    const { user, headers } = await loginAs("admin");
    request.headers = new Headers(headers);
    await expect(requireAdmin()).resolves.toMatchObject({ id: user.id });
  });
});

describe("signed-in pages", () => {
  const reads = () => [listUsers, listTeams, listProjects, listPendingInvites];

  beforeEach(() => vi.clearAllMocks());

  it("finds the pages", () => {
    expect(pages).toEqual(expect.arrayContaining([...PUBLIC_PAGES, "(app)"]));
    expect(adminPages).toEqual(expect.arrayContaining(["(app)/admin/users"]));
  });

  it.each(signedInPages)("%s sends a signed-out visitor to login before reading anything", async (page) => {
    await expect(openPage(page)).rejects.toMatchObject(redirectTo("/login"));
    for (const read of reads()) expect(read).not.toHaveBeenCalled();
  });

  it.each(adminPages)("%s sends a member home before reading anything", async (page) => {
    const { headers } = await loginAs("member");
    request.headers = new Headers(headers);
    vi.clearAllMocks();
    await expect(openPage(page)).rejects.toMatchObject(redirectTo("/"));
    for (const read of reads()) expect(read).not.toHaveBeenCalled();
  });

  it("gives the browser no invite token hash, and shows expiry in the admin's time zone", async () => {
    const { user: admin, headers } = await loginAs("admin");
    request.headers = new Headers(headers);
    await db.update(user).set({ timeZone: "Asia/Kathmandu" }).where(eq(user.id, admin.id));
    await db.insert(invites).values({
      email: "new@test.local",
      role: "front_desk",
      tokenHash: "hash-that-must-stay-on-the-server",
      expiresAt: new Date("2027-01-04T20:30:00Z"),
      invitedBy: admin.id,
    });

    const payload = JSON.stringify(await UsersPage());
    expect(payload).toContain("new@test.local");
    expect(payload).not.toContain("hash-that-must-stay-on-the-server");
    expect(payload).not.toMatch(/tokenHash|invitedBy|"image"|"timeZone"/);
    expect(payload).toContain("5 Jan 2027, 02:15 GMT+5:45");
    expect(payload).toContain(`"currentUserId":"${admin.id}"`);
  });
});
```

Run `pnpm test:integration`. Expected: pass.

- [ ] **Step 7: Type-check, lint and try it by hand**

```bash
pnpm typecheck && pnpm lint
pnpm worker   # in a second terminal
pnpm dev
```

Expected: no type or lint errors. In the browser:
1. Log in at `http://localhost:3000/login` as `admin@example.com` / `dev-admin-password` and see "Welcome, Dev Admin".
2. Create a team "Development" on the Teams page.
3. Invite yourself as a member on the Users page.
4. Open Mailpit at `http://localhost:8025`, follow the invite link in a private window, create the account and land on Home.
5. As that member, open `/admin/users`: you land on Home.

- [ ] **Step 8: Commit**

```bash
git add src/lib/admin-changes.ts src/lib/app-errors.ts tests/unit/lib/admin-changes.test.ts tests/unit/lib/app-errors.test.ts
git commit -m 'feat(web): add change, confirmation and error rules for admin pages'
git add src/server/auth/guards.ts vitest.config.mts
git commit -m 'feat(web): add server guards for signed-in and admin pages'
git add src/components/ui.tsx
git commit -m 'refactor(web): share the wordmark, page heading and panel style'
git add "src/app/(app)/"{layout,page,announcer,app-nav,sign-out-button,session-refresh}.tsx "src/app/(app)/use-action.ts"
git commit -m 'feat(web): add the signed-in app shell and home page'
git add "src/app/(app)/admin" tests/integration/page-guards.test.ts
git commit -m 'feat(web): add admin pages for users, teams and projects'
```

---

### Task 18: End-to-end test

**Files:**
- Create: `playwright.config.ts`, `tsconfig.e2e.json`, `tests/e2e/{env,global-setup,mailpit,pages,users}.ts`, `tests/e2e/{auth,admin}.spec.ts`, `scripts/e2e-seed.ts`
- Modify: `next.config.ts`, `.gitignore`, `eslint.config.mjs`

The e2e run uses the separate `teamboard_e2e` database (created by `docker/postgres/init.sql`) on port 3100, so it never touches your dev data. Its dev server builds into `.next-e2e`, so your own `pnpm dev` can keep running: Next allows one dev server per build folder.

- [ ] **Step 1: Install the browser**

Run: `pnpm exec playwright install chromium`

- [ ] **Step 2: Give the e2e dev server its own build folder**

In `next.config.ts`, add to `nextConfig`:

```ts
  // The e2e run's dev server has its own folder, so that it can run beside your own `pnpm dev`.
  ...(process.env.E2E_RUN === "1" && { distDir: ".next-e2e", typescript: { tsconfigPath: "tsconfig.e2e.json" } }),
```

Create `tsconfig.e2e.json`:

```jsonc
{
  // For the dev server of the e2e run. Next rewrites the config it is given, but not one that extends
  // another, so tsconfig.json stays as it is.
  "extends": "./tsconfig.json"
}
```

Add `/.next-e2e/` to `.gitignore` and `".next-e2e/**"` to the ignores in `eslint.config.mjs`.

```bash
git add next.config.ts tsconfig.e2e.json .gitignore eslint.config.mjs
git commit -m 'chore(e2e): give the e2e dev server its own build folder'
```

- [ ] **Step 3: Create `tests/e2e/env.ts`**

The whole environment of the run. Every variable the app reads is set, so that nothing leaks in from `.env`; the only overrides are `E2E_DATABASE_URL`, `MAILPIT_URL` (which also gives the SMTP host) and `E2E_SMTP_PORT`.

```ts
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
```

- [ ] **Step 4: Create `scripts/e2e-seed.ts`**

Checks the database name on the live connection, then migrates, truncates, drops the pg-boss schema (old email jobs) and seeds. Migrations run here, not through `pnpm db:migrate`, so that the check covers them.

```ts
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, db, pool } from "@/db/client";
import { teams } from "@/db/schema";
import { errorSummary } from "@/server/jobs/error-summary";
import { createUserWithPassword } from "@/server/users/credentials";
import { ADMIN, TEAM_NAME } from "../tests/e2e/env";

/** Migrates, empties and seeds the e2e database. */
async function main() {
  // Before anything is changed, ask the live connection: DATABASE_URL can be overridden.
  const current = await pool.query<{ name: string }>("select current_database() as name");
  const { name } = current.rows[0];
  if (!name.endsWith("_e2e")) {
    throw new Error(`Refusing to reset database "${name}": its name must end with "_e2e"`);
  }

  await migrate(db, { migrationsFolder: "drizzle" });
  const { rows } = await pool.query<{ tablename: string }>("select tablename from pg_tables where schemaname = 'public'");
  await db.execute(sql.raw(`truncate ${rows.map((r) => `"${r.tablename}"`).join(", ")} restart identity cascade`));
  // Email jobs left by an interrupted run would be sent in this one. The worker recreates the schema.
  await db.execute(sql`drop schema if exists pgboss cascade`);

  await db.insert(teams).values({ name: TEAM_NAME });
  await createUserWithPassword(db, { ...ADMIN, role: "admin", teamId: null });
  console.log("e2e database seeded");
}

main()
  .catch((err) => {
    // Never the whole error: it can carry the password hash or connection details.
    console.error("e2e seed failed", errorSummary(err));
    process.exitCode = 1;
  })
  .finally(() => closeDb());
```

- [ ] **Step 5: Create `tests/e2e/mailpit.ts`**

Mailpit is shared with your own development mail, so nothing is deleted: every test uses new addresses.

```ts
import { expect } from "@playwright/test";
import { MAILPIT_URL } from "./env";

// Mailpit is shared with the developer's own mail, so nothing is ever deleted: every test uses
// addresses of its own.

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${MAILPIT_URL}${path}`);
  if (!res.ok) throw new Error(`Mailpit answered ${res.status} for ${path}`);
  return (await res.json()) as T;
}

/** Waits for an email to `to`, then returns the link matching `pattern` in the newest one. */
export async function waitForLink(to: string, pattern: RegExp): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const query = encodeURIComponent(`to:"${to}"`);
        const { messages } = await getJson<{ messages: { ID: string }[] }>(`/api/v1/search?query=${query}`);
        if (!messages.length) return false;
        const { Text } = await getJson<{ Text: string }>(`/api/v1/message/${messages[0].ID}`);
        link = Text.match(pattern)?.[0];
        return link !== undefined;
      },
      { message: `no email to ${to} with a link matching ${pattern}`, timeout: 30_000 },
    )
    .toBe(true);
  return link!;
}
```

- [ ] **Step 6: Create `tests/e2e/users.ts`**

Tests that are not about invites create their member directly.

```ts
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/db/schema";
import { createUserWithPassword } from "@/server/users/credentials";
import { TEAM_NAME, e2eEnv } from "./env";

/** An address and name no other test or earlier run has used. */
export function newPerson() {
  const id = randomUUID().slice(0, 8);
  return { email: `member-${id}@e2e.local`, name: `Member ${id}`, password: "a-strong-password" };
}

/** A member of the seeded team, written straight to the database, for tests that are not about invites. */
export async function createMember() {
  const person = newPerson();
  // Not the app's pool: that one reads DATABASE_URL from the shell, which may be the dev database.
  const pool = new Pool({ connectionString: e2eEnv.DATABASE_URL });
  try {
    const db = drizzle(pool, { schema });
    const [team] = await db.select().from(schema.teams).where(eq(schema.teams.name, TEAM_NAME));
    await createUserWithPassword(db, { ...person, role: "member", teamId: team.id });
  } finally {
    await pool.end();
  }
  return person;
}
```

- [ ] **Step 7: Create `tests/e2e/pages.ts`**

Page helpers. `hydrated` stops a test from filling a server-rendered form before React has taken it over.

```ts
import { type Locator, type Page, expect } from "@playwright/test";

/**
 * Waits until React has taken over the element. The pages are rendered on the server, so they can be
 * filled and clicked before that: a click then submits the form natively, or is lost.
 */
export async function hydrated(element: Locator): Promise<void> {
  await expect
    .poll(() => element.evaluate((node) => Object.keys(node).some((key) => key.startsWith("__reactProps"))))
    .toBe(true);
}

/** Fills in the login page and sends it. */
export async function logIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  const button = page.getByRole("button", { name: "Log in" });
  await hydrated(button);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await button.click();
}

export function welcome(page: Page, name: string): Locator {
  return page.getByRole("heading", { name: `Welcome, ${name}` });
}

/** Logs in and waits for the home page, so that the next step does not cut the sign-in short. */
export async function logInAs(page: Page, user: { email: string; password: string; name: string }): Promise<void> {
  await logIn(page, user.email, user.password);
  await expect(welcome(page, user.name)).toBeVisible();
}

/** The error of a form. Scoped to <main>: Next's route announcer is an alert too. */
export function formError(page: Page): Locator {
  return page.getByRole("main").getByRole("alert");
}

/** A success message. Filtered by its text: Next's dev indicator is sometimes a status region too. */
export function statusMessage(page: Page, text: string): Locator {
  return page.getByRole("status").filter({ hasText: text });
}
```

- [ ] **Step 8: Create `tests/e2e/global-setup.ts`**

Runs after Playwright has started the web server. The worker is run with Node itself so that a signal reaches it, and the run fails at once if it stops while starting.

```ts
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { MAILPIT_URL, e2eEnv } from "./env";

const START_TIMEOUT_MS = 60_000;
// Longer than pg-boss's 30 s graceful stop.
const STOP_TIMEOUT_MS = 35_000;

export default async function globalSetup() {
  const env = { ...process.env, ...e2eEnv };
  const mailpit = await fetch(`${MAILPIT_URL}/api/v1/info`).catch(() => undefined);
  if (!mailpit?.ok) {
    throw new Error(`Mailpit is not answering at ${MAILPIT_URL}. Run: docker compose -f compose.dev.yaml up -d`);
  }
  execFileSync("pnpm", ["exec", "tsx", "scripts/e2e-seed.ts"], { stdio: "inherit", env });
  return startWorker(env);
}

/** Starts the email worker, and returns the function that stops it. */
async function startWorker(env: NodeJS.ProcessEnv): Promise<() => Promise<void>> {
  // Node itself, not `pnpm worker`: a signal to pnpm can leave the worker running.
  const worker = spawn(process.execPath, ["--import", "tsx", "src/worker/index.ts"], {
    env,
    stdio: ["ignore", "pipe", "inherit"],
  });
  // In case the test runner ends without running the teardown.
  const killWithRunner = () => worker.kill("SIGKILL");
  process.on("exit", killWithRunner);

  try {
    await ready(worker);
  } catch (err) {
    worker.kill("SIGKILL");
    throw err;
  }

  return async () => {
    process.off("exit", killWithRunner);
    if (worker.exitCode !== null || worker.signalCode !== null) {
      console.error("the e2e worker had already stopped before the end of the run");
      return;
    }
    const exited = new Promise((resolve) => worker.once("exit", resolve));
    worker.kill("SIGTERM");
    const timer = setTimeout(killWithRunner, STOP_TIMEOUT_MS);
    await exited;
    clearTimeout(timer);
  };
}

function ready(worker: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    const fail = (reason: string) => {
      clearTimeout(timer);
      reject(new Error(`The e2e worker ${reason}. See its output above.`));
    };
    const timer = setTimeout(() => fail(`was not ready after ${START_TIMEOUT_MS / 1000} s`), START_TIMEOUT_MS);
    worker.once("error", (err) => fail(`could not be started (${err.message})`));
    worker.once("exit", (code, signal) => fail(`stopped while starting (${signal ?? `exit code ${code}`})`));
    worker.stdout!.on("data", (chunk: Buffer) => {
      process.stdout.write(chunk);
      if (chunk.includes("worker ready")) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}
```

- [ ] **Step 9: Create `playwright.config.ts`**

In CI it also writes the HTML report that Task 20 uploads.

```ts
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
```

- [ ] **Step 10: Create `tests/e2e/auth.spec.ts`**

Each test creates the records it needs.

```ts
import { expect, test } from "@playwright/test";
import { ADMIN, TEAM_NAME, e2eEnv } from "./env";
import { waitForLink } from "./mailpit";
import { formError, hydrated, logIn, logInAs, statusMessage, welcome } from "./pages";
import { createMember, newPerson } from "./users";

const WRONG_LOGIN = "Email or password is incorrect.";

test("wrong password shows an error", async ({ page }) => {
  await logIn(page, ADMIN.email, "not-the-password");
  await expect(formError(page)).toHaveText(WRONG_LOGIN);
});

test("logged-out visitors are sent to the login page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test.describe("before the scripts load", () => {
  test.use({ javaScriptEnabled: false });

  test("the login page works and keeps the password out of the address", async ({ page }) => {
    await page.goto("/login?reset=1");
    await expect(page.getByRole("heading", { name: "Log in to Team Board" })).toBeVisible();
    await expect(page.getByText("Password changed. Log in with your new password.")).toBeVisible();
    await page.getByLabel("Email").fill(ADMIN.email);
    await page.getByLabel("Password").fill("typed-too-early");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByLabel("Password")).toHaveValue("");
    expect(page.url()).not.toContain("typed-too-early");
  });

  test("the reset page works and keeps the password out of the address", async ({ page }) => {
    await page.goto("/reset-password?token=unused");
    await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
    await page.getByLabel("New password").fill("typed-too-early");
    await page.getByLabel("Confirm password").fill("typed-too-early");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByLabel("New password")).toHaveValue("");
    expect(page.url()).not.toContain("typed-too-early");
  });
});

test("a signed-in page renews the session", async ({ page }) => {
  await logInAs(page, ADMIN);
  await Promise.all([page.waitForRequest("**/api/auth/get-session", { timeout: 15_000 }), page.reload()]);
});

test("a used invite link says what to do next", async ({ page }) => {
  await page.goto("/invite/not-a-real-token");
  const create = page.getByRole("button", { name: "Create account" });
  await hydrated(create);
  await page.getByLabel("Your name").fill("Sita");
  await page.getByLabel("Password", { exact: true }).fill("a-strong-password");
  await page.getByLabel("Confirm password").fill("a-strong-password");
  await create.click();
  await expect(formError(page)).toHaveText(
    "This invite link is invalid or has expired. Ask an admin for a new invite.",
  );
});

test("admin invites a member, who accepts and lands on home", async ({ page, browser }) => {
  const person = newPerson();

  await logInAs(page, ADMIN);
  await page.goto("/admin/users");
  const form = page.getByRole("form", { name: "Invite someone" });
  await hydrated(form);
  await form.getByLabel("Email").fill(person.email);
  await form.getByLabel("Role").selectOption("member");
  await form.getByLabel("Team").selectOption({ label: TEAM_NAME });
  await form.getByRole("button", { name: "Send invite" }).click();
  await expect(statusMessage(page, `Invite sent to ${person.email}`)).toBeVisible();

  const link = await waitForLink(person.email, new RegExp(`${e2eEnv.APP_URL}/invite/[A-Za-z0-9_-]+`));

  const inviteeContext = await browser.newContext();
  const invitee = await inviteeContext.newPage();
  await invitee.goto(link);
  const create = invitee.getByRole("button", { name: "Create account" });
  await hydrated(create);
  await invitee.getByLabel("Your name").fill(person.name);
  await invitee.getByLabel("Password", { exact: true }).fill(person.password);
  await invitee.getByLabel("Confirm password").fill(person.password);
  await create.click();

  await expect(welcome(invitee, person.name)).toBeVisible();
  await expect(invitee.getByText(`Member · ${TEAM_NAME}`)).toBeVisible();
  await inviteeContext.close();
});

test("a password reset by email replaces the old password", async ({ page }) => {
  const person = await createMember();
  const newPassword = "another-strong-password";

  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  const send = page.getByRole("button", { name: "Send reset link" });
  await hydrated(send);
  await page.getByLabel("Email").fill(person.email);
  await send.click();
  await expect(statusMessage(page, "we've sent a reset link")).toBeVisible();

  await page.goto(await waitForLink(person.email, new RegExp(`${e2eEnv.APP_URL}/api/auth/reset-password/\\S+`)));
  const save = page.getByRole("button", { name: "Save password" });
  await hydrated(save);
  await page.getByLabel("New password").fill(newPassword);
  await page.getByLabel("Confirm password").fill(newPassword);
  await save.click();
  await expect(page).toHaveURL(/\/login\?reset=1$/);

  await logIn(page, person.email, person.password);
  await expect(formError(page)).toHaveText(WRONG_LOGIN);
  await logInAs(page, { ...person, password: newPassword });
});

test("a member sees no admin links and is sent home from an admin page", async ({ page }) => {
  const person = await createMember();
  await logInAs(page, person);
  const adminNav = page.getByRole("navigation", { name: "Admin" });
  await expect(adminNav).toHaveCount(0);

  await page.goto("/admin/users");
  await expect(page).toHaveURL(`${e2eEnv.APP_URL}/`);
  await expect(welcome(page, person.name)).toBeVisible();
  await expect(adminNav).toHaveCount(0);
});

test("deactivating a member ends their session and blocks logging in", async ({ page, browser }) => {
  const person = await createMember();
  const memberContext = await browser.newContext();
  const member = await memberContext.newPage();
  await logInAs(member, person);

  await logInAs(page, ADMIN);
  await expect(page.getByRole("navigation", { name: "Admin" })).toBeVisible();
  await page.goto("/admin/users");
  const deactivate = page.getByRole("button", { name: `Deactivate ${person.name}` });
  await hydrated(deactivate);
  await deactivate.click();
  const dialog = page.getByRole("dialog", { name: `Deactivate ${person.name}?` });
  await dialog.getByRole("button", { name: "Deactivate", exact: true }).click();
  await expect(statusMessage(page, `${person.name} deactivated`)).toBeVisible();

  await member.reload();
  await expect(member).toHaveURL(/\/login$/);
  await logIn(member, person.email, person.password);
  await expect(formError(member)).toHaveText(WRONG_LOGIN);
  await memberContext.close();
});

test("after logging out, home leads to the login page", async ({ page }) => {
  const person = await createMember();
  await logInAs(page, person);

  const logOut = page.getByRole("button", { name: "Log out" });
  await hydrated(logOut);
  await logOut.click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});
```

- [ ] **Step 11: Create `tests/e2e/admin.spec.ts`**

Errors, focus and announcements on the admin pages.

```ts
import { type Page, expect, test } from "@playwright/test";
import { ADMIN, TEAM_NAME } from "./env";
import { hydrated, logInAs, statusMessage } from "./pages";
import { createMember, newPerson } from "./users";

const uniqueName = (prefix: string) => newPerson().name.replace("Member", prefix);

/** Opens an admin page as the admin and waits until its buttons work. */
async function openAdmin(page: Page, path: "teams" | "projects" | "users", button: string) {
  await logInAs(page, ADMIN);
  await page.goto(`/admin/${path}`);
  await hydrated(page.getByRole("button", { name: button }));
}

/** Makes every change to a user fail, as when the server cannot be reached. */
const failUserChanges = (page: Page) => page.route("**/api/v1/users/*", (route) => route.abort());

test("a team rename that failed leaves no error behind", async ({ page }) => {
  const name = uniqueName("Team");
  await openAdmin(page, "teams", "Create team");
  await page.getByLabel("New team name").fill(name);
  const create = page.getByRole("button", { name: "Create team" });
  await create.click();
  await expect(statusMessage(page, `Team ${name} created`)).toBeVisible();
  await expect(create).toBeFocused();

  const row = page.getByRole("listitem").filter({ hasText: name });
  await row.getByRole("button", { name: `Rename ${name}` }).click();
  const input = page.getByLabel(`New name for ${name}`);
  const editing = page.getByRole("listitem").filter({ has: input });
  await input.fill("   ");
  await editing.getByRole("button", { name: "Save" }).click();
  await expect(editing.getByRole("alert")).toHaveText("Enter a name");

  await input.fill(name);
  await editing.getByRole("button", { name: "Save" }).click();
  await expect(input).toHaveCount(0);
  await expect(row).toBeVisible();
  await expect(row.getByRole("alert")).toHaveCount(0);
});

test("a project form says which field is wrong and keeps the focus", async ({ page }) => {
  const name = uniqueName("Project");
  await openAdmin(page, "projects", "Create project");
  const form = page.getByRole("form", { name: "Create project" });
  const create = form.getByRole("button", { name: "Create project" });
  const client = form.getByLabel("Client");
  await form.getByLabel("Project name").fill(name);
  await client.fill("   ");
  await form.getByLabel("Team").selectOption({ label: TEAM_NAME });
  await create.click();
  await expect(client).toHaveAccessibleDescription("Enter a name");
  await expect(client).toHaveAttribute("aria-invalid", "true");
  await expect(form.getByLabel("Project name")).not.toHaveAttribute("aria-invalid");
  await expect(form.getByRole("alert")).toHaveCount(1);
  await expect(create).toBeFocused();

  await client.fill("Acme");
  await create.click();
  await expect(statusMessage(page, `Project ${name} created`)).toBeVisible();
  await expect(create).toBeFocused();

  await page.getByRole("button", { name: `Edit ${name}` }).click();
  const edit = page.getByRole("form", { name: `Edit ${name}` });
  await edit.getByLabel("Client").fill("   ");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit.getByLabel("Client")).toHaveAccessibleDescription("Enter a name");
  await edit.getByLabel("Client").fill("Acme");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);

  await page.getByRole("button", { name: `Archive ${name}` }).click();
  await expect(statusMessage(page, `${name} archived`)).toBeVisible();
  const restore = page.getByRole("button", { name: `Restore ${name}` });
  await expect(restore).toBeFocused();
  await restore.click();
  await expect(statusMessage(page, `${name} restored`)).toBeVisible();
  await expect(page.getByRole("button", { name: `Archive ${name}` })).toBeFocused();
});

test("an invite is revoked once, and the focus moves to the list's heading", async ({ page }) => {
  const { email } = newPerson();
  await openAdmin(page, "users", "Send invite");
  const form = page.getByRole("form", { name: "Invite someone" });
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Team").selectOption({ label: TEAM_NAME });
  const send = form.getByRole("button", { name: "Send invite" });
  await send.click();
  await expect(statusMessage(page, `Invite sent to ${email}`)).toBeVisible();
  await expect(send).toBeFocused();

  // The refreshed page is held back, so that the second click comes between the API's answer and the new list.
  await page.route("**/admin/users*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  let sent = 0;
  page.on("request", (request) => (sent += request.method() === "DELETE" ? 1 : 0));
  const revoke = page.getByRole("button", { name: `Revoke invite for ${email}` });
  const answered = page.waitForResponse((response) => response.request().method() === "DELETE");
  await revoke.click();
  await answered;
  await revoke.dispatchEvent("click");
  await expect(statusMessage(page, `Invite for ${email} revoked`)).toBeVisible();
  await expect(revoke).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Pending invites" })).toBeFocused();
  expect(sent).toBe(1);
});

test("a save with nothing changed clears the error of the failed one", async ({ page }) => {
  const person = await createMember();
  await openAdmin(page, "users", "Send invite");
  await failUserChanges(page);
  await page.getByRole("button", { name: `Edit ${person.name}` }).click();
  const edit = page.getByRole("form", { name: `Edit ${person.name}` });
  await edit.getByLabel("Role").selectOption("team_lead");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit.getByRole("alert")).toBeVisible();

  await edit.getByLabel("Role").selectOption("member");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
});

test("a confirmation keeps the focus on failure and announces success once it is closed", async ({ page }) => {
  const person = await createMember();
  await openAdmin(page, "users", "Send invite");
  await failUserChanges(page);
  await page.getByRole("button", { name: `Deactivate ${person.name}` }).click();
  const dialog = page.getByRole("dialog", { name: `Deactivate ${person.name}?` });
  const confirm = dialog.getByRole("button", { name: "Deactivate", exact: true });
  await confirm.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(confirm).toBeFocused();
  await page.unrouteAll();

  // A modal hides the rest of the page from screen readers, so a message added before it has closed is lost.
  const closedFirst = page.evaluate(
    (message) =>
      new Promise<boolean>((resolve) => {
        let closed = false;
        const observer = new MutationObserver(() => {
          if (document.body.textContent.includes(message)) {
            observer.disconnect();
            resolve(closed);
          }
          closed = !document.querySelector("dialog[open]");
        });
        observer.observe(document.body, { subtree: true, childList: true, characterData: true });
      }),
    `${person.name} deactivated`,
  );
  await confirm.click();
  await expect(statusMessage(page, `${person.name} deactivated`)).toBeVisible();
  expect(await closedFirst).toBe(true);
  await expect(page.getByRole("button", { name: `Reactivate ${person.name}` })).toBeFocused();
});
```

- [ ] **Step 12: Run it**

```bash
docker compose -f compose.dev.yaml up -d
pnpm test:e2e
```

Expected: 16 passed.

If the `teamboard_e2e` database does not exist (your dev Postgres volume was created before Task 1's `init.sql`), create it once:
`docker compose -f compose.dev.yaml exec postgres createdb -U teamboard teamboard_e2e`

- [ ] **Step 13: Commit**

```bash
git add playwright.config.ts tests/e2e/ scripts/e2e-seed.ts
git commit -m 'test(e2e): cover invite, reset, admin guard, deactivation and logout'
```

---

### Task 19: Production Docker setup and Nginx example

**Files:**
- Create: `scripts/migrate.ts`, `tests/integration/migrate.test.ts`, `Dockerfile`, `.dockerignore`, `compose.yaml`, `.env.production.example`, `deploy/nginx/teamboard.conf`
- Modify: `.gitignore` (add `!.env.production.example`)

- [ ] **Step 1: Create `scripts/migrate.ts` and its test**

Production uses this and not `drizzle-kit migrate`, which exits with code 1 without printing the error. It also updates the tables of pg-boss.

```ts
import "dotenv/config";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { PgBoss } from "pg-boss";
import { closeDb, db } from "@/db/client";
import { errorSummary } from "@/server/jobs/error-summary";

/**
 * Applies the migrations in production. `drizzle-kit migrate` does the same, but exits without
 * saying what failed.
 *
 * pg-boss brings its own tables up to date when it starts. Doing that here means that a failure
 * shows before the old version is replaced.
 */
async function main() {
  await migrate(db, { migrationsFolder: "drizzle" });
  // Not getBoss(), which needs every setting: the migrate service has only DATABASE_URL.
  const boss = new PgBoss({ connectionString: process.env.DATABASE_URL, supervise: false, schedule: false });
  boss.on("error", (err) => console.error("pg-boss error", errorSummary(err)));
  try {
    await boss.start();
  } finally {
    await boss.stop();
  }
  console.log("migrations applied");
}

main()
  .catch((err) => {
    console.error("migrations failed", errorSummary(err));
    process.exitCode = 1;
  })
  .finally(() => closeDb());
```

`tests/integration/migrate.test.ts`:

```ts
import { execFile } from "node:child_process";
import { Pool } from "pg";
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

    const migrated = new Pool({ connectionString: url.href });
    try {
      const { rows } = await migrated.query("select to_regclass('public.teams') as app, to_regclass('pgboss.job') as jobs");
      expect(rows).toEqual([{ app: "teams", jobs: "pgboss.job" }]);
    } finally {
      await migrated.end();
    }
  });
});
```

```bash
git add scripts/migrate.ts tests/integration/migrate.test.ts
git commit -m 'chore(db): add a migration script that reports what failed'
```

- [ ] **Step 2: Create `.dockerignore`**

```gitignore
# Settings and secrets never go into the build.
**/.env
**/.env.*
!.env.example
**/*.pem
**/*.key
.claude

# Not needed, or made again inside the image.
.git
**/node_modules
.next
.next-e2e
.vercel
coverage
test-results
playwright-report
*.tsbuildinfo
next-env.d.ts
**/.DS_Store
```

- [ ] **Step 3: Create `Dockerfile`**

The image starts Node directly, so no container needs pnpm or a download. `pnpm` also works offline in the worker image, at the version in `package.json`.

```dockerfile
FROM node:24-alpine AS base
# Corepack installs the pnpm version named in package.json, in a folder every user can read.
ENV COREPACK_HOME=/usr/local/share/corepack COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# Needs no settings or secrets. It downloads the fonts from Google Fonts.
FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

# Web server: Next.js standalone output.
FROM node:24-alpine AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]

# Worker and one-off tasks (migrations, create-admin): source and all dependencies.
FROM deps AS worker
COPY tsconfig.json ./
COPY drizzle ./drizzle
COPY scripts ./scripts
COPY src ./src
ENV NODE_ENV=production COREPACK_ENABLE_NETWORK=0
USER node
# Node itself, not `pnpm worker`: pnpm may not pass SIGTERM on.
CMD ["node", "--import", "tsx", "src/worker/index.ts"]
```

- [ ] **Step 4: Create `compose.yaml` and `.env.production.example`**

The project is named `teamboard-prod`, apart from `compose.dev.yaml`'s. Compose reads `${POSTGRES_PASSWORD}` only from the shell, `.env` or `--env-file`, so every command passes `--env-file .env.production`. `DATABASE_URL` is built in `compose.yaml` and overrides one set in the file.

```yaml
# Production. Every command needs the settings file (see .env.production.example):
#   docker compose --env-file .env.production up -d --build

# Its own project name, so it never shares containers or data with compose.dev.yaml.
name: teamboard-prod

x-logging: &logging
  driver: json-file
  options: { max-size: "10m", max-file: "3" }

# Built from POSTGRES_PASSWORD, so that the password is written down once.
x-database-env: &database-env
  DATABASE_URL: postgres://${POSTGRES_USER:-teamboard}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB:-teamboard}

services:
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER:-teamboard}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set it in .env.production and pass --env-file .env.production to docker compose}
      POSTGRES_DB: ${POSTGRES_DB:-teamboard}
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      # Over TCP: the temporary server of a first start listens on the socket only.
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U ${POSTGRES_USER:-teamboard}"]
      interval: 5s
      retries: 12
    logging: *logging

  # Runs once at every `up`. web and worker start only if it succeeds.
  migrate:
    build: { context: ., target: worker }
    command: ["node", "--import", "tsx", "scripts/migrate.ts"]
    restart: "no"
    environment: *database-env
    depends_on:
      postgres: { condition: service_healthy }
    logging: *logging

  web:
    build: { context: ., target: web }
    restart: unless-stopped
    env_file: .env.production
    environment: *database-env
    depends_on:
      postgres: { condition: service_healthy }
      migrate: { condition: service_completed_successfully }
    ports:
      - "127.0.0.1:3000:3000" # only Nginx on the same machine can reach it
    healthcheck:
      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:3000/api/v1/health"]
      interval: 15s
      timeout: 5s
      retries: 3
      start_period: 30s
    mem_limit: 768m
    logging: *logging

  worker:
    build: { context: ., target: worker }
    restart: unless-stopped
    env_file: .env.production
    environment: *database-env
    depends_on:
      postgres: { condition: service_healthy }
      migrate: { condition: service_completed_successfully }
    mem_limit: 384m
    # Longer than pg-boss's 30 s graceful stop, so an email being sent can finish.
    stop_grace_period: 40s
    logging: *logging

volumes:
  pgdata:
```

```bash
# Settings for compose.yaml. Copy to .env.production, which is never committed, fill it in, then:
#   docker compose --env-file .env.production up -d --build
# Put a value that contains $ in single quotes.

# Letters and digits only, because it goes into a database URL. Make one with: openssl rand -hex 32
# It is set when the database is first created; changing it here later does not change the database.
POSTGRES_PASSWORD=

# The address staff open, with https. The app refuses http here, except for localhost.
APP_URL=https://board.example.com
# At least 32 characters. Make one with: openssl rand -base64 48
BETTER_AUTH_SECRET=

SMTP_HOST=smtp.example.com
SMTP_PORT=465
# true: encrypted from the start (port 465). false: STARTTLS (port 587); with an SMTP_USER, nothing is
# sent unless the server offers it.
SMTP_SECURE=true
# Set both, or neither.
SMTP_USER=
SMTP_PASSWORD=
MAIL_FROM="Team Board <noreply@example.com>"
```

- [ ] **Step 5: Create `deploy/nginx/teamboard.conf`**

```nginx
# Team Board behind Nginx 1.24 or later, on the same machine as `docker compose`.
# Replace board.example.com everywhere, copy to /etc/nginx/sites-available/, link it from
# sites-enabled, then: nginx -t && systemctl reload nginx
#
# First certificate: the port 443 block names files that do not exist yet. Leave that block out, reload,
# run this, then put the block back:
#   mkdir -p /var/www/certbot
#   certbot certonly --webroot -w /var/www/certbot -d board.example.com --deploy-hook "systemctl reload nginx"

# Invite and reset links let whoever has them into an account, so the access log leaves out their
# secret part, in the address and in the Referer. The error log cannot do this: it can hold a link
# that was opened while the app was down.
map $request_uri $teamboard_uri {
    default $request_uri;
    "~*^(?<teamboard_uri_path>/+(?:invite|api/auth/reset-password)/)" "${teamboard_uri_path}[hidden]";
    "~*^(?<teamboard_uri_page>[^?]*)\?.*token(?:=|%3D)" "${teamboard_uri_page}?[hidden]";
}
map $http_referer $teamboard_referer {
    default $http_referer;
    "~*^(?<teamboard_referer_path>[^?]*/(?:invite|reset-password)/)" "${teamboard_referer_path}[hidden]";
    "~*^(?<teamboard_referer_page>[^?]*)\?.*token(?:=|%3D)" "${teamboard_referer_page}?[hidden]";
}
# Nginx's own "combined" format, with those two values.
log_format teamboard '$remote_addr - $remote_user [$time_local] '
                     '"$request_method $teamboard_uri $server_protocol" $status $body_bytes_sent '
                     '"$teamboard_referer" "$http_user_agent"';

server {
    listen 80;
    server_name board.example.com;
    access_log /var/log/nginx/access.log teamboard;

    # Certificate issue and renewal.
    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        return 301 https://$host$request_uri;
    }
}

server {
    # `http2 on;` needs Nginx 1.25.1. Newer versions accept this older form with a warning.
    listen 443 ssl http2;
    server_name board.example.com;
    access_log /var/log/nginx/access.log teamboard;

    ssl_certificate     /etc/letsencrypt/live/board.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/board.example.com/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_session_cache   shared:teamboard:10m;
    ssl_session_timeout 1d;
    ssl_session_tickets off;

    server_tokens off;
    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options nosniff always;
    add_header X-Frame-Options DENY always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;
    # Not a script policy: that needs a nonce from the app for every page.
    add_header Content-Security-Policy "object-src 'none'; base-uri 'none'; frame-ancestors 'none'" always;

    # Above the app's own 64 KB limit, so that the app gives its JSON answer just above that limit.
    # The upload route in M3 needs a location of its own with a larger value.
    client_max_body_size 128k;

    # If Cloudflare proxies this site, $remote_addr is Cloudflare's address, so all staff would share
    # one set of sign-in limits. Then uncomment both directives, with one set_real_ip_from line for
    # every range listed at https://www.cloudflare.com/ips/ (check it again now and then). Never trust
    # CF-Connecting-IP from any other address: whoever can send it can fake their own address.
    # set_real_ip_from <Cloudflare range>;
    # real_ip_header   CF-Connecting-IP;

    # For both locations. X-Forwarded-For is replaced, never appended to: sign-in limits depend on it.
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;

    location / {
        proxy_pass http://127.0.0.1:3000;
    }

    # Live event streams (added in M4) must not be buffered.
    location ~ ^/api/v1/.*/events$ {
        proxy_pass http://127.0.0.1:3000;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 1h;
    }
}
```

`X-Forwarded-For` is set to `$remote_addr` (not appended), so clients cannot spoof the IP used for rate limiting. No Content-Security-Policy is set: `/api/v1/docs` loads a script from jsDelivr, and a policy needs its own decision.

- [ ] **Step 6: Run the stack locally**

Use a separate project name and throwaway settings, for example `docker compose -p teamboard-check --env-file <file> up -d --build`, with Nginx and Mailpit added by an override file. Check that:
- from an empty volume the migrations run, `web` becomes healthy and the worker logs `worker ready`;
- sign-in through the Nginx file works and the session cookie is `Secure` and `HttpOnly`;
- a forged `X-Forwarded-For` does not get its own rate limit;
- a failing migration stops the new `web` and `worker` from starting;
- `docker compose stop` logs `worker stopping`.

Run `nginx -t` on the file with Nginx 1.24 (Ubuntu 24.04) and a current stable version. Newer versions warn that `listen ... http2` is deprecated; that is expected.

- [ ] **Step 7: Commit**

```bash
git add .gitignore .dockerignore .env.production.example Dockerfile compose.yaml deploy/nginx/teamboard.conf
git commit -m 'chore(deploy): add production docker images, compose and nginx example'
```

---

### Task 20: CI workflow

**Files:**
- Create: `.github/workflows/ci.yml`

`package.json` already has the `packageManager` field that `pnpm/action-setup` reads the pnpm version from. The default branch is `master`.

- [x] **Step 1: Create `.github/workflows/ci.yml`**

```yaml
name: CI

on:
  push:
    branches: [master]
  pull_request:

permissions:
  contents: read

# A new push to a pull request cancels the run it replaces. Every run on master has a group of its
# own, so none of them is cancelled.
concurrency:
  group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.run_id }}
  cancel-in-progress: true

env:
  NEXT_TELEMETRY_DISABLED: "1"

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      # The whole history, so that the contract of the base branch can be read.
      - uses: actions/checkout@v7
        with: { fetch-depth: 0, persist-credentials: false }
      - uses: pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1
      - uses: actions/setup-node@v7
        with: { node-version: 24, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
      - run: pnpm typecheck
      - name: The migrations match src/db/schema
        run: |
          output="$(pnpm db:generate 2>&1 || true)"
          echo "$output"
          changes="$(git status --porcelain drizzle)"
          # For a renamed column drizzle-kit asks a question. Here it cannot: it writes nothing, yet exits 0.
          if [ -n "$changes" ] || ! grep -q "No schema changes" <<< "$output"; then
            echo "src/db/schema has changes without a migration. Run pnpm db:generate and commit drizzle/:"
            echo "$changes"
            exit 1
          fi
      # Includes the check that openapi/openapi.json matches the code.
      - run: pnpm test:unit
      - run: pnpm test:integration
      - name: No breaking API changes
        if: github.event_name == 'pull_request'
        env:
          BASE_REF: ${{ github.base_ref }}
          OASDIFF_IMAGE: tufin/oasdiff:v1.46.0
        run: |
          set -euo pipefail
          base="refs/remotes/origin/$BASE_REF"
          git rev-parse --verify "$base^{commit}"
          # ls-tree fails if git does; it prints nothing only if the file is not there.
          contract="$(git ls-tree --name-only "$base" -- openapi/openapi.json)"
          if [ -z "$contract" ]; then
            echo "The base branch has no API contract yet; nothing to compare."
            exit 0
          fi
          specs="$(mktemp -d)"
          git show "$base:openapi/openapi.json" > "$specs/base.json"
          cp openapi/openapi.json "$specs/revision.json"
          # oasdiff only notes the removal of an optional response field; here it fails too.
          echo "response-optional-property-removed err" > "$specs/severity.txt"
          # The user in the container must be able to read them.
          chmod 755 "$specs"
          docker run --rm --network none -v "$specs:/specs:ro" "$OASDIFF_IMAGE" \
            breaking /specs/base.json /specs/revision.json --fail-on ERR --severity-levels /specs/severity.txt

  e2e:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    services:
      postgres:
        image: postgres:16-alpine
        env:
          POSTGRES_USER: teamboard
          POSTGRES_PASSWORD: teamboard
          POSTGRES_DB: teamboard_e2e
        ports: ["5432:5432"]
        # Over TCP: the temporary server of a first start listens on the socket only.
        options: >-
          --health-cmd "pg_isready -h 127.0.0.1 -U teamboard" --health-interval 5s --health-retries 10
      mailpit:
        image: axllent/mailpit:v1.35.1
        ports: ["1025:1025", "8025:8025"]
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - uses: pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1
      - uses: actions/setup-node@v7
        with: { node-version: 24, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm exec playwright install --with-deps chromium
      - run: pnpm test:e2e
      # The report, and the traces of failed tests. They hold only the run's throwaway values.
      - uses: actions/upload-artifact@v7
        if: failure()
        with:
          name: playwright-report
          path: |
            playwright-report/
            test-results/
          retention-days: 7

  # What a server runs, built on amd64. Nothing is pushed anywhere.
  production:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - name: compose.yaml is valid
        env:
          POSTGRES_PASSWORD: ci-throwaway
        run: |
          cp .env.production.example .env.production
          docker compose --env-file .env.production config --quiet
          rm .env.production
      - name: The Nginx example passes nginx -t on 1.24
        run: |
          set -euo pipefail
          certs="$(mktemp -d)"
          openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=board.example.com \
            -keyout "$certs/privkey.pem" -out "$certs/fullchain.pem"
          docker run --rm --network none \
            -v "$PWD/deploy/nginx/teamboard.conf:/etc/nginx/conf.d/default.conf:ro" \
            -v "$certs:/etc/letsencrypt/live/board.example.com:ro" \
            nginx:1.24-alpine nginx -t
      # The build target runs `pnpm build`.
      - name: Build the web image
        run: docker build --target web --tag teamboard-web:ci .
      - name: Build the worker image
        run: docker build --target worker --tag teamboard-worker:ci .
```

Choices:

- The unit test `openapi-document.test.ts` already compares `openapi/openapi.json` with the code, and its name says to run `pnpm openapi:generate`, so no step repeats it.
- All response fields are required today. oasdiff reports the removal of an optional one as information only, so the severity file raises it to an error.
- The third-party action is pinned to a commit. Update the SHA and the version comment together.

- [x] **Step 2: Validate and try locally**

Run: `docker run --rm --network none -v "$PWD:/repo:ro" -w /repo rhysd/actionlint:1.7.12`
Expected: no output.

Then, in a clean clone, run every `run` step, with throwaway Postgres and Mailpit containers for `pnpm test:e2e`. Try the breaking-change script in a throwaway repository: an unchanged contract and an added optional field pass; a removed response field and a new required request field fail.

- [x] **Step 3: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m 'chore(ci): check code, API contract, browser tests and production build'
```

---

### Task 21: API guide for the Flutter developer and README

**Files:**
- Create: `docs/api-guide.md`
- Modify: `README.md`

- [ ] **Step 1: Create `docs/api-guide.md`**

Every statement in it was checked against the running app: field rules, statuses, limits, session lifetime and the curl examples. When the code changes one of them, change the guide with it.

````markdown
# Team Board API guide (for the Flutter apps)

This guide is for the mobile and desktop apps. The full list of fields and responses is in the OpenAPI file. This guide covers the rules that the file does not show.

## Addresses

Ask the server developer for the address of the test server and for test accounts.

| Path | What |
|---|---|
| `/api/v1/...` | The API |
| `/api/auth/...` | Sign in, sign out, password reset |
| `/api/v1/openapi.json` | OpenAPI contract, no login needed. The same file is [openapi/openapi.json](../openapi/openapi.json) |
| `/api/v1/docs` | The contract as a web page |

## Generate the Dart client

You need Java for the generator.

```bash
npx @openapitools/openapi-generator-cli@2.45.0 version-manager set 7.29.0

npx @openapitools/openapi-generator-cli@2.45.0 generate \
  -i https://test-server.example.com/api/v1/openapi.json \
  -g dart-dio \
  -o packages/openapi

cd packages/openapi
dart pub get
dart run build_runner build
```

- The first command writes `openapitools.json`, which pins the generator version. Commit it.
- The last step is required. Without it the package does not compile.
- The contract has no server address. Pass yours: `Openapi(basePathOverride: 'https://test-server.example.com')`.
- After sign-in, call `setBearerAuth('bearerAuth', token)`.
- The sign-in, sign-out and password reset calls are **not** in the OpenAPI file. Write them by hand.

Generate again when the contract changes. We do not plan breaking changes in `/api/v1`. CI checks every pull request on the server for them.

## Sign in

1. `POST /api/auth/sign-in/email` with `{ "email": "...", "password": "..." }`.
2. On 200, read the **`set-auth-token`** response header. Save it with `flutter_secure_storage`.
3. Send `Authorization: Bearer <token>` on every later request.
4. Call `GET /api/v1/me` to get the current user.

Do **not** use the `token` field in the response body. The server refuses it.

Do not keep cookies, and do not send an `Origin` header. The server can answer 403 if you do.

Flutter web is not supported: the server sends no CORS headers.

### Sign-in errors

| Status | `code` | Cause |
|---|---|---|
| 400 | `INVALID_EMAIL`, `VALIDATION_ERROR`, `PASSWORD_TOO_LONG`, `BAD_REQUEST` | Bad email, missing field, password over 128 characters, or bad JSON |
| 401 | `INVALID_EMAIL_OR_PASSWORD` | Wrong email or password |
| 401 | `FAILED_TO_CREATE_SESSION` | Right password, but the account is deactivated |
| 403 | `INVALID_ORIGIN`, `MISSING_OR_NULL_ORIGIN` | A cookie without an `Origin` header, or a foreign `Origin` header |
| 413 | see below | The body is over 64 KB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | The body was not sent as JSON |
| 429 | none | Too many attempts |
| 500 | do not rely on it | Server error |

**For every 401 at sign-in, show the same message: "Wrong email or password".** Do not depend on `FAILED_TO_CREATE_SESSION`. It may change.

Errors under `/api/auth` look like `{ "message": "...", "code": "..." }`. `code` can be missing. This is not the `/api/v1` format. Only 413 and 500 use the `/api/v1` format there.

### How long the token works

- A session lasts **7 days**.
- Using it extends it. When you use the token more than one day after the last extension, the session gets 7 new days.
- So the user signs in again only after about a week without using the app.
- **The token string never changes.** Save it once, at sign-in. You do not need to read `set-auth-token` again.
- Each sign-in makes a new session. Other devices stay signed in.

A session ends early when:

| Event | Which sessions end |
|---|---|
| Sign-out | Only this one |
| The user resets the password | All of the user's sessions |
| An admin deactivates the user | All of the user's sessions. Reactivating does not bring them back |

A change of role or team does not end a session. Call `GET /api/v1/me` to see the new values.

When `/api/v1` answers 401, delete the token and show the sign-in screen.

### Sign out

`POST /api/auth/sign-out` with the bearer header and the body `{}`. Then delete the token.

Do not send `Content-Type: application/json` with an empty body: the answer is 400 and the session stays.

Sign-out answers 200 even if the token is already dead.

### Other calls under `/api/auth`

Only these exist: `sign-in/email`, `sign-out`, `get-session`, `request-password-reset` and `reset-password`. Others answer 404. The apps do not need `get-session`. To change the profile, use `PATCH /api/v1/me`.

## Examples

Replace the host, email and password with yours.

### Sign in

`-i` prints the response headers.

```bash
curl -i https://test-server.example.com/api/auth/sign-in/email \
  -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"your-password"}'
```

Response (shortened):

```http
HTTP/1.1 200 OK
set-auth-token: <your-token>

{"redirect":false,"token":"<do-not-use>","user":{"name":"Example Member","email":"you@example.com", ...}}
```

### The current user

Copy the value of `set-auth-token`:

```bash
TOKEN='<your-token>'

curl https://test-server.example.com/api/v1/me \
  -H "Authorization: Bearer $TOKEN"
```

```json
{"user":{"id":"00000000-0000-4000-8000-000000000001","name":"Example Member","email":"you@example.com","role":"member","teamId":"00000000-0000-4000-8000-000000000002","active":true,"image":null,"timeZone":null}}
```

### A validation error

```bash
curl -X PATCH https://test-server.example.com/api/v1/me \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"timeZone":"+05:45"}'
```

Status 422:

```json
{"error":{"code":"VALIDATION_FAILED","message":"Some fields are invalid","details":{"issues":[{"path":"timeZone","message":"Unknown time zone"}]}}}
```

### Sign out

```bash
curl -X POST https://test-server.example.com/api/auth/sign-out \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{}'
```

```json
{"success":true}
```

## Password reset

1. `POST /api/auth/request-password-reset` with `{ "email": "...", "redirectTo": "/reset-password" }`.
2. The answer is 200 whether or not the email has an account.
3. The user gets an email with a link. It works for 1 hour. The new password is entered on the web page. After that, the user's other reset links stop working.

**Always send `redirectTo`, with exactly this value.** Without it the answer is still 200, but the link in the email does not work.

## Accept an invite

An invite email links to the web page `/invite/<token>`. The link works for 7 days. A new invite for the same email replaces the old one. If the app opens this link:

1. `POST /api/v1/invites/accept` with `{ "token": "<token>", "name": "...", "password": "..." }`.
2. On 201, sign in with the email from the response and the new password.

Errors: 404 (link wrong, used or expired), 409 (the email already has an account), 413 (body over 64 KB), 422 (bad fields), 429 (too many attempts).

## Errors under `/api/v1`

```json
{ "error": { "code": "FORBIDDEN", "message": "You don't have permission to do this", "details": {} } }
```

| Status | `code` | Meaning |
|---|---|---|
| 401 | `UNAUTHENTICATED` | No valid token |
| 403 | `FORBIDDEN` | Signed in but not allowed. Also a request with a foreign `Origin` header and no bearer token |
| 404 | `NOT_FOUND` | It does not exist |
| 409 | `CONFLICT` | It clashes with existing data, for example a team name that is taken |
| 413 | `PAYLOAD_TOO_LARGE` | The body is over 64 KB |
| 422 | `VALIDATION_FAILED` | Bad input |
| 429 | `RATE_LIMITED` | Too many attempts. Only `invites/accept` does this |
| 500 | `INTERNAL` | Server error |

For 422, `details.issues` is usually a list of `{ "path": "...", "message": "..." }`. `path` is the field name, or `""` for the whole body. `details` is empty when the body is not JSON, and when admins try to change their own role or deactivate themselves. Then show `message`.

**The body is not always JSON.** An unknown path gives an HTML 404 page, a wrong method gives an empty 405, and the proxy in front of the server can send HTML errors. Check the status first.

`GET /api/v1/health` is different: it answers `{"status":"ok"}` (200) or `{"status":"unavailable"}` (503).

## Too many requests (429)

No response has a `Retry-After` header.

| Call | Limit | 429 response |
|---|---|---|
| Sign-in, per email and IP address | 10 failures in 15 minutes. A successful sign-in or password reset from that address clears the count | `message` only |
| Sign-in, per email from all addresses | 50 failures in 15 minutes. A password reset clears the count | `message` only |
| Sign-in, per IP address | 30 requests. The count clears after 60 seconds without one | `message`, and an `X-Retry-After` header (seconds) |
| Password reset request, per email and IP address | 3 in 15 minutes | `message` only |
| Password reset request, per email from all addresses | 10 in 15 minutes | `message` only |
| Password reset request, per IP address | 10 requests. The count clears after 5 minutes without one | `message`, and an `X-Retry-After` header |
| `invites/accept`, per IP address | 60 in 15 minutes | `/api/v1` format with `details.retryAfterSeconds` |

The other `/api/auth` calls have higher limits per IP address. People in one office can share one IP address. An IPv6 address counts as its /64 network.

## Field rules

**Names** (user, team, project, client): spaces at both ends are removed. One line, no tabs or other control characters (this includes U+2028, U+2029 and the characters that change the text direction, such as U+202E and U+200F), at least one letter or number. Any language is fine.

| Field | Maximum length |
|---|---|
| Team `name` | 60 |
| User `name` | 80 |
| Project `name`, `clientName` | 100 |

Lengths count like Dart's `String.length`.

- **Password:** 10 to 128 characters.
- **Email:** at most 254 characters in an invite. Capital letters do not matter.
- **Team:** `team_lead` and `member` need a `teamId`, in an invite and when an admin changes a user's role or team.
- **`teamId`** must be an existing team.
- **`defaultAssigneeId`** must be an active user. `null` means nobody. A project keeps its assignee when that user is deactivated, and sending the same id again gives 422. In a `PATCH`, send this field only when the user changes it.
- **`PATCH` bodies** need at least one known field. Unknown fields are ignored.
- **`timeZone`** is an IANA name, for example `Asia/Kathmandu`. Offsets such as `+05:45` are refused. The server stores the text as you send it, so use the exact name. `null` in a response means "not set". You cannot send `null`.
- Admins cannot change their own role or deactivate themselves.

## Roles

`admin`, `team_lead`, `member`, `front_desk`. Hide the actions that a role cannot do. The server still checks every request.

## Endpoints now (M1)

| Method and path | Who |
|---|---|
| `GET /api/v1/health` | public |
| `GET /api/v1/me` | signed in |
| `PATCH /api/v1/me` | signed in |
| `GET /api/v1/users` | signed in. `?includeInactive=true`: admin |
| `PATCH /api/v1/users/{id}` | admin |
| `GET /api/v1/teams` | signed in |
| `POST /api/v1/teams` | admin |
| `PATCH /api/v1/teams/{id}` | admin |
| `GET /api/v1/projects` | signed in. `?includeArchived=true` adds archived ones |
| `POST /api/v1/projects` | admin |
| `PATCH /api/v1/projects/{id}` | admin |
| `GET /api/v1/invites` | admin |
| `POST /api/v1/invites` | admin |
| `DELETE /api/v1/invites/{id}` | admin |
| `POST /api/v1/invites/accept` | public |

Lists return everything. There are no pages yet. Users, teams and projects are sorted by name without regard to upper and lower case, projects by client name first.

Boards and cards come in M2 and M3. Live events and push notifications come in M4.

## Asking for API changes

Send the server developer the screen, the data you need, and an example request and response.
````

- [ ] **Step 2: Replace `README.md`**

No comments inside the command blocks: an interactive zsh passes `# ...` to the command.

````markdown
# Team Board

A self-hosted board for staff: server, API and web app.

- Design: [docs/superpowers/specs/2026-12-27-team-board-design.md](docs/superpowers/specs/2026-12-27-team-board-design.md)
- For the Flutter developer: [docs/api-guide.md](docs/api-guide.md)

## Local development

You need Node 24, pnpm and Docker.

```bash
cp .env.example .env
```

In `.env`, replace `BETTER_AUTH_SECRET` with your own value, for example the output of `openssl rand -base64 48`. The app refuses the example value.

```bash
docker compose -f compose.dev.yaml up -d
pnpm install
pnpm db:migrate
pnpm create-admin --email you@company.com --name "Your Name"
```

Docker starts Postgres on port 5432 and Mailpit on ports 1025 and 8025. `create-admin` asks for the password (10 to 128 characters) without showing it.

Then run these in two terminals:

```bash
pnpm dev
```

```bash
pnpm worker
```

The app is at http://localhost:3000. The worker sends the emails. In development they arrive in Mailpit: http://localhost:8025.

## Checks and tests

```bash
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm test:integration
pnpm test:e2e
```

- `test:integration` needs Docker. It starts its own database.
- `test:e2e` needs the services from `compose.dev.yaml`. It uses port 3100 and its own database, `teamboard_e2e`. Before the first run: `pnpm exec playwright install chromium`.
- `pnpm test` runs the unit and integration tests.

## API contract

After you change an API schema, run `pnpm openapi:generate` and commit [openapi/openapi.json](openapi/openapi.json).

## Branches and CI

The default branch is `master`. CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs on pull requests and on pushes to `master`. It fails if `openapi/openapi.json` is out of date or a schema change has no migration. On a pull request it also fails for breaking API changes.

## Production

One server with Docker and Nginx. The settings go in `.env.production`, which is never committed:

```bash
cp .env.production.example .env.production
```

Fill it in (the file explains how), then start and create the first admin:

```bash
docker compose --env-file .env.production up -d --build
docker compose --env-file .env.production run --rm worker \
  node --import tsx scripts/create-admin.ts --email you@company.com --name "Your Name"
```

`create-admin` asks for the password without showing it. Every `docker compose` command (`ps`, `logs`, `stop`) needs `--env-file .env.production`.

To update, build and migrate before you replace what is running. If a command fails, the old version keeps running:

```bash
git pull --ff-only &&
docker compose --env-file .env.production build &&
docker compose --env-file .env.production run --rm migrate &&
docker compose --env-file .env.production up -d
```

**Warning:** a plain `up -d --build` also migrates first, but it stops the old version before it migrates. If a migration fails, the old version is already stopped.

The old version runs against the new schema until `up -d`, so a migration must not break it. `migrate` also updates pg-boss's own tables. The old version's pg-boss keeps working on the newer tables.

The app listens on 127.0.0.1:3000 only. Put Nginx in front with [deploy/nginx/teamboard.conf](deploy/nginx/teamboard.conf). That file also explains the first certificate and what to change behind Cloudflare.

**Backups are not set up yet.** The design asks for a nightly `pg_dump`, stored off the server, and a tested restore.
````

- [ ] **Step 3: Commit**

```bash
git add docs/api-guide.md
git commit -m 'docs: add the api guide for the flutter apps'
git add README.md
git commit -m 'docs: replace the starter readme with setup and production steps'
```

---

### Task 22: Full verification

- [ ] **Step 1: Run every check**

```bash
pnpm lint && pnpm typecheck && pnpm test:unit && pnpm test:integration && pnpm test:e2e && pnpm build
```

Expected: all pass, and `pnpm build` finishes without needing a `.env` for the routes (auth and env are lazy).

- [ ] **Step 2: Check the OpenAPI contract is current**

Run: `pnpm openapi:generate && git diff --exit-code openapi/openapi.json`
Expected: no diff.

- [ ] **Step 3: Check CI on GitHub**

Once the repository has a GitHub remote, push and open a pull request. All three jobs (`test`, `e2e`, `production`) must pass; only there has the workflow really run. Then require them in the protection rules of `master`, if the GitHub plan allows it: without that, a failing check does not stop a merge.

- [ ] **Step 4: Hand-off checklist for the Flutter developer (M1)**

- Test server running with the production compose setup.
- One test account per role: admin, team lead, member, front desk.
- Send her: the spec, `docs/api-guide.md`, `openapi/openapi.json`, the test server URL (the web page `/api/v1/docs` shows the contract), and the test accounts.
````
