#!/usr/bin/env bash
# Tests for scripts/ui-check.sh and .githooks/pre-commit.
# Builds a throwaway git repository (path contains a space) with the two
# scripts copied in, stubs `npm` on PATH, and checks which staged changes run
# the UI check, that a failing check blocks the commit, the SKIP_UI_CHECK
# bypass, and that the hook resolves the right root inside a linked worktree.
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

echo "# $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
