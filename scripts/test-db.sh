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

# Only URL form is accepted: a libpq key/value string would pass the checks
# here but be read by psql as a different server and database.
case "$URL" in
  postgres://* | postgresql://*) ;;
  *)
    echo "Refusing to run: E2E_DATABASE_URL must start with postgresql://" >&2
    exit 1
    ;;
esac

# The part between "://" and the last "/" is user:password@host:port. An extra
# "/" or "?" there (e.g. in an unescaped password) makes libpq read a different
# host or database than the name guard above checked, so refuse it.
AUTHORITY="${URL#*://}"
AUTHORITY="${AUTHORITY%/*}"
case "$AUTHORITY" in
  */* | *\?*)
    echo "Refusing to run: E2E_DATABASE_URL has a '/' or '?' before the database name (percent-encode it in the password)." >&2
    exit 1
    ;;
esac

# Admin connection: same server, database "postgres", no query string.
ADMIN_URL="${URL%%\?*}"
ADMIN_URL="${ADMIN_URL%/*}/postgres"

# Run SQL against the admin database: psql if installed, else the compose db.
run_sql() {
  if command -v psql >/dev/null 2>&1; then
    # -w: never prompt for a password; no stdin; bounded connect time.
    PGCONNECT_TIMEOUT=5 psql -w "$ADMIN_URL" -Atc "$1" </dev/null
  else
    docker compose exec -T db psql -U postgres -d postgres -Atc "$1" </dev/null
  fi
}

if ! EXISTS="$(run_sql "SELECT 1 FROM pg_database WHERE datname = 'sorocart_test'")"; then
  echo "Could not reach Postgres (uses psql if installed, otherwise docker compose db). Start it or set E2E_DATABASE_URL." >&2
  exit 1
fi
if [ "$EXISTS" != "1" ]; then
  echo "Creating database sorocart_test"
  run_sql 'CREATE DATABASE sorocart_test' >/dev/null
else
  echo "Database sorocart_test already exists"
fi

DATABASE_URL="$URL" npx prisma db push --skip-generate
