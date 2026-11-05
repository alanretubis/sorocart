#!/usr/bin/env bash
# Create the isolated browser-test database (sorocart_test) in the reachable
# Postgres (via psql, else the compose db container) if it is missing, then sync the Prisma schema into it.
# Idempotent. Refuses to touch any database other than sorocart_test.
set -euo pipefail

cd "$(dirname "$0")/.."

URL="${E2E_DATABASE_URL:-postgresql://postgres:postgres@localhost:5432/sorocart_test?schema=public}"

# Database name = last path segment, without the query string.
DB_NAME="${URL%%\?*}"
DB_NAME="${DB_NAME##*/}"

if [ "$DB_NAME" != "sorocart_test" ]; then
  echo "Refusing to run: target database is '$DB_NAME', expected exactly 'sorocart_test'." >&2
  exit 1
fi

# Admin connection: same server, database "postgres", no query string.
ADMIN_URL="${URL%%\?*}"
ADMIN_URL="${ADMIN_URL%/*}/postgres"

# Run SQL against the admin database: psql if installed, else the compose db.
run_sql() {
  if command -v psql >/dev/null 2>&1; then
    psql "$ADMIN_URL" -Atc "$1"
  else
    docker compose exec -T db psql -U postgres -d postgres -Atc "$1"
  fi
}

if ! EXISTS="$(run_sql "SELECT 1 FROM pg_database WHERE datname = 'sorocart_test'")"; then
  echo "Could not reach Postgres (tried psql, then docker compose db). Start it or set E2E_DATABASE_URL." >&2
  exit 1
fi
if [ "$EXISTS" != "1" ]; then
  echo "Creating database sorocart_test"
  run_sql 'CREATE DATABASE sorocart_test' >/dev/null
else
  echo "Database sorocart_test already exists"
fi

DATABASE_URL="$URL" npx prisma db push --skip-generate
