#!/usr/bin/env bash
# Pre-commit UI check. If the staged changes touch UI code (anything under
# src/ except __tests__ folders, tests/e2e/ or playwright.config.ts), run the
# browser tests related to them and fail if they fail:
#   focused run: `npm run test:ui:specs -- <spec files>` (tsc, Jest, test DB,
#                then only those Playwright specs, plus smoke.spec.ts)
#   full run:    `npm run test:ui` (tsc, Jest, test DB, the whole suite)
# Related specs come from tests/e2e/ui-check-map.txt (rule format is described
# at its top). A staged spec runs itself. The full suite runs when a staged
# path is on an ALL rule in the map (wide reach: auth, db, prisma, layout,
# helpers, config...), when a path matches no rule, or with UI_CHECK_FULL=1.
# Commits that touch nothing under the paths above exit 0 immediately.
# Emergency bypass: SKIP_UI_CHECK=1 git commit ...  (say why in the PR).
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

MAP_FILE="tests/e2e/ui-check-map.txt"

# True for a path that needs the UI check.
path_needs_check() {
  case "$1" in
    src/__tests__/* | src/*/__tests__/*) return 1 ;;
    src/* | tests/e2e/* | playwright.config.ts) return 0 ;;
  esac
  return 1
}

# Deletions count, and --no-renames reports a move as delete + add, so moving
# a file out of src/ still counts.
staged=()
needs_check=0
while IFS= read -r -d '' path; do
  staged+=("$path")
  if path_needs_check "$path"; then needs_check=1; fi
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

# Deleted paths (a deleted spec is not run).
deleted=""
while IFS= read -r -d '' path; do
  deleted+="$path"$'\n'
done < <(git diff --cached --name-only -z --no-renames --diff-filter=D)

# Load the map: parallel arrays of glob patterns and spec lists.
map_patterns=()
map_specs=()
if [ -f "$MAP_FILE" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    case "$line" in '' | '#'* | [[:space:]]*'#'*) continue ;; esac
    pattern=""
    specs=""
    read -r pattern specs <<<"$line" || true
    [ -n "$pattern" ] || continue
    if [ -z "$specs" ]; then
      echo "WARNING: $MAP_FILE: rule for '$pattern' names no specs; ignored." >&2
      continue
    fi
    map_patterns+=("$pattern")
    map_specs+=("$specs")
  done <"$MAP_FILE"
fi

mode=focused
full_reasons=()
focus=()

if [ "${UI_CHECK_FULL:-}" = "1" ]; then
  mode=full
  full_reasons+=("UI_CHECK_FULL=1")
fi

# matches_all_rule <path>: true when an ALL rule in the map matches it.
matches_all_rule() {
  local i
  for ((i = 0; i < ${#map_patterns[@]}; i++)); do
    if [ "${map_specs[i]}" = "ALL" ]; then
      # shellcheck disable=SC2254
      case "$1" in ${map_patterns[i]}) return 0 ;; esac
    fi
  done
  return 1
}

# Prints the specs of the first non-ALL rule that matches <path>; false if none.
first_rule_specs() {
  local i
  for ((i = 0; i < ${#map_patterns[@]}; i++)); do
    [ "${map_specs[i]}" = "ALL" ] && continue
    # shellcheck disable=SC2254
    case "$1" in ${map_patterns[i]}) echo "${map_specs[i]}"; return 0 ;; esac
  done
  return 1
}

# ALL rules win over everything, and look at every staged path.
for path in "${staged[@]}"; do
  if matches_all_rule "$path"; then
    mode=full
    full_reasons+=("$path is wide-reach (ALL rule in $MAP_FILE)")
  fi
done

if [ "$mode" = "focused" ]; then
  for path in "${staged[@]}"; do
    path_needs_check "$path" || continue
    name="${path#tests/e2e/}"
    case "$path" in
      tests/e2e/*.spec.ts)
        if [ "$name" = "${name%/*}" ]; then
          # A spec in tests/e2e/ runs itself; a deleted one has nothing to run.
          if ! grep -qxF -- "$path" <<<"$deleted"; then focus+=("$path"); fi
          continue
        fi
        ;;
    esac
    if specs="$(first_rule_specs "$path")"; then
      for spec in $specs; do focus+=("tests/e2e/$spec"); done
    else
      mode=full
      echo "No browser-test mapping for $path; running the full suite. Add a rule to $MAP_FILE." >&2
      full_reasons+=("no mapping for $path")
    fi
  done
fi

ui_cmd=(npm run test:ui)
if [ "$mode" = "focused" ]; then
  focus+=("tests/e2e/smoke.spec.ts")
  specs_sorted=()
  while IFS= read -r spec; do
    if [ -f "$spec" ]; then
      specs_sorted+=("$spec")
    elif grep -qxF -- "$spec" <<<"$deleted"; then
      :
    else
      echo "WARNING: $spec is named in $MAP_FILE but does not exist; skipped. Fix the map." >&2
    fi
  done < <(printf '%s\n' "${focus[@]}" | LC_ALL=C sort -u)
  if [ "${#specs_sorted[@]}" -eq 0 ]; then
    echo "No browser spec to run; running the full suite." >&2
    mode=full
  else
    ui_cmd=(npm run test:ui:specs -- "${specs_sorted[@]}")
  fi
fi

# Opt-in per clone, for machines without host dependencies: run the same
# npm command in the e2e container (docker-compose.e2e.yml).
#   git config sorocart.uiCheckCompose "-p <project> -f <stack file> -f docker-compose.e2e.yml --profile e2e"
#   git config sorocart.uiCheckDockerContext <context>   # optional
# Any Docker failure blocks the commit; there is no fallback.
run_ui_check() {
  local compose context main_root i
  compose="$(git config --get sorocart.uiCheckCompose || true)"
  if [ -z "$compose" ]; then
    "$@"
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
    run --build --rm -T e2e "$@" </dev/null
}

if [ "$mode" = "full" ]; then
  echo "UI files staged; running the FULL browser suite (npm run test:ui). Why: ${full_reasons[*]:-no focused specs} (bypass in an emergency with SKIP_UI_CHECK=1)" >&2
else
  echo "UI files staged; running FOCUSED browser tests (npm run test:ui:specs): ${specs_sorted[*]} (UI_CHECK_FULL=1 forces the full suite; bypass in an emergency with SKIP_UI_CHECK=1)" >&2
fi
if ! run_ui_check "${ui_cmd[@]}"; then
  echo "UI check failed; commit blocked. Fix the failures (see playwright-report/) and commit again." >&2
  exit 1
fi
