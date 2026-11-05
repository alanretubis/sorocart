#!/usr/bin/env bash
# Pre-commit UI check. If the staged changes touch UI code (anything under
# src/ except __tests__ folders, tests/e2e/ or playwright.config.ts), run
# `npm run test:ui` (tsc, Jest, browser tests) and fail if it fails.
# Commits that touch nothing else exit 0 immediately.
# Emergency bypass: SKIP_UI_CHECK=1 git commit ...  (say why in the PR).
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

# Deletions count, and --no-renames reports a move as delete + add, so moving
# a file out of src/ still counts.
needs_check=0
while IFS= read -r -d '' path; do
  case "$path" in
    src/__tests__/* | src/*/__tests__/*) ;;
    src/* | tests/e2e/* | playwright.config.ts)
      needs_check=1
      break
      ;;
  esac
done < <(git diff --cached --name-only -z --no-renames --diff-filter=ACDMT)

if [ "$needs_check" -eq 0 ]; then
  exit 0
fi

if [ "${SKIP_UI_CHECK:-}" = "1" ]; then
  {
    echo "WARNING: SKIP_UI_CHECK=1 set; the UI check (npm run test:ui) was NOT run for this commit."
    echo "WARNING: Note the reason in the pull request description, and make sure CI passes."
  } >&2
  exit 0
fi

echo "UI files staged; running npm run test:ui (bypass in an emergency with SKIP_UI_CHECK=1)" >&2
if ! npm run test:ui; then
  echo "UI check failed; commit blocked. Fix the failures (see playwright-report/) and commit again." >&2
  exit 1
fi
