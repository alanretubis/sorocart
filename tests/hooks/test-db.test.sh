#!/usr/bin/env bash
# Tests for scripts/test-db.sh. Stubs `psql`, `docker` and `npx` on PATH so no
# real database is contacted and no real `prisma db push` runs. Checks the
# name guard, the psql path, create-only-when-missing, the docker compose
# fallback (PATH without psql) and the unreachable-Postgres message.
set -euo pipefail

unset E2E_DATABASE_URL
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
printf 'PGCONNECT_TIMEOUT=%s\n' "${PGCONNECT_TIMEOUT-}" >"$PSQL_ENV"
[ "${STUB_PSQL_EXIT:-0}" -eq 0 ] || exit "$STUB_PSQL_EXIT"
case "$*" in *"SELECT 1"*) printf '%s' "${STUB_EXISTS-1}" ;; esac
exit 0
STUB
cat >"$STUB_DIR/docker" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$DOCKER_LOG"
[ "${STUB_DOCKER_EXIT:-0}" -eq 0 ] || exit "$STUB_DOCKER_EXIT"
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
PSQL_ENV="$WORK/psql.env"
export PSQL_LOG DOCKER_LOG NPX_LOG PSQL_ENV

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

# 1. Wrong names, and URLs where "/" or "?" in the authority could redirect
# libpq, are refused before anything else runs, on both paths.
for label in psql docker; do
  if [ "$label" = psql ]; then P="$WITH_PSQL"; else P="$NO_PSQL"; fi
  for url in \
    "postgresql://postgres:postgres@localhost:5432/sorocart?schema=public" \
    "postgresql://postgres:postgres@localhost:5432/sorocart_test_x?schema=public" \
    "postgresql://postgres:postgres@localhost:5432/?schema=public" \
    "postgresql://postgres:5432/x@localhost:5432/sorocart_test" \
    "postgresql://postgres:a?b@localhost:5432/sorocart_test" \
    "postgresql://postgres:a?b/c@localhost:5432/sorocart_test?schema=public" \
    "host=evil.example dbname=x/sorocart_test" \
    "localhost:5432/sorocart_test"; do
    run_db "$P" E2E_DATABASE_URL="$url"
    if [ "$RC" -eq 1 ] && grep -q 'Refusing to run' <<<"$ERR" \
      && [ ! -s "$PSQL_LOG" ] && [ ! -s "$DOCKER_LOG" ] && [ ! -s "$NPX_LOG" ]; then
      pass "[$label] refuses $url"
    else
      fail "[$label] refuses $url (rc=$RC, err: $ERR)"
    fi
  done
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
if grep -q 'postgresql://postgres:postgres@localhost:5432/postgres ' "$PSQL_LOG" \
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

# 4. No psql -> docker compose; create only when missing.
run_db "$NO_PSQL" STUB_EXISTS=1
if [ "$RC" -eq 0 ] && grep -q 'compose exec -T db psql' "$DOCKER_LOG" && [ ! -s "$PSQL_LOG" ] \
  && ! grep -q 'CREATE DATABASE' "$DOCKER_LOG" && grep -q 'prisma db push' "$NPX_LOG"; then
  pass "falls back to docker compose when psql is absent; existing database is not created"
else
  fail "docker fallback with existing database (rc=$RC, docker: $(cat "$DOCKER_LOG"), err: $ERR)"
fi
run_db "$NO_PSQL" STUB_EXISTS=
if [ "$RC" -eq 0 ] && grep -q 'CREATE DATABASE sorocart_test' "$DOCKER_LOG" && [ ! -s "$PSQL_LOG" ]; then
  pass "docker path creates the database when it is missing"
else
  fail "docker path creates the database when missing (rc=$RC, docker: $(cat "$DOCKER_LOG"))"
fi

# 5. Unreachable Postgres -> clear message, no prisma, on both paths.
run_db "$WITH_PSQL" STUB_PSQL_EXIT=2
if [ "$RC" -ne 0 ] && grep -q 'Could not reach Postgres' <<<"$ERR" && [ ! -s "$NPX_LOG" ]; then
  pass "[psql] stops with a clear message when Postgres is unreachable"
else
  fail "[psql] unreachable (rc=$RC, err: $ERR)"
fi
run_db "$NO_PSQL" STUB_DOCKER_EXIT=1
if [ "$RC" -ne 0 ] && grep -q 'Could not reach Postgres' <<<"$ERR" && [ ! -s "$NPX_LOG" ]; then
  pass "[docker] stops with a clear message when Postgres is unreachable"
else
  fail "[docker] unreachable (rc=$RC, err: $ERR)"
fi

# 6. psql never prompts: -w is passed.
run_db "$WITH_PSQL" STUB_EXISTS=1
if [ "$RC" -eq 0 ] && grep -q -- '^-w ' "$PSQL_LOG" && grep -q 'PGCONNECT_TIMEOUT=5' "$WORK/psql.env"; then
  pass "psql is called with -w and a connect timeout"
else
  fail "psql -w / PGCONNECT_TIMEOUT (rc=$RC, psql: $(cat "$PSQL_LOG"), env: $(cat "$WORK/psql.env" 2>/dev/null))"
fi

# 7. Password characters: "@" is passed through to psql unchanged; "/" and "?" are refused (case 1).
run_db "$WITH_PSQL" STUB_EXISTS=1 E2E_DATABASE_URL='postgresql://postgres:p%40ss@localhost:5432/sorocart_test?schema=public'
if [ "$RC" -eq 0 ] && grep -q 'postgresql://postgres:p%40ss@localhost:5432/postgres ' "$PSQL_LOG"; then
  pass "percent-encoded password reaches psql unchanged"
else
  fail "encoded password (rc=$RC, psql: $(cat "$PSQL_LOG"))"
fi
run_db "$WITH_PSQL" STUB_EXISTS=1 E2E_DATABASE_URL='postgresql://postgres:p@ss@localhost:5432/sorocart_test?schema=public'
if [ "$RC" -eq 0 ] && grep -q 'postgresql://postgres:p@ss@localhost:5432/postgres ' "$PSQL_LOG"; then
  pass "raw @ in the password reaches psql with the same authority"
else
  fail "raw @ password (rc=$RC, psql: $(cat "$PSQL_LOG"))"
fi

echo "# $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
