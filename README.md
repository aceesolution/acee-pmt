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

The default branch is `main`. CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs on pull requests and on pushes to `main`. It fails if `openapi/openapi.json` is out of date or a schema change has no migration. On a pull request it also fails for breaking API changes.

- **Commit messages** are one line, `type(scope): summary`, of at most 72 characters. A git hook ([.githooks/commit-msg](.githooks/commit-msg)) refuses anything else. `pnpm install` turns it on.
- **Pull requests** get a warning above 400 changed lines and fail above 600 ([scripts/pr-size.sh](scripts/pr-size.sh)). Documents, generated files, deleted files and renames do not count. If a pull request cannot be split, add the label `large-pr`. To check a branch yourself: `scripts/pr-size.sh main`.
- **Risky changes** (anything except documents, unit and browser tests, and components without server code) get the label `needs-developer-review` ([scripts/pr-risk.sh](scripts/pr-risk.sh)). The label does not stop a merge. On a pull request from a fork the check fails, and you add the label by hand and run the check again. A developer must read all of them before launch, merged ones too, and remove the label from each one after reading it.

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
