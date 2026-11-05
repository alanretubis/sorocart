#!/usr/bin/env bash
# Tests for scripts/test-db.sh. Stubs `psql`, `docker` and `npx` on PATH so no
# real database is contacted and no real `prisma db push` runs. Checks the
# name guard, the psql path, create-only-when-missing, the docker compose
# fallback (PATH without psql) and the unreachable-Postgres message.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="$REPO_ROOT/scripts/test-db.sh"
BASH_BIN="$(command -v bash)"

WORK="$(mktemp -d "${TMPDIR:-/tmp}/test-db-test.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

STUB_DIR="$WORK/stub bin"
BASE_DIR="$WORK/base bin" # only what the script needs besides the stubs (no psql)
PSQL_LOG="$WORK/psql.log"
DOCKER_LOG="$WORK/docker.log"
NPX_LOG="$WORK/npx.log"
mkdir -p "$STUB_DIR" "$BASE_DIR"

# psql answers the existence query with $STUB_EXISTS and exits $STUB_PSQL_EXIT.
cat >"$STUB_DIR/psql" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$PSQL_LOG"
[ "${STUB_PSQL_EXIT:-0}" -eq 0 ] || exit "$STUB_PSQL_EXIT"
case "$*" in *"SELECT 1"*) printf '%s' "${STUB_EXISTS-1}" ;; esac
exit 0
STUB
cat >"$STUB_DIR/docker" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$DOCKER_LOG"
case "$*" in *"SELECT 1"*) printf '%s' "${STUB_EXISTS-1}" ;; esac
exit 0
STUB
cat >"$STUB_DIR/npx" <<'STUB'
#!/usr/bin/env bash
printf '%s|%s\n' "${DATABASE_URL-}" "$*" >>"$NPX_LOG"
exit 0
STUB
chmod +x "$STUB_DIR/psql" "$STUB_DIR/docker" "$STUB_DIR/npx"
for tool in dirname bash; do ln -s "$(command -v "$tool")" "$BASE_DIR/$tool"; done
export PSQL_LOG DOCKER_LOG NPX_LOG

PASS=0
FAIL=0
pass() { PASS=$((PASS + 1)); echo "ok   - $1"; }
fail() { FAIL=$((FAIL + 1)); echo "FAIL - $1"; }

reset_logs() { : >"$PSQL_LOG"; : >"$DOCKER_LOG"; : >"$NPX_LOG"; }

# run_db <path-with-stubs> [env assignments...]: sets RC, ERR.
run_db() {
  local path="$1"
  shift
  reset_logs
  set +e
  ERR="$(env PATH="$path" "$@" "$BASH_BIN" "$SCRIPT" 2>&1 >/dev/null)"
  RC=$?
  set -e
}

WITH_PSQL="$STUB_DIR:$BASE_DIR"
NO_PSQL="$WORK/nopsql bin"
mkdir -p "$NO_PSQL"
ln -s "$STUB_DIR/docker" "$NO_PSQL/docker"
ln -s "$STUB_DIR/npx" "$NO_PSQL/npx"
for tool in dirname bash; do ln -s "$(command -v "$tool")" "$NO_PSQL/$tool"; done

# 1. Wrong names are refused before anything else runs.
for url in \
  "postgresql://postgres:postgres@localhost:5432/sorocart?schema=public" \
  "postgresql://postgres:postgres@localhost:5432/sorocart_test_x?schema=public" \
  "postgresql://postgres:postgres@localhost:5432/?schema=public"; do
  run_db "$WITH_PSQL" E2E_DATABASE_URL="$url"
  if [ "$RC" -eq 1 ] && grep -q 'Refusing to run' <<<"$ERR" \
    && [ ! -s "$PSQL_LOG" ] && [ ! -s "$DOCKER_LOG" ] && [ ! -s "$NPX_LOG" ]; then
    pass "refuses a database that is not sorocart_test ($url)"
  else
    fail "refuses a database that is not sorocart_test ($url) (rc=$RC)"
  fi
done

# 2. psql on PATH is used, against the postgres admin database; no docker.
run_db "$WITH_PSQL" STUB_EXISTS=1
if [ "$RC" -eq 0 ] && grep -q 'localhost:5432/postgres ' "$PSQL_LOG" \
  && [ ! -s "$DOCKER_LOG" ] \
  && grep -q 'sorocart_test?schema=public|prisma db push' "$NPX_LOG"; then
  pass "uses psql when it is on PATH"
else
  fail "uses psql when it is on PATH (rc=$RC, psql: $(cat "$PSQL_LOG"), docker: $(cat "$DOCKER_LOG"), npx: $(cat "$NPX_LOG"))"
fi

# 2b. The admin URL drops the query string.
if grep -q 'postgres://\|postgresql://postgres:postgres@localhost:5432/postgres ' "$PSQL_LOG" \
  && ! grep -q 'postgres?' "$PSQL_LOG"; then
  pass "admin URL has no query string"
else
  fail "admin URL has no query string ($(cat "$PSQL_LOG"))"
fi

# 3. CREATE DATABASE only when missing.
run_db "$WITH_PSQL" STUB_EXISTS=
if [ "$RC" -eq 0 ] && grep -q 'CREATE DATABASE sorocart_test' "$PSQL_LOG"; then
  pass "creates the database when it is missing"
else
  fail "creates the database when it is missing (rc=$RC, psql: $(cat "$PSQL_LOG"))"
fi
run_db "$WITH_PSQL" STUB_EXISTS=1
if [ "$RC" -eq 0 ] && ! grep -q 'CREATE DATABASE' "$PSQL_LOG"; then
  pass "does not create the database when it exists"
else
  fail "does not create the database when it exists (rc=$RC, psql: $(cat "$PSQL_LOG"))"
fi

# 4. No psql -> docker compose.
run_db "$NO_PSQL" STUB_EXISTS=1
if [ "$RC" -eq 0 ] && grep -q 'compose exec -T db psql' "$DOCKER_LOG" && [ ! -s "$PSQL_LOG" ]; then
  pass "falls back to docker compose when psql is absent"
else
  fail "falls back to docker compose when psql is absent (rc=$RC, docker: $(cat "$DOCKER_LOG"), err: $ERR)"
fi

# 5. Unreachable Postgres -> clear message, no prisma.
run_db "$WITH_PSQL" STUB_PSQL_EXIT=2
if [ "$RC" -ne 0 ] && grep -q 'Could not reach Postgres' <<<"$ERR" && [ ! -s "$NPX_LOG" ]; then
  pass "stops with a clear message when Postgres is unreachable"
else
  fail "stops with a clear message when Postgres is unreachable (rc=$RC, err: $ERR)"
fi

echo "# $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
