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

`npm run lint` runs `next lint --max-warnings 3` non-interactively (no prompt, because `.eslintrc.json` exists). The configuration extends `next/core-web-vitals` and `next/typescript` (which includes `@typescript-eslint/no-explicit-any` and `no-unused-vars`) from the exactly pinned `eslint@8.57.1` and `eslint-config-next@14.2.35`, matching the installed Next 14.2.35; ESLint 9 and Next 15 tooling are not used. Only `src/` is linted (Next's default directories). Baseline: 0 errors and three `@next/next/no-img-element` warnings (`ProductCard`, `ProductManager`, `StarterImagePicker`), which display owner-supplied image addresses that `next/image` could not optimize without configured hosts. The cap of 3 warnings makes any new warning fail the command; lower it when those are resolved. Do not add blanket `eslint-disable` comments. Run it on the host (`npm run lint`) or in Docker (`docker compose exec -T app npm run lint`).

CI (`.github/workflows/test.yml`) runs on pull requests to `develop` and `main`: the `test` job runs `npx tsc --noEmit`, `npm run lint`, `npm run test:ci` and `npm run test:hooks`; the `e2e` job runs the browser tests (see [UI check before every commit and in CI](#ui-check-before-every-commit-and-in-ci)).

### Running the app against an existing database
Use this when another checkout already runs Postgres on 5432. Copy the example, fill in the placeholders, then start only the app:
```bash
cp docker-compose.override.example.yml docker-compose.override.yml
docker compose up -d --no-deps app   # never plain `up`: it would start a second database and clash on 5432
```
`docker-compose.override.yml` is git-ignored and local only; Compose loads it automatically, so while it exists it silently changes every `docker compose up`. Delete it to return to the default setup.

---

## How to Run the Full Test Suite
```bash
npm test                # runs Jest (watch mode when attached to a terminal)
npm run test:ci         # runs once, in band (used in CI)
```
Both scripts are defined in `package.json`.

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
- Artifacts (traces, failure screenshots) and review screenshots are saved under `test-results/` (reports in `playwright-report/`). They are git-ignored and **never committed**; there are no baseline images or pixel comparisons. Tests assert layout, computed styles and behaviour instead.
- Accessibility scans use axe; known failures live in `KNOWN_EXCEPTIONS` in `tests/e2e/helpers/a11yExceptions.ts`. Add an entry only for a genuine app issue reported to the owner; never to make a scan pass. Details and the current list: [e2e coverage](testing/e2e-coverage.md#accessibility-contrast-and-review-screenshots).
- Shared fixtures (`owner`, `api`) and layout, block and builder helpers are described in [e2e coverage](testing/e2e-coverage.md#fixtures-and-helpers-testse2e).

## UI check before every commit and in CI
Rule: every feature branch that changes what a user sees adds or updates a browser test, and the UI check passes before each commit. Screenshots are never committed. In plans, a task's browser-check step is "the browser spec passes", not a manual look at the app.

- `npm run test:ui` is the UI check: `npx tsc --noEmit`, `npm run test:ci`, `scripts/test-db.sh` (Postgres must be reachable on `localhost:5432`; `docker compose up -d db` if you have none) and `npm run test:e2e`. Run it on the host.
- Enable the pre-commit hook once per clone with `npm run prepare` (sets `git config core.hooksPath .githooks`; `npm install` also runs it). The setting is shared by all worktrees of the clone. The hook (`.githooks/pre-commit`) runs `scripts/ui-check.sh` from the root of the current checkout, so it works in linked worktrees.
- `scripts/ui-check.sh` runs `npm run test:ui` only when the staged changes (including deletions and moves) touch `src/` outside `__tests__` folders, `tests/e2e/` or `playwright.config.ts`; any other commit (docs, unit tests only) passes immediately. A failure blocks the commit.
- Emergency bypass: `SKIP_UI_CHECK=1 git commit ...` prints a warning and skips the check. Note the reason in the pull-request description; CI still runs the browser tests. Agents follow the same rule and do not bypass it.
- `npm run test:hooks` runs `tests/hooks/ui-check.test.sh` (the hook and the script in a throwaway git repository with a stubbed `npm`) and `tests/hooks/test-db.test.sh` (`scripts/test-db.sh` with stubbed `psql`, `docker` and `npx`).
- CI: the `e2e` job in `.github/workflows/test.yml` starts a Postgres 15 service container whose database is `sorocart_test`, sets `E2E_DATABASE_URL` to it, syncs the schema with `prisma db push` (the service container is used directly, so `scripts/test-db.sh` is not needed there), installs Chromium and runs `npm run test:e2e` on a fresh build. `playwright-report/` and `test-results/` (traces, failure and review screenshots) are uploaded as the `playwright-artifacts` artifact on every run, pass or fail, and kept for 14 days.
