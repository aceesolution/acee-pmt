#!/usr/bin/env bash
# Names the changed files that a developer should read: pr-risk.sh <base>
# Login, permissions, users, the database, deleting data, and the server's own setup.
set -euo pipefail

base="${1:?usage: pr-risk.sh <base>}"

# Without renames, so that a file moved out of these folders is named too.
diff=(git -c core.quotePath=false diff --no-renames --no-ext-diff)

files="$("${diff[@]}" --name-only "$base...HEAD" -- \
  src/server/{auth,permissions,http,users,invites,projects} src/app/api/auth \
  src/app/{login,forgot-password,reset-password,invite} \
  src/lib/{api-client,app-errors,auth-client,env,password-policy,roles,session-renewal}.ts \
  src/db drizzle scripts deploy docker .github .githooks \
  Dockerfile 'compose*.yaml' next.config.ts \
  ':(exclude)src/server/**/openapi*.ts')"

# Anywhere else on the server: a line that deletes data, checks a permission or skips the login.
lines="$("${diff[@]}" --name-only -G '\.delete\(|(assertCan|[cC]anOnTeam|[^[:alnum:]_]can)\(|auth: false' "$base...HEAD" -- \
  src/server src/app/api src/worker ':(exclude)src/server/**/openapi*.ts')"

printf '%s\n%s\n' "$files" "$lines" | sort -u | sed '/^$/d'
