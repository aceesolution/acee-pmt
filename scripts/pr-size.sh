#!/usr/bin/env bash
# Counts the hand-written lines that a branch changes: pr-size.sh <base>
# Warns above 400. Fails above 600, unless PR_LABELS (a JSON list) has "large-pr".
set -euo pipefail

warn_above=400
fail_above=600
base="${1:?usage: pr-size.sh <base>}"

# Not counted: documents, generated files, deleted files (--diff-filter=d) and renames (-M).
changes="$(git diff --numstat -M --diff-filter=d "$base...HEAD" -- . \
  ':(exclude)docs/**' ':(exclude)*.md' ':(exclude)pnpm-lock.yaml' \
  ':(exclude)openapi/openapi.json' ':(exclude)drizzle/**')"
lines="$(awk '{ total += $1 + $2 } END { print total + 0 }' <<< "$changes")"
echo "This branch has $lines hand-written changed lines."

if [ "$lines" -gt "$fail_above" ] && [[ "${PR_LABELS:-}" != *'"large-pr"'* ]]; then
  echo "::error::$lines changed lines is over the limit of $fail_above. Split this pull request, or add the label large-pr if it cannot be split, such as for a large rename."
  exit 1
elif [ "$lines" -gt "$warn_above" ]; then
  echo "::warning::$lines changed lines is a lot to review. Aim for $warn_above or fewer."
fi
