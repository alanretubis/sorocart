#!/usr/bin/env bash
# Create the isolated browser-test database (sorocart_test) in the running
# Postgres container if it is missing, then sync the Prisma schema into it.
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

EXISTS="$(docker compose exec -T db psql -U postgres -d postgres -Atc \
  "SELECT 1 FROM pg_database WHERE datname = 'sorocart_test'")"
if [ "$EXISTS" != "1" ]; then
  echo "Creating database sorocart_test"
  docker compose exec -T db psql -U postgres -d postgres -c 'CREATE DATABASE sorocart_test'
else
  echo "Database sorocart_test already exists"
fi

DATABASE_URL="$URL" npx prisma db push --skip-generate
