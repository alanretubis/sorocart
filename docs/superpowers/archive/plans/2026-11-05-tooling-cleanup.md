# Tooling Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make a fresh checkout, a linked worktree and CI all install and run the UI check the same way, with no flags to remember and no `SKIP_UI_CHECK` needed.

**Architecture:** Three independent fixes to existing tooling: regenerate the lockfile so plain `npm ci` works, let `scripts/test-db.sh` reach Postgres through `psql` before falling back to `docker compose`, and document (and ignore) a compose override for running against an already-running database.

**Tech Stack:** npm 10 / Node 22, bash, Docker Compose, Postgres 15, GitHub Actions.

**Spec:** Observed problems, no separate spec. Findings from the Phase 12 review: `npm ci` fails on `develop` with "Missing: webpack@5.112.2 from lock file" (the lockfile was generated with `--legacy-peer-deps`); `scripts/test-db.sh` fails in any checkout that has no `docker compose` db of its own (every Orca worktree), which forced `SKIP_UI_CHECK=1` on four commits. Verified in a scratch copy: `npm install --package-lock-only` raises no `ERESOLVE` conflict, afterwards both `npm ci --dry-run` and `npm ci --legacy-peer-deps --dry-run` exit 0.

## Global Constraints

- Branch `chore/tooling-cleanup` from `develop`; conventional commits (`chore:`, `fix:`, `docs:`, `test:`).
- Never touch any database except `sorocart_test` (the guard in `scripts/test-db.sh` and `tests/e2e/helpers/test-db-url.ts` stays exactly as strict as it is).
- Never run `docker compose down -v` (wipes the database).
- No application code changes: `src/` is untouched by this plan.
- Docs never name any outside website or product used as a visual reference.

## Review Focus

- `scripts/test-db.sh` with `psql` on PATH but Postgres unreachable: it must fail with a clear message, not silently fall back to a different database or hang.
- `E2E_DATABASE_URL` with a password containing special characters: the existing "refuse anything ambiguous" behaviour must still hold on the new `psql` path.
- Target database name other than `sorocart_test` (including `sorocart_test_x`, `sorocart`, an empty name): refused on both the `psql` path and the docker path, before any connection is made.
- `sorocart_test` already exists: no `CREATE DATABASE` is issued (idempotent), on both paths.
- A lockfile that is correct for plain `npm ci` but breaks `npm ci --legacy-peer-deps`: neither must fail, because CI and the Dockerfile may be on different flags during the transition.

---

### Task 1: Lockfile that works with plain `npm ci`

**Files:**
- Modify: `package-lock.json` (regenerated, no other file changes except the two below)
- Modify: `Dockerfile` (line `RUN npm install --legacy-peer-deps` becomes `RUN npm ci`)
- Modify: `.github/workflows/test.yml` (both `npm ci --legacy-peer-deps` lines become `npm ci`)
- Modify: `docs/testing.md` (any mention of the flag; search with `grep -n legacy-peer-deps docs/testing.md`)

**Interfaces:**
- Produces: `npm ci` exits 0 on a clean checkout with Node 22 / npm 10; `npm ci --legacy-peer-deps` also exits 0.

- [ ] **Step 1: Reproduce the failure.** Run `npm ci --dry-run`. Expected: exit 1, "Missing: webpack@5.112.2 from lock file".
- [ ] **Step 2: Regenerate the lockfile only.** Run `npm install --package-lock-only`. Expected: no `ERESOLVE`; `git diff --stat` shows only `package-lock.json` changed (about 590 lines, adding peer packages such as `webpack`).
- [ ] **Step 3: Verify both install modes.** Run `npm ci --dry-run` and `npm ci --legacy-peer-deps --dry-run`. Expected: both exit 0.
- [ ] **Step 4: Drop the flag in the Dockerfile and `.github/workflows/test.yml`**, and fix the docs sentence if one mentions it. Keep `npm ci` in the Dockerfile only if `package*.json` is copied first (it is, line 4); the image must still build.
- [ ] **Step 5: Prove it end to end.** Run `docker compose build app` (builds the image with `npm ci`), then `npm ci && npx tsc --noEmit && npm run test:ci`. Expected: build succeeds, `tsc` clean, 414+ tests pass.
- [ ] **Step 6: Commit** `chore: regenerate the lockfile so plain npm ci works`. Push and confirm the PR's `test` and `e2e` CI jobs pass with the flag removed.

---

### Task 2: `scripts/test-db.sh` works without a compose database

**Files:**
- Modify: `scripts/test-db.sh`
- Create: `tests/hooks/test-db.test.sh` (stubs `psql`, `docker` and `npx` on PATH, like `tests/hooks/ui-check.test.sh` stubs `npm`)
- Modify: `package.json` (`test:hooks` runs both scripts: `bash tests/hooks/ui-check.test.sh && bash tests/hooks/test-db.test.sh`)
- Modify: `docs/testing.md` (the "Postgres must be running" lines near `scripts/test-db.sh`)

**Interfaces:**
- Consumes: the existing name check at the top of `scripts/test-db.sh` (URL query stripped, last `/` segment must equal `sorocart_test`); keep it first and unchanged.
- Produces: `scripts/test-db.sh` behaviour: (1) refuse a wrong name before anything else; (2) if `psql` is on PATH, run the existence check and `CREATE DATABASE` through `psql "$ADMIN_URL"` where `ADMIN_URL` is `E2E_DATABASE_URL` with the database name replaced by `postgres` and the query string removed; (3) otherwise use `docker compose exec -T db psql ...` as today; (4) finish with `prisma db push` as today.

- [ ] **Step 1: Write the failing test** `tests/hooks/test-db.test.sh`, same harness style as `ui-check.test.sh` (`pass`/`fail` helpers, `# N passed, M failed` footer, exit 1 on any failure). Cases, each asserting what the stubs recorded:
  - `refuses a database that is not sorocart_test` for names `sorocart`, `sorocart_test_x`, and an empty path: exit 1, stderr contains `Refusing to run`, and the stub logs are empty (no `psql`, `docker` or `npx` call).
  - `uses psql when it is on PATH`: stub `psql` logs its arguments and answers the existence query with `1`; assert the log has a call whose URL ends in `/postgres`, no `docker` call, and `npx prisma db push` ran with `DATABASE_URL` ending `sorocart_test?schema=public`.
  - `creates the database only when it is missing`: stub answers empty → log contains `CREATE DATABASE sorocart_test`; answers `1` → log does not.
  - `falls back to docker compose when psql is absent`: PATH without `psql`, stub `docker` logs its arguments → log contains `compose exec -T db psql`.
  - `stops with a clear message when Postgres is unreachable`: stub `psql` exits 2 → script exits non-zero, stderr contains `Could not reach Postgres`, no `npx` call.
- [ ] **Step 2: Run it to see it fail.** `bash tests/hooks/test-db.test.sh`. Expected: FAIL (psql path and message do not exist yet; the refusal cases may already pass).
- [ ] **Step 3: Implement the script change.** Add a function `run_sql()` that takes the SQL as `$1` and uses `psql "$ADMIN_URL" -Atc "$1"` when `command -v psql` succeeds, else `docker compose exec -T db psql -U postgres -d postgres -Atc "$1"`. Derive `ADMIN_URL` with parameter expansion only (no new dependencies). Wrap the existence check so a non-zero exit prints `Could not reach Postgres (tried psql, then docker compose db). Start it or set E2E_DATABASE_URL.` to stderr and exits 1.
- [ ] **Step 4: Run it to see it pass.** `bash tests/hooks/test-db.test.sh` then `npm run test:hooks`. Expected: all cases `ok`, both scripts pass.
- [ ] **Step 5: Run the real thing in this worktree** (no compose database here): `scripts/test-db.sh`. Expected: "Database sorocart_test already exists" and "The database is already in sync", exit 0.
- [ ] **Step 6: Update `docs/testing.md`** so the commands say Postgres must be reachable on `localhost:5432` (any container or install), `psql` is used if installed, otherwise `docker compose up -d db`. Remove the claim that it needs `docker compose`.
- [ ] **Step 7: Prove the hook now passes without a bypass.** In this worktree, make a trivial `src/` change in a scratch commit, run `git commit` with no `SKIP_UI_CHECK`, and confirm `npm run test:ui` runs to completion and the commit succeeds; then `git reset --hard HEAD~1`. Expected: commit accepted.
- [ ] **Step 8: Commit** `fix: let test-db.sh reach Postgres through psql, not only docker compose`.

---

### Task 3: Run the app against an existing database

**Files:**
- Create: `docker-compose.override.example.yml`
- Modify: `.gitignore` (add `docker-compose.override.yml`)
- Modify: `docs/testing.md` or `README.md` (one short section; use whichever already documents `docker compose up`)

**Interfaces:**
- Produces: copying the example to `docker-compose.override.yml` and running `docker compose up -d --no-deps app` starts only the app, on the existing database, with no `.env` needed.

- [ ] **Step 1: Write `docker-compose.override.example.yml`.** One service `app` whose `environment` sets `DATABASE_URL` to `postgresql://postgres:postgres@<existing-db-container>:5432/sorocart?schema=public`, `STELLAR_NETWORK=testnet`, `STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org`, `NEXTAUTH_SECRET` and `NEXTAUTH_URL`, and `networks: [default, existing_db_network]` with `existing_db_network` declared `external: true`. Comment each placeholder.
- [ ] **Step 2: Add `docker-compose.override.yml` to `.gitignore`** and confirm `git check-ignore docker-compose.override.yml` prints the name.
- [ ] **Step 3: Document it** in three short lines: when to use it (another checkout already runs the database on 5432), the copy command, and `docker compose up -d --no-deps app` (never plain `up`, which would start a second database and clash on 5432).
- [ ] **Step 4: Verify.** Copy the example to `docker-compose.override.yml`, fill the placeholders for the running database container, run `docker compose config` (expected: exit 0 and the merged `DATABASE_URL`), run `docker compose up -d --no-deps app`, then `curl -s -o /dev/null -w "%{http_code}" localhost:3000` (expected `200`) and `curl -s "localhost:3000/api/store/layout?publicKey=x"` (expected JSON with `"layout":[]`). Delete the copied override afterwards if it should not stay.
- [ ] **Step 5: Commit** `docs: add a compose override example for running against an existing database`.
