# Testing Guidelines for SoroCart Development

This document describes how to write and run tests for **every new feature** in the SoroCart codebase. It is referenced from the branching strategy and should be kept up‑to‑date. This file holds the rules and commands; [testing/examples.md](testing/examples.md) has worked passing and failing examples and [testing/e2e-coverage.md](testing/e2e-coverage.md) lists what each browser spec covers. Open those only when your task needs them.

---

## General Principles
- **Test‑driven development** is encouraged. Write the failing test first, then implement the feature to make it pass.
- Tests must run on the CI pipeline (GitHub Actions) and **must pass** before a PR can be merged.
- Use **Jest** as the test runner and **React Testing Library** for UI components.
- Keep tests fast; avoid real network calls. Mock external services (e.g., Stellar SDK, Prisma) when needed.

---

## Project Test Setup
Jest, React Testing Library and `@testing-library/jest-dom` / `user-event` are dev dependencies in `package.json`. Configuration lives in the repo root:

- `jest.config.js` uses `next/jest`, so SWC compiles TypeScript and JSX (`tsconfig.json` sets `jsx: preserve`, which is why `ts-jest` is not used). The default environment is `jsdom`, and `@/*` maps to `src/*`.
- `jest.setup.ts` imports `@testing-library/jest-dom` for matchers such as `toBeInTheDocument`.
- Tests are files named `*.test.ts` / `*.test.tsx` under `src/`, usually in a `__tests__` folder next to the code.
- API route tests run in Node instead of jsdom. Put this docblock at the very top of the file:
  ```ts
  /** @jest-environment node */
  ```

The app runs in Docker, so run tests there:
```bash
docker compose exec -T app npm run test:ci
docker compose exec -T app npx tsc --noEmit
```
After changing dependencies or the Prisma schema, rebuild with `docker compose up --build -d -V app` (`-V` refreshes the anonymous `node_modules` volume, which holds the generated Prisma client; never use `down -v`, which wipes the database).

### Lint

`npm run lint` runs `eslint src --max-warnings 3` with the flat configuration in `eslint.config.mjs`. It uses ESLint 9 and the Next.js 16 Core Web Vitals and TypeScript presets. The hooks and dependency checks remain enabled. Three new React Compiler diagnostics are deferred while this app uses the existing effect and ref patterns. The three known image warnings are in `ProductCard`, `ProductManager`, and `StarterImagePicker`, where the image hosts depend on owner configuration. Run lint inside the local Docker stack. The development and production scripts use webpack for Serwist's service-worker plugin.

**GitHub Actions is turned off for this repository (2026-12-15, owner decision), so the CI described on this page does not run for now.** Until it is turned on, the full `npm run test:ui` on the owner's machine is the check before a PR merges; put its result in the pull request.

When enabled, CI (`.github/workflows/test.yml`) runs on pull requests to `develop` and `main`: the `test` job runs `npx tsc --noEmit`, `npm run lint`, `npm run test:ci` and `npm run test:hooks`; the `e2e` job runs the browser tests (see [UI check before every commit and in CI](#ui-check-before-every-commit-and-in-ci)).

### Running the app against an existing database
Use this when another checkout already runs Postgres on 5432. Copy the example, fill in the placeholders, then start only the app:
```bash
cp docker-compose.override.example.yml docker-compose.override.yml
docker compose up -d --no-deps app   # never plain `up`: it would start a second database and clash on 5432
```
`docker-compose.override.yml` is git-ignored and local only; Compose loads it automatically, so while it exists it silently changes every `docker compose up`. Delete it to return to the default setup.

### Owner's local Docker stack (`sorocart-local`)
On the owner's machine the project runs in Docker. Use this stack. Do not start the plain `docker-compose.yml` stack, and do not try to install dependencies on the host: the host `node_modules` is an empty, root-owned folder left behind by Compose.

- **Engine:** Docker Desktop, context `desktop-linux`. Start it with `systemctl --user start docker-desktop`. Starting Desktop makes `desktop-linux` the current context, and the owner's other projects run on the `default` engine. So prefix every SoroCart command with `DOCKER_CONTEXT=desktop-linux` and never change the global context.
- **Project and files:** `-p sorocart-local -f docker-compose.restore.local.yml`. The compose file is git-ignored and local only. It holds the database password: read the password from the container with `printenv POSTGRES_PASSWORD` and never copy it into docs or commits.
- **Data:** the `sorocart-local_postgres_data` volume, restored from the checksum-verified `artifacts/backups/sorocart-20261124/postgres15-before-restore.tar.gz` (3 users, 3 stores, 12 products, 3 orders). Docker Desktop's disk image was recreated on 2026-12-11 and the volume was lost; it was restored again on 2026-12-13 with matching row counts. The schema was then brought up to `develop` with `prisma db push` (additive only) and backed up to `artifacts/backups/sorocart-20261213/sorocart-schema-current.dump` (`pg_dump -Fc`). On 2026-12-16 it was updated to `develop` again, which dropped the old `WalletSession` table; the backup from just before is `artifacts/backups/sorocart-20261216/sorocart-before-update.dump`. Never run `docker compose down -v` or delete the volume, and keep a fresh backup in `artifacts/backups/`: a Docker Desktop reset deletes it.
- **Code in the container:** only `src/` is mounted, read-only, at `/app/src`. Everything else (`tests/`, `scripts/`, `prisma/`, `package.json`) is copied into the image when it is built. After changing such a file, copy it in (`docker compose ... cp <file> app:/app/<file>`) or rebuild. After a dependency or Prisma schema change, rebuild: `up -d --build app`. Each app start runs `prisma db push` against `sorocart`, so starting it is a schema change to the dev database.
- **Multi-store schema (Release A):** once the app image has the store-handles schema, its start-up `until npx prisma db push --skip-generate` loop prints `Waiting for database...` forever: Prisma stops on the data-loss warning (new unique `Store.handle`, dropped unique `Store.userId`) and the loop treats that as "database not ready". The database is fine. The owner applies the schema once, with approval and after a backup, as in [deployment.md, Release A](deployment.md#release-a-this-release); the app then starts normally. Never add `--accept-data-loss` yourself to get past the loop.

```bash
export DOCKER_CONTEXT=desktop-linux
F="-p sorocart-local -f docker-compose.restore.local.yml"
docker compose $F up -d db && docker compose $F up -d --build app    # app on http://localhost:3000
docker compose $F exec -T app node_modules/.bin/tsc --noEmit
docker compose $F exec -T app npm run lint
docker compose $F exec -T app npm run test:ci
```

**Isolated test database.** `sorocart_test` lives in the same `db` container. Create it and sync its schema from inside the stack, which you can do without psql on the host:
```bash
docker compose $F exec -T db psql -U postgres -d postgres -c 'CREATE DATABASE sorocart_test'   # once
PW=$(docker compose $F exec -T db printenv POSTGRES_PASSWORD | tr -d '\r')
URL="postgresql://postgres:${PW}@db:5432/sorocart_test?schema=public"
docker compose $F exec -T -e DATABASE_URL="$URL" app node_modules/.bin/prisma db push --skip-generate
docker compose $F exec -T -e REFUND_DB_TEST_URL="$URL" app node_modules/.bin/jest --runInBand src/lib/refunds/__tests__/concurrency.integration.test.ts
```

**Browser tests** run in a separate Playwright container (`Dockerfile.e2e`, `docker-compose.e2e.yml`), because the `app` image is Alpine, which Playwright's Chromium does not support. The checkout is mounted live, so do not edit source or tests during a run. The container runs as the host user (`UID`/`GID`, default 1000) and uses `sorocart_test` on the stack's `db`. Rebuild it after dependency or Prisma schema changes; `run --rm` discards the anonymous `node_modules` volume, so each run starts from the image. Keep the image tag in `Dockerfile.e2e` equal to the pinned `@playwright/test` version.
```bash
E="$F -f docker-compose.e2e.yml --profile e2e"
docker compose $E build e2e
docker compose $E run --rm e2e                                                   # the full `npm run test:ui`
docker compose $E run --rm e2e node_modules/.bin/playwright test tests/e2e/refund-records.spec.ts   # selected specs
```
Run lint in the `app` container instead (it needs to write to the host's root-owned `.next`). The pre-commit hook runs the same check (focused or full, see below) in this container once the clone opts in (local git config, set on the owner's machine). It blocks the commit if Docker or the stack is down; start the stack and commit again, do not bypass it.
```bash
git config sorocart.uiCheckCompose "-p sorocart-local -f docker-compose.restore.local.yml -f docker-compose.e2e.yml --profile e2e"
git config sorocart.uiCheckDockerContext desktop-linux
```

---

## How to Run the Full Test Suite
```bash
npm test                # runs Jest (watch mode when attached to a terminal)
npm run test:ci         # runs once, in band, then the admin CLI tests (used in CI)
npm run test:admin-cli  # only the `node:test` suite for `scripts/platform-admin.mjs`
```
All scripts are defined in `package.json`. `test:ci` includes `test:admin-cli`, so `test:ui` and the pre-commit hook run it too.

---

## Checklist for Feature Branches
- [ ] Added/updated unit tests for new components or hooks.
- [ ] Added/updated integration tests for API routes.
- [ ] If the branch changes what a user sees: added/updated a browser test in `tests/e2e/`, and `npm run test:ui` passed before each commit (screenshots are never committed).
- [ ] All tests pass locally (`npm test`) and `npm run lint` reports no errors.
- [ ] CI pipeline runs the tests and reports success.
- [ ] Documented test cases (both passing and intentionally failing examples) in [testing/examples.md](testing/examples.md), and new browser specs in [testing/e2e-coverage.md](testing/e2e-coverage.md).

Following this guide ensures every new feature is well‑tested, reducing regressions and keeping the codebase reliable.

After dependency changes or a Prisma schema change, rebuild with `docker compose up --build -d -V app` because `node_modules` (which holds the generated Prisma client) is an anonymous volume: the container syncs the schema on start (`prisma db push --skip-generate`) but only generates the client when the image is built (never `docker compose down -v`; that would wipe the database). For local runs on the host, run `npx prisma generate` after a schema change.

---

## Browser tests (Playwright)
Jest (jsdom) cannot check layout, real pointer input or scrolling, so `tests/e2e/*.spec.ts` run the real app in Chromium. They run on the **host** (not in the `app` container), against a production build served on port 3100 and an isolated Postgres database.

```bash
npx playwright install chromium   # once per machine (CI uses `npx playwright install --with-deps chromium`)
docker compose up -d db        # only if you have no other Postgres on localhost:5432 (any container or install works)
scripts/test-db.sh             # creates sorocart_test if missing, then `prisma db push` into it
npm run test:e2e               # headless, `desktop` (1280x800) and `mobile` (375x667 touch) projects
npm run test:e2e:ui            # Playwright UI mode
```

- `scripts/test-db.sh` needs Postgres reachable on `localhost:5432` (any container or install). It uses `psql` if installed, otherwise `docker compose exec db psql`, and stops with "Could not reach Postgres" if neither works. It refuses to run unless the target database is exactly `sorocart_test`. Override the connection with `E2E_DATABASE_URL` (default `postgresql://postgres:postgres@localhost:5432/sorocart_test?schema=public`). `playwright.config.ts` enforces the same rule (`tests/e2e/helpers/test-db-url.ts`) and throws at load time for any other database name. The development database `sorocart` is never touched.
- Schema changes: the newsletter sign-up adds a `NewsletterSubscription` table (one row per store and lower-cased email). An existing database needs a one-time `npx prisma db push` to get it: `scripts/test-db.sh` does this for `sorocart_test`, and the Docker `app` container runs `prisma db push --skip-generate` on every start; run it by hand (with that database's `DATABASE_URL`) for any other database. The Prisma client must be regenerated too, or the new table's routes fail with 500 (and the Dashboard count shows 0): on the host run `npx prisma generate`; the `app` container generates its client only when the image is built, into the anonymous `node_modules` volume, so a restart is not enough and it must be rebuilt and recreated with `docker compose up --build -d -V app` (as after dependency changes; never `down -v`).
- Isolation from the dev app: Playwright builds into `.next-e2e` (`NEXT_DIST_DIR`) and serves on port 3100, so the dev server on port 3000 and its `.next` build keep running. A server already listening on 3100 is NOT reused by default, because it may have been built against another database. Set `E2E_REUSE_SERVER=1` to reuse one locally for faster reruns, only if you started it yourself against `sorocart_test`; CI always starts a fresh one.
- Test clock: `store-availability.spec.ts` moves billing time with the `x-sorocart-test-now` header, which the app honours only when started with `E2E_CLOCK=1` (set in `playwright.config.ts`); a server reused with `E2E_REUSE_SERVER=1` must have been started with it too.
- Artifacts (traces, failure screenshots) and review screenshots are saved under `test-results/` (reports in `playwright-report/`). They are git-ignored and **never committed**; there are no baseline images or pixel comparisons. Tests assert layout, computed styles and behaviour instead.
- Accessibility scans use axe; known failures live in `KNOWN_EXCEPTIONS` in `tests/e2e/helpers/a11yExceptions.ts`. Add an entry only for a genuine app issue reported to the owner; never to make a scan pass. Details and the current list: [e2e coverage](testing/e2e-coverage.md#accessibility-contrast-and-review-screenshots).
- Shared fixtures (`owner`, `api`) and layout, block and builder helpers are described in [e2e coverage](testing/e2e-coverage.md#fixtures-and-helpers-testse2e).
- Signing in. The `owner` fixture signs in by wallet through the real challenge and verify routes (`helpers/auth.ts`, `authenticate`). `helpers/admin.ts` has `signInByEmail(request, address, baseURL)`, which signs an owner or admin in by emailed code (`/api/auth/email/start` then `/verify`), reading the code from the fake inbox with `emailedCode`; `adminEmail()` and `adminCookies()` give the run's platform admin, signed in once in global setup. The app sends one code per address a minute, so give each test its own address, such as `owner-<uuid>@example.com`. No test-login route exists. Use only placeholder addresses.
- Cleaning up. `deleteAccountByEmail(email)` removes an account made by emailed code or Google, with its stores, sessions and codes. `deleteOwner(publicKey)` does the same for a wallet owner. `seedPlatformAdmin(email)` and `deletePlatformAdminAccount(email)` make and remove a test admin. `expireSessionsByEmail(email)` ends an email session so a test can sign in again in place. All of `helpers/db.ts` connects only to a database that passes the `sorocart_test` guard.
- Wallet-link concurrency. `src/lib/auth/__tests__/linkWallet.integration.test.ts` races two accounts for one wallet on real PostgreSQL. It is skipped unless `OWNER_DB_TEST_URL` is set, and the URL must pass the same `sorocart_test` guard. Run it only with the owner's approval to write that database: `OWNER_DB_TEST_URL="$E2E_DATABASE_URL" node_modules/.bin/jest src/lib/auth/__tests__/linkWallet.integration.test.ts`.

## UI check before every commit and in CI
Rule: every feature branch that changes what a user sees adds or updates a browser test, and the UI check passes before each commit. Screenshots are never committed. In plans, a task's browser-check step is "the browser spec passes", not a manual look at the app.

- `npm run test:ui` is the UI check: `npx tsc --noEmit`, `npm run test:ci`, `scripts/test-db.sh` (Postgres must be reachable on `localhost:5432`; `docker compose up -d db` if you have none) and `npm run test:e2e`. Run it on the host, or in the [Playwright container](#owners-local-docker-stack-sorocart-local).
- Enable the pre-commit hook once per clone with `npm run prepare` (sets `git config core.hooksPath .githooks`; `npm install` also runs it). The setting is shared by all worktrees of the clone. The hook (`.githooks/pre-commit`) runs `scripts/ui-check.sh` from the root of the current checkout, so it works in linked worktrees.
- `scripts/ui-check.sh` runs only when the staged changes (including deletions and moves) touch `src/` outside `__tests__` folders, `tests/e2e/` or `playwright.config.ts`; any other commit (docs, unit tests only) passes immediately. A failure blocks the commit.
- Per commit the hook runs the related browser tests: `npm run test:ui:specs -- <specs>` (tsc, Jest, test DB, then only those Playwright specs). The specs are the staged specs, `smoke.spec.ts`, and whatever `tests/e2e/ui-check-map.txt` maps each staged path to. It runs the full `npm run test:ui` when a staged path is wide-reach (an `ALL` rule: auth, db, prisma, layout, helpers, config, `package.json`...), when a path matches no rule (the hook says which), or with `UI_CHECK_FULL=1 git commit`. Run the full suite before a PR merges or when the owner asks.
- To add a rule, append a line to `tests/e2e/ui-check-map.txt`: a bash case-glob (`*` also matches `/`; use `*` for `[brackets]`), then the spec file names, or `ALL`. The first matching rule wins, so put specific ones first; `ALL` rules win over everything.
- Emergency bypass: `SKIP_UI_CHECK=1 git commit ...` prints a warning and skips the check. Note the reason in the pull-request description; CI still runs the browser tests. Agents follow the same rule and do not bypass it.
- `npm run test:hooks` runs `tests/hooks/ui-check.test.sh` (the hook and the script in a throwaway git repository with a stubbed `npm`) and `tests/hooks/test-db.test.sh` (`scripts/test-db.sh` with stubbed `psql`, `docker` and `npx`).
- CI: the `e2e` job in `.github/workflows/test.yml` starts a Postgres 15 service container whose database is `sorocart_test`, sets `E2E_DATABASE_URL` to it, syncs the schema with `prisma db push` (the service container is used directly, so `scripts/test-db.sh` is not needed there), installs Chromium and runs `npm run test:e2e` on a fresh build. `playwright-report/` and `test-results/` (traces, failure and review screenshots) are uploaded as the `playwright-artifacts` artifact on every run, pass or fail, and kept for 14 days.
