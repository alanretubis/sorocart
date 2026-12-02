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

# Opt-in per clone, for machines without host dependencies: run the same
# `npm run test:ui` in the e2e container (docker-compose.e2e.yml).
#   git config sorocart.uiCheckCompose "-p <project> -f <stack file> -f docker-compose.e2e.yml --profile e2e"
#   git config sorocart.uiCheckDockerContext <context>   # optional
# Any Docker failure blocks the commit; there is no fallback.
run_ui_check() {
  local compose context main_root i
  compose="$(git config --get sorocart.uiCheckCompose || true)"
  if [ -z "$compose" ]; then
    npm run test:ui
    return
  fi
  context="$(git config --get sorocart.uiCheckDockerContext || true)"
  local -a args
  read -r -a args <<<"$compose"
  # A git-ignored stack file exists only in the main checkout; linked worktrees use that copy.
  main_root="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
  for ((i = 1; i < ${#args[@]}; i++)); do
    if [ "${args[i - 1]}" = "-f" ] && [ ! -e "${args[i]}" ] && [ -e "$main_root/${args[i]}" ]; then
      args[i]="$main_root/${args[i]}"
    fi
  done
  # --project-directory pins the mounted checkout to this one, also in linked worktrees.
  # --build keeps the image's dependencies and Prisma client in step with the checkout.
  docker ${context:+--context "$context"} compose --project-directory "$ROOT" "${args[@]}" \
    run --build --rm -T e2e npm run test:ui </dev/null
}

echo "UI files staged; running npm run test:ui (bypass in an emergency with SKIP_UI_CHECK=1)" >&2
if ! run_ui_check; then
  echo "UI check failed; commit blocked. Fix the failures (see playwright-report/) and commit again." >&2
  exit 1
fi
