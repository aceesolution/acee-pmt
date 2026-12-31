#!/usr/bin/env bash
# Names the changed files that a developer should read: pr-risk.sh <base>
# That is every file, except the kinds listed here as safe. So a new kind of file is named until someone lists it.
set -euo pipefail

base="$(git merge-base "${1:?usage: pr-risk.sh <base>}" HEAD)"

# Without renames, so that a file moved to a safe folder is named too.
changed() { git -c core.quotePath=false diff --no-renames --no-ext-diff --name-only "$base" HEAD -- "$@"; }

{
  changed . \
    ':(exclude)docs/**' ':(exclude)*.md' ':(exclude)tests/**' ':(exclude)public/*.png' \
    ':(exclude)openapi/**' ':(exclude)src/server/**/openapi*.ts' \
    ':(exclude)src/app/(app)/*.ts*' ':(exclude)src/components/*.ts*' ':(exclude)src/app/globals.css' \
    ':(exclude)src/lib/board-groups.ts' ':(exclude)src/lib/collapsed-list.ts' ':(exclude)src/lib/focus.ts'

  # Not safe, although their folders are. Pages and layouts check the login and the permissions.
  changed ':(glob)src/app/(app)/**/route.ts*' ':(glob)src/app/(app)/**/page.ts*' \
    ':(glob)src/app/(app)/**/layout.ts*' ':(glob)src/app/(app)/**/template.ts*' \
    'src/app/(app)/sign-out-button.tsx' 'src/app/(app)/session-refresh.tsx' tests/integration/page-guards.test.ts

  # Other code beside the screens, unless all that it imports is listed here, before and after the change.
  safe="react|next|next/(link|navigation|offline)|@/components/.+|\.\.?/.+"
  safe+="|@/lib/(admin-changes|api-client|app-errors|board-backgrounds|board-groups|collapsed-list|focus|roles|typed)"
  changed 'src/app/(app)/*.ts*' 'src/components/*.ts*' | while IFS= read -r file; do
    code="$(git show "$base:$file" 2>/dev/null || true; git show "HEAD:$file" 2>/dev/null || true)"
    imports="$(grep -oE "(from|import|require) *\(? *[\"'][^\"']+" <<<"$code" | sed -E "s/.*[\"']//" || true)"
    if grep -qE "use server|process\.env|/api/auth/|[\"']\.[^\"']*/((server|db|lib)[/\"']|load-)" <<<"$code" ||
      grep -qvE "^($safe)?$" <<<"$imports"; then printf '%s\n' "$file"; fi
  done
} | sort -u
