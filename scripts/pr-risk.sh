#!/usr/bin/env bash
# Names the changed files that a developer should read: pr-risk.sh <base>
# That is every file, except the kinds listed here as safe. So a new kind of file is named until someone lists it.
set -euo pipefail

base="${1:?usage: pr-risk.sh <base>}"

# Without renames, so that a file moved to a safe folder is named too.
diff=(git -c core.quotePath=false diff --no-renames --no-ext-diff)

files="$("${diff[@]}" --name-only "$base...HEAD" -- . \
  ':(exclude)docs/**' ':(exclude)*.md' ':(exclude)tests/**' ':(exclude)public/**' \
  ':(exclude)openapi/**' ':(exclude)src/server/**/openapi*.ts' \
  ':(exclude)src/app/(app)/**' ':(exclude)src/components/**' ':(exclude)src/app/globals.css' \
  ':(exclude)src/lib/board-*.ts' ':(exclude)src/lib/collapsed-list.ts' ':(exclude)src/lib/focus.ts')"

session="$("${diff[@]}" --name-only "$base...HEAD" -- \
  'src/app/(app)/sign-out-button.tsx' 'src/app/(app)/session-refresh.tsx')"

# A screen that loses its login or permission check. That new pages have one is tested in page-guards.test.ts.
checks="$("${diff[@]}" --unified=0 "$base...HEAD" -- 'src/app/(app)' \
  | awk '/^--- a\// { file = substr($0, 7); next } /^-.*(requireUser|requireAdmin|assertCan)/ { print file }')"

printf '%s\n%s\n%s\n' "$files" "$session" "$checks" | sort -u | sed '/^$/d'
