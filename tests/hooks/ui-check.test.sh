#!/usr/bin/env bash
# Tests for scripts/ui-check.sh and .githooks/pre-commit.
# Builds a throwaway git repository (path contains a space) with the two
# scripts copied in, stubs `npm` on PATH, and checks which staged changes run
# the UI check, which browser specs a focused run picks (from a small fixture
# map, not the real one), when it falls back to the full suite, that a failing
# check blocks the commit, the SKIP_UI_CHECK bypass, and that the hook resolves
# the right root inside a linked worktree.
# Never touches the repository it is run from.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# A hook or caller may have exported these; they would point git at the real repo.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX

WORK="$(mktemp -d "${TMPDIR:-/tmp}/ui-check-test.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

STUB_DIR="$WORK/stub bin"
NPM_LOG="$WORK/npm.log"
mkdir -p "$STUB_DIR"
# The stub records its working directory and arguments, then exits with
# $NPM_STUB_EXIT (default 1 = the UI check fails).
cat >"$STUB_DIR/npm" <<'EOF'
#!/usr/bin/env bash
printf '%s|%s\n' "$PWD" "$*" >>"$NPM_LOG"
exit "${NPM_STUB_EXIT:-1}"
EOF
# Same for docker ($DOCKER_STUB_EXIT, default 1).
DOCKER_LOG="$WORK/docker.log"
cat >"$STUB_DIR/docker" <<'EOF'
#!/usr/bin/env bash
printf '%s|%s\n' "$PWD" "$*" >>"$DOCKER_LOG"
exit "${DOCKER_STUB_EXIT:-1}"
EOF
chmod +x "$STUB_DIR/npm" "$STUB_DIR/docker"
export PATH="$STUB_DIR:$PATH" NPM_LOG DOCKER_LOG

export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid

PASS=0
FAIL=0
pass() { PASS=$((PASS + 1)); echo "ok   - $1"; }
fail() { FAIL=$((FAIL + 1)); echo "FAIL - $1"; }

new_repo() {
  REPO="$WORK/repo $1"
  mkdir -p "$REPO"
  git -C "$REPO" init -q -b main
  mkdir -p "$REPO/scripts" "$REPO/.githooks" "$REPO/docs" "$REPO/src/app/__tests__" "$REPO/tests/e2e"
  for f in scripts/ui-check.sh .githooks/pre-commit; do
    if [ -f "$REPO_ROOT/$f" ]; then cp "$REPO_ROOT/$f" "$REPO/$f"; fi
  done
  # A small map of its own; src/app/page.tsx is deliberately unmapped (a full run).
  cat >"$REPO/tests/e2e/ui-check-map.txt" <<'MAP'
# fixture map
playwright.config.ts	ALL
src/lib/auth/*	ALL
package.json	ALL
src/components/cart/*	cart.spec.ts shared.spec.ts
src/components/*	cart.spec.ts
src/hooks/useThing.ts	thing.spec.ts cart.spec.ts

MAP
  for spec in smoke cart shared thing; do echo spec >"$REPO/tests/e2e/$spec.spec.ts"; done
  echo base >"$REPO/docs/readme.md"
  echo base >"$REPO/src/app/page.tsx"
  git -C "$REPO" add -A
  git -C "$REPO" commit -q --no-verify -m base
  : >"$NPM_LOG"
  : >"$DOCKER_LOG"
}

# run_check <dir> [env assignments...]: runs ui-check.sh from <dir>, sets RC, ERR.
run_check() {
  local dir="$1"
  shift
  set +e
  ERR="$(cd "$dir" && env "$@" bash "$REPO/scripts/ui-check.sh" 2>&1 >/dev/null)"
  RC=$?
  set -e
}

npm_ran() { [ -s "$NPM_LOG" ]; }

# 1. UI source staged, npm fails -> blocked.
new_repo a
echo changed >"$REPO/src/app/page.tsx"
git -C "$REPO" add -A
run_check "$REPO"
if [ "$RC" -ne 0 ] && grep -q '|run test:ui$' "$NPM_LOG"; then
  pass "staged src/ file with failing UI check exits non-zero"
else
  fail "staged src/ file with failing UI check exits non-zero (rc=$RC)"
fi

# 2. Same, npm succeeds -> allowed.
run_check "$REPO" NPM_STUB_EXIT=0
if [ "$RC" -eq 0 ] && npm_ran; then pass "passing UI check exits zero"; else fail "passing UI check exits zero (rc=$RC)"; fi

# 3. Only a unit test under src/__tests__ -> no UI check.
new_repo b
echo t >"$REPO/src/app/__tests__/page.test.tsx"
mkdir -p "$REPO/src/__tests__"
echo t >"$REPO/src/__tests__/top.test.ts"
git -C "$REPO" add -A
run_check "$REPO"
if [ "$RC" -eq 0 ] && ! npm_ran; then pass "only __tests__ staged skips the UI check"; else fail "only __tests__ staged skips the UI check (rc=$RC)"; fi

# 4. A browser spec (with a space in its name) -> UI check runs.
new_repo c
echo s >"$REPO/tests/e2e/my spec.spec.ts"
git -C "$REPO" add -A
run_check "$REPO"
if [ "$RC" -ne 0 ] && npm_ran; then pass "staged tests/e2e file runs the UI check"; else fail "staged tests/e2e file runs the UI check (rc=$RC)"; fi

# 5. playwright.config.ts -> UI check runs.
new_repo d
echo c >"$REPO/playwright.config.ts"
git -C "$REPO" add -A
run_check "$REPO"
if [ "$RC" -ne 0 ] && npm_ran; then pass "staged playwright.config.ts runs the UI check"; else fail "staged playwright.config.ts runs the UI check (rc=$RC)"; fi

# 6. Deleting a UI file counts.
new_repo e
git -C "$REPO" rm -q src/app/page.tsx
run_check "$REPO"
if [ "$RC" -ne 0 ] && npm_ran; then pass "staged deletion under src/ runs the UI check"; else fail "staged deletion under src/ runs the UI check (rc=$RC)"; fi

# 7. Moving a UI file out of src/ counts (the old path is a deletion).
new_repo f
git -C "$REPO" mv src/app/page.tsx docs/page.tsx
run_check "$REPO"
if [ "$RC" -ne 0 ] && npm_ran; then pass "rename out of src/ runs the UI check"; else fail "rename out of src/ runs the UI check (rc=$RC)"; fi

# 8. Doc only -> zero, no npm.
new_repo g
echo more >>"$REPO/docs/readme.md"
git -C "$REPO" add -A
run_check "$REPO"
if [ "$RC" -eq 0 ] && ! npm_ran; then pass "doc-only commit exits zero without the UI check"; else fail "doc-only commit exits zero without the UI check (rc=$RC)"; fi

# 9. Nothing staged -> zero, no npm.
new_repo h
run_check "$REPO"
if [ "$RC" -eq 0 ] && ! npm_ran; then pass "nothing staged exits zero"; else fail "nothing staged exits zero (rc=$RC)"; fi

# 10. SKIP_UI_CHECK=1 with UI changes -> zero, warning on stderr, no npm.
new_repo i
echo changed >"$REPO/src/app/page.tsx"
git -C "$REPO" add -A
run_check "$REPO" SKIP_UI_CHECK=1
if [ "$RC" -eq 0 ] && ! npm_ran && grep -q 'WARNING' <<<"$ERR"; then
  pass "SKIP_UI_CHECK=1 bypasses with a warning on stderr"
else
  fail "SKIP_UI_CHECK=1 bypasses with a warning on stderr (rc=$RC, stderr: $ERR)"
fi

# 11. Run from a subdirectory: still sees the staged files and runs npm at the root.
run_check "$REPO/docs"
if [ "$RC" -ne 0 ] && grep -qxF "$REPO|run test:ui" "$NPM_LOG"; then
  pass "run from a subdirectory runs the check at the repository root"
else
  fail "run from a subdirectory runs the check at the repository root (rc=$RC)"
fi

# 12. The hook itself, through `git commit`, in the main checkout and in a linked worktree.
new_repo j
if [ -x "$REPO/.githooks/pre-commit" ]; then
  git -C "$REPO" config core.hooksPath .githooks
  echo changed >"$REPO/src/app/page.tsx"
  git -C "$REPO" add -A
  if git -C "$REPO" commit -q -m ui >/dev/null 2>&1; then
    fail "pre-commit hook blocks a commit when the UI check fails"
  else
    pass "pre-commit hook blocks a commit when the UI check fails"
  fi
  if NPM_STUB_EXIT=0 git -C "$REPO" commit -q -m ui >/dev/null 2>&1; then
    pass "pre-commit hook allows a commit when the UI check passes"
  else
    fail "pre-commit hook allows a commit when the UI check passes"
  fi

  WT="$WORK/linked worktree"
  git -C "$REPO" worktree add -q "$WT" -b wt
  : >"$NPM_LOG"
  echo wt >"$WT/src/app/page.tsx"
  git -C "$WT" add -A
  if ! git -C "$WT" commit -q -m wt >/dev/null 2>&1 && grep -qxF "$WT|run test:ui" "$NPM_LOG"; then
    pass "hook in a linked worktree runs the check at the worktree root"
  else
    fail "hook in a linked worktree runs the check at the worktree root (log: $(cat "$NPM_LOG"))"
  fi
else
  fail "pre-commit hook exists and is executable"
fi

# 13. Opt-in container check: runs the full check in the e2e service, never npm on the host.
new_repo k
git -C "$REPO" config sorocart.uiCheckCompose "-p proj -f stack.yml -f docker-compose.e2e.yml --profile e2e"
git -C "$REPO" config sorocart.uiCheckDockerContext ctx
echo changed >"$REPO/src/app/page.tsx"
git -C "$REPO" add -A
EXPECTED="$REPO|--context ctx compose --project-directory $REPO -p proj -f stack.yml -f docker-compose.e2e.yml --profile e2e run --build --rm -T e2e npm run test:ui"
run_check "$REPO"
if [ "$RC" -ne 0 ] && ! npm_ran && grep -qxF -- "$EXPECTED" "$DOCKER_LOG"; then
  pass "a failing container check blocks, without falling back to the host"
else
  fail "a failing container check blocks, without falling back to the host (rc=$RC, log: $(cat "$DOCKER_LOG"))"
fi
run_check "$REPO" DOCKER_STUB_EXIT=0
if [ "$RC" -eq 0 ] && ! npm_ran; then pass "a passing container check exits zero"; else fail "a passing container check exits zero (rc=$RC)"; fi

# 14. The Docker context is optional.
git -C "$REPO" config --unset sorocart.uiCheckDockerContext
: >"$DOCKER_LOG"
run_check "$REPO" DOCKER_STUB_EXIT=0
if [ "$RC" -eq 0 ] && grep -qF -- "|compose --project-directory" "$DOCKER_LOG"; then pass "no configured context uses the current one"; else fail "no configured context uses the current one (rc=$RC, log: $(cat "$DOCKER_LOG"))"; fi

# 14b. A linked worktree uses the main checkout's git-ignored stack file, but checks its own code.
echo stack >"$REPO/stack.yml"
WTC="$WORK/linked container worktree"
git -C "$REPO" worktree add -q "$WTC" -b wtc
echo wt >"$WTC/src/app/page.tsx"
git -C "$WTC" add -A
: >"$DOCKER_LOG"
run_check "$WTC" DOCKER_STUB_EXIT=0
if [ "$RC" -eq 0 ] && grep -qF -- "$WTC|compose --project-directory $WTC -p proj -f $REPO/stack.yml -f docker-compose.e2e.yml" "$DOCKER_LOG"; then
  pass "a linked worktree finds the main checkout's stack file"
else
  fail "a linked worktree finds the main checkout's stack file (rc=$RC, log: $(cat "$DOCKER_LOG"))"
fi

# 15. Without the opt-in, docker is never called.
new_repo l
echo changed >"$REPO/src/app/page.tsx"
git -C "$REPO" add -A
run_check "$REPO" NPM_STUB_EXIT=0
if [ "$RC" -eq 0 ] && npm_ran && [ ! -s "$DOCKER_LOG" ]; then pass "without the opt-in the check runs on the host"; else fail "without the opt-in the check runs on the host (rc=$RC)"; fi

# --- Focused runs -------------------------------------------------------------

# stage_files <paths...>: writes and stages each path in $REPO.
stage_files() {
  local p
  for p in "$@"; do
    mkdir -p "$REPO/$(dirname "$p")"
    echo "changed $RANDOM" >"$REPO/$p"
  done
  git -C "$REPO" add -A
}

# 16. A mapped path runs its specs plus smoke, sorted and de-duplicated.
new_repo m
stage_files src/components/cart/Panel.tsx src/hooks/useThing.ts
run_check "$REPO" NPM_STUB_EXIT=0
EXPECTED_CMD="$REPO|run test:ui:specs -- tests/e2e/cart.spec.ts tests/e2e/shared.spec.ts tests/e2e/smoke.spec.ts tests/e2e/thing.spec.ts"
if [ "$RC" -eq 0 ] && grep -qxF -- "$EXPECTED_CMD" "$NPM_LOG" && [ "$(wc -l <"$NPM_LOG")" -eq 1 ] && grep -q 'FOCUSED' <<<"$ERR"; then
  pass "a mapped path runs a focused set of specs plus smoke"
else
  fail "a mapped path runs a focused set of specs plus smoke (rc=$RC, log: $(cat "$NPM_LOG"), stderr: $ERR)"
fi

# 17. A staged spec runs itself, with smoke; the map is not needed for it.
new_repo n
stage_files tests/e2e/thing.spec.ts
run_check "$REPO" NPM_STUB_EXIT=0
if grep -qxF -- "$REPO|run test:ui:specs -- tests/e2e/smoke.spec.ts tests/e2e/thing.spec.ts" "$NPM_LOG"; then
  pass "a changed spec runs itself"
else
  fail "a changed spec runs itself (log: $(cat "$NPM_LOG"))"
fi

# 18. A wide-reach path means the full suite, even beside mapped paths.
new_repo o
stage_files src/lib/auth/session.ts src/components/cart/Panel.tsx
run_check "$REPO" NPM_STUB_EXIT=0
if [ "$RC" -eq 0 ] && grep -qxF -- "$REPO|run test:ui" "$NPM_LOG" && grep -q 'src/lib/auth/session.ts is wide-reach' <<<"$ERR"; then
  pass "a wide-reach path runs the full suite"
else
  fail "a wide-reach path runs the full suite (log: $(cat "$NPM_LOG"), stderr: $ERR)"
fi

# 18b. Wide-reach files outside the UI-check paths count when the check is needed anyway.
new_repo o2
stage_files package.json src/components/cart/Panel.tsx
run_check "$REPO" NPM_STUB_EXIT=0
if grep -qxF -- "$REPO|run test:ui" "$NPM_LOG"; then pass "package.json beside a UI change runs the full suite"; else fail "package.json beside a UI change runs the full suite (log: $(cat "$NPM_LOG"))"; fi

# 18c. package.json alone does not need the check.
new_repo o3
stage_files package.json
run_check "$REPO"
if [ "$RC" -eq 0 ] && ! npm_ran; then pass "package.json alone skips the UI check"; else fail "package.json alone skips the UI check (rc=$RC)"; fi

# 19. An unmapped path means the full suite and says what to add.
new_repo p
stage_files src/lib/unmapped/thing.ts
run_check "$REPO" NPM_STUB_EXIT=0
if grep -qxF -- "$REPO|run test:ui" "$NPM_LOG" \
  && grep -qF "No browser-test mapping for src/lib/unmapped/thing.ts; running the full suite. Add a rule to tests/e2e/ui-check-map.txt." <<<"$ERR"; then
  pass "an unmapped path runs the full suite and prints the message"
else
  fail "an unmapped path runs the full suite and prints the message (log: $(cat "$NPM_LOG"), stderr: $ERR)"
fi

# 19b. A repository with no map at all runs the full suite.
new_repo p2
git -C "$REPO" rm -q -f tests/e2e/ui-check-map.txt
stage_files src/components/cart/Panel.tsx
run_check "$REPO" NPM_STUB_EXIT=0
if grep -qxF -- "$REPO|run test:ui" "$NPM_LOG"; then pass "a missing map runs the full suite"; else fail "a missing map runs the full suite (log: $(cat "$NPM_LOG"))"; fi

# 20. UI_CHECK_FULL=1 forces the full suite.
new_repo q
stage_files src/components/cart/Panel.tsx
run_check "$REPO" NPM_STUB_EXIT=0 UI_CHECK_FULL=1
if grep -qxF -- "$REPO|run test:ui" "$NPM_LOG" && grep -q 'UI_CHECK_FULL=1' <<<"$ERR"; then
  pass "UI_CHECK_FULL=1 forces the full suite"
else
  fail "UI_CHECK_FULL=1 forces the full suite (log: $(cat "$NPM_LOG"))"
fi

# 21. A deleted spec is not run; a deleted source file still maps.
new_repo r
git -C "$REPO" rm -q tests/e2e/thing.spec.ts
run_check "$REPO" NPM_STUB_EXIT=0
if grep -qxF -- "$REPO|run test:ui:specs -- tests/e2e/smoke.spec.ts" "$NPM_LOG"; then
  pass "a deleted spec is not run"
else
  fail "a deleted spec is not run (log: $(cat "$NPM_LOG"))"
fi
new_repo r2
mkdir -p "$REPO/src/components/cart"
echo x >"$REPO/src/components/cart/Old.tsx"
git -C "$REPO" add -A
git -C "$REPO" commit -q --no-verify -m old
git -C "$REPO" rm -q src/components/cart/Old.tsx
: >"$NPM_LOG"
run_check "$REPO" NPM_STUB_EXIT=0
if grep -qxF -- "$REPO|run test:ui:specs -- tests/e2e/cart.spec.ts tests/e2e/shared.spec.ts tests/e2e/smoke.spec.ts" "$NPM_LOG"; then
  pass "a deleted source file maps like any other path"
else
  fail "a deleted source file maps like any other path (log: $(cat "$NPM_LOG"))"
fi

# 21b. A spec named in the map but missing on disk is skipped with a warning.
new_repo r3
git -C "$REPO" rm -q -f tests/e2e/shared.spec.ts
git -C "$REPO" commit -q --no-verify -m rm
stage_files src/components/cart/Panel.tsx
run_check "$REPO" NPM_STUB_EXIT=0
if grep -qxF -- "$REPO|run test:ui:specs -- tests/e2e/cart.spec.ts tests/e2e/smoke.spec.ts" "$NPM_LOG" && grep -q 'shared.spec.ts is named in' <<<"$ERR"; then
  pass "a map entry naming a missing spec is skipped with a warning"
else
  fail "a map entry naming a missing spec is skipped with a warning (log: $(cat "$NPM_LOG"), stderr: $ERR)"
fi

# 22. Docker mode passes the focused command to the container; a full run passes test:ui.
new_repo s
git -C "$REPO" config sorocart.uiCheckCompose "-p proj -f stack.yml -f docker-compose.e2e.yml --profile e2e"
git -C "$REPO" config sorocart.uiCheckDockerContext ctx
stage_files src/components/cart/Panel.tsx
run_check "$REPO" DOCKER_STUB_EXIT=0
EXPECTED="$REPO|--context ctx compose --project-directory $REPO -p proj -f stack.yml -f docker-compose.e2e.yml --profile e2e run --build --rm -T e2e npm run test:ui:specs -- tests/e2e/cart.spec.ts tests/e2e/shared.spec.ts tests/e2e/smoke.spec.ts"
if [ "$RC" -eq 0 ] && ! npm_ran && grep -qxF -- "$EXPECTED" "$DOCKER_LOG"; then
  pass "Docker mode runs the focused command in the container"
else
  fail "Docker mode runs the focused command in the container (rc=$RC, log: $(cat "$DOCKER_LOG"))"
fi

# 23. A failing focused run blocks the commit (through the real hook).
new_repo t
if [ -x "$REPO/.githooks/pre-commit" ]; then
  git -C "$REPO" config core.hooksPath .githooks
  stage_files src/components/cart/Panel.tsx
  if git -C "$REPO" commit -q -m ui >/dev/null 2>&1; then
    fail "a failing focused run blocks the commit"
  elif grep -q 'test:ui:specs' "$NPM_LOG"; then
    pass "a failing focused run blocks the commit"
  else
    fail "a failing focused run blocks the commit (log: $(cat "$NPM_LOG"))"
  fi
  if NPM_STUB_EXIT=0 git -C "$REPO" commit -q -m ui >/dev/null 2>&1; then
    pass "a passing focused run lets the commit through"
  else
    fail "a passing focused run lets the commit through"
  fi
else
  fail "pre-commit hook exists and is executable (focused run)"
fi

# 24. SKIP_UI_CHECK=1 bypasses a focused run too.
new_repo u
stage_files src/components/cart/Panel.tsx
run_check "$REPO" SKIP_UI_CHECK=1
if [ "$RC" -eq 0 ] && ! npm_ran && grep -q 'WARNING' <<<"$ERR"; then pass "SKIP_UI_CHECK=1 skips a focused run"; else fail "SKIP_UI_CHECK=1 skips a focused run (rc=$RC)"; fi

# 25. The real map: every spec it names exists, and it keeps the wide-reach rules.
MAP_REAL="$REPO_ROOT/tests/e2e/ui-check-map.txt"
if [ -f "$MAP_REAL" ]; then
  missing=""
  while read -r _ specs; do
    for s in $specs; do
      [ "$s" = ALL ] || [ -f "$REPO_ROOT/tests/e2e/$s" ] || missing+=" $s"
    done
  done < <(grep -vE '^[[:space:]]*(#|$)' "$MAP_REAL")
  if [ -z "$missing" ]; then pass "every spec named in the real map exists"; else fail "every spec named in the real map exists (missing:$missing)"; fi
  wide_ok=1
  for g in 'src/lib/auth/\*' 'src/lib/db/\*' 'prisma/\*' 'src/app/layout.tsx' 'src/proxy.ts' 'src/middleware.ts' 'src/pwa/\*' 'next.config.\*' 'playwright.config.ts' 'tests/e2e/helpers/\*' 'tests/e2e/global-setup.ts' 'tests/e2e/fixtures.ts' 'package.json' 'package-lock.json'; do
    grep -qE "^$g[[:space:]]+ALL\$" "$MAP_REAL" || { wide_ok=0; echo "  no ALL rule for $g"; }
  done
  if [ "$wide_ok" -eq 1 ]; then pass "the real map has every wide-reach ALL rule"; else fail "the real map has every wide-reach ALL rule"; fi
else
  fail "tests/e2e/ui-check-map.txt exists"
fi

echo "# $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
