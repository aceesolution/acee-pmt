#!/usr/bin/env bash
# Names the changed files that a developer should read: pr-risk.sh <base>
# That is every file, except the kinds listed here as safe. So a new kind of file is named until someone lists it.
set -euo pipefail

base="$(git merge-base "${1:?usage: pr-risk.sh <base>}" HEAD)"

# Without renames, so that a file moved to a safe folder is named too.
changed() { git -c core.quotePath=false diff --no-renames --no-ext-diff --name-only "$base" HEAD -- "$@"; }

# Beside the screens. These are safe while everything in them is.
screens=('src/app/(app)/*.ts*' 'src/components/*.ts*' src/lib/board-groups.ts src/lib/collapsed-list.ts src/lib/focus.ts)

{
  changed . "${screens[@]/#/:(exclude)}" \
    ':(exclude)docs/**' ':(exclude)*.md' ':(exclude)tests/unit/**' ':(exclude)tests/e2e/**' ':(exclude)public/*.png' \
    ':(exclude)openapi/**' ':(exclude)src/app/globals.css'

  # Not safe, although their folders are. Pages and layouts check the login and the permissions.
  changed ':(glob)src/app/(app)/**/route.ts*' ':(glob)src/app/(app)/**/page.ts*' \
    ':(glob)src/app/(app)/**/layout.ts*' ':(glob)src/app/(app)/**/template.ts*' \
    'src/app/(app)/sign-out-button.tsx' 'src/app/(app)/session-refresh.tsx' tests/unit/permissions

  # The rest is safe if all that it imports is listed here, before and after the change.
  safe="react|next|next/(link|navigation|offline)|@/components/[^.]+|\./[^.]+|(\.\./)+(announcer|change-board|create-team-first|use-action|use-draft)"
  safe+="|@/lib/(admin-changes|api-client|app-errors|board-backgrounds|board-groups|collapsed-list|focus|roles|typed)"
  # Also not safe: what cannot be read here, like an import that is not a plain one, a link (120000) or a name in quotes.
  # A word like fetch is fine in a sentence, where another word follows it. This finds the usual ways to write these
  # things, not every one: a tag in a variable or form.action = url is not found.
  unsafe="use server|/api/auth/|/load-|HTML\b|HTMLUnsafe|srcDoc|document\.write|sendBeacon|XMLHttpRequest|WebSocket|EventSource|cookieStore|serviceWorker|\b(Shared)?Worker\b|<form\b([^>]|=>)* action=|\bformAction=|ContextualFragment|createElement(NS)?\([^;]*[\"'\`](script|iframe|object|embed)|<(script|iframe|object|embed)\b|\bFunction\b|\b(process|fetch|require|cookie|eval)\b *([^ a-z]|(as|satisfies)\b)|\bfrom */|\bimport *[^ A-Za-z_\${*\"']|^120000|^\""
  # Lines with only a comment do not count. An import of only types is gone when the app runs. A word like fetch at the end of a line is not in a sentence.
  changed "${screens[@]}" | while IFS= read -r file; do
    code="$file $(for at in "$base" HEAD; do git show "$at:$file" 2>/dev/null || true; echo; done | sed -E -e 's|^[[:space:]]*//.*||; s|^[[:space:]]*\{?/\*[^*]*\*/\}?[[:space:]]*$||' -e 's/(process|fetch|require|cookie|eval)[[:space:]]*$/\1;/' | tr -s '[:space:]' ' ' | sed -E "s/import type (\{[^{}]*\}|\* as [A-Za-z0-9_]+|[A-Za-z0-9_]+) from *[\"'][^\"']*[\"']//g")"
    imports="$(grep -oE "\b(from|import) *[\"'][^\"']+" <<<"$code" | sed -E "s/.*[\"']//" || true)"
    # "./env" beside a helper is "@/lib/env".
    if [[ "$file" == src/lib/* ]]; then imports="$(sed 's|^\./|@/lib/|' <<<"$imports")"; fi
    if grep -qE "$unsafe" <<<"$(git ls-tree HEAD -- "$file")"$'\n'"$code" || grep -qvE "^($safe)?$" <<<"$imports"; then printf '%s\n' "$file"; fi
  done
} | sort -u
