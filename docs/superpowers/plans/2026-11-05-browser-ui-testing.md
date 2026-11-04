# Browser UI Testing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add tests that run the real app in a real browser and check the rendered output (what is on screen, where it is, how it behaves under real pointer and keyboard input), not only the component code under jsdom.

**Architecture:** Playwright Test drives Chromium against a production build of the app talking to an isolated Postgres database (`sorocart_test`, same container as development, never the development data). A small fixtures layer seeds a wallet session, creates stores through the existing API, and cleans up what it created. Assertions come in two kinds: layout and behaviour checks (bounding boxes, computed styles, focus, real drags) and accessibility scans. Screenshots are captured for people to look at but are never committed and never compared against baselines. Jest stays for unit and component tests.

**Tech Stack:** `@playwright/test`, `@axe-core/playwright`, Chromium, Postgres 15 (existing), Prisma `db push`, GitHub Actions.

**Spec:** This document, `docs/testing.md` (the testing requirement this extends) and `AGENTS.md`.

## Why jsdom is not enough

jsdom has no layout, no CSS cascade, no real pointer capture and no scrolling. The recent phases were caught by manual browser checks, not by the unit tests: a drag that works with synthetic events but fails in Chrome, a keyboard sensor that lost moves only when the page scrolled, a grid that looked wrong only with real widths, and a font that never loaded. This plan turns those manual checks into repeatable tests.

## Global Constraints

- Tests never touch the development database or the sample store. They use `sorocart_test` and public keys that start with `GTEST`, and clean up every row they create.
- Strict TypeScript in test code, no `any`. Tailwind and app code are not changed by this plan except where a task says so.
- Tests are deterministic: no fixed sleeps (use web-first assertions that wait), no real network beyond the local app, no dependence on the current date, and animations disabled in screenshot runs.
- **Screenshots are never committed.** There are no baseline images and no pixel-comparison assertions. Tests save screenshots to `test-results/` (git-ignored) for review, and CI uploads them as build artifacts. The checks that decide pass or fail are layout assertions, computed styles, behaviour and accessibility scans.
- **UI checking runs before every commit** (see Task 5): `npm run test:ui` runs `tsc`, Jest and the browser tests, and a git pre-commit hook enforces it on commits that change UI code.
- Never run `docker compose down -v`.
- Don't name reference sites in code, docs or commit messages.
- Browser tests do not replace Jest tests; every feature branch keeps both (see `docs/testing.md`).

## Review Focus

- A broken layout that unit tests cannot see fails a browser test: two half-width blocks must share one row at 1280 px and stack at 375 px with no horizontal scroll.
- A drag or resize that only works with synthetic events fails: tests use real mouse and touch input.
- Keyboard-only flows (reorder, dialogs, the Add buttons) work with the real page scrolled.
- Unpublished changes never appear on the public page; published ones do (the draft/publish split, end to end).
- Tests leave no rows behind, even when they fail, and two runs in parallel do not collide.

---

## File Structure

- Create `playwright.config.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/helpers/` (`db.ts`, `store.ts`, `layout.ts`), `tests/e2e/*.spec.ts`, `scripts/test-db.sh`.
- Modify `package.json` (scripts, devDependencies), `.gitignore`, `.github/workflows/test.yml`, `docs/testing.md`, `docs/git-strategy.md`.

---

## Task 1: Foundation and isolated test database

**Files:**
- Create: `playwright.config.ts`, `scripts/test-db.sh`, `tests/e2e/smoke.spec.ts`
- Modify: `package.json`, `.gitignore`, `docs/testing.md`

**Interfaces:**
- Produces: `npm run test:e2e` (headless, desktop and mobile projects), `npm run test:e2e:ui` (Playwright UI mode), `npm run test:e2e:update` (update screenshot baselines), and `scripts/test-db.sh` which creates `sorocart_test` in the running Postgres container if missing and runs `prisma db push` against it.
- Config: two projects, `desktop` (1280×800) and `mobile` (375×667 touch); `webServer` starts `next build && next start` on port 3100 with `DATABASE_URL` pointing at `sorocart_test`; traces and screenshots kept on failure; `reducedMotion: 'reduce'`; one retry in CI only.

- [ ] **Step 1: Write the failing smoke test** (`smoke.spec.ts`): the home page loads, shows the heading `SoroCart`, has no console errors, and `/store/GTESTNOSUCHSTORE…` shows the "hasn't been set up yet" message.
- [ ] **Step 2: Run it and confirm it fails** (`npm run test:e2e` is not defined yet).
- [ ] **Step 3: Add the dependencies and config.** Install `@playwright/test`; pin the exact version; `npx playwright install chromium`. Implement `scripts/test-db.sh` (idempotent; refuses to run if `DATABASE_URL` does not end in `/sorocart_test`).
- [ ] **Step 4: Run the smoke test and confirm it passes** on both projects.
- [ ] **Step 5: Document.** Add a "Browser tests" section to `docs/testing.md`: how to run locally (host and container), where artifacts go, how to update baselines. Ignore `test-results/`, `playwright-report/`, `playwright/.cache/` in `.gitignore`.
- [ ] **Step 6: Commit** `test: add Playwright foundation and isolated test database`

## Task 2: Fixtures and helpers

**Files:**
- Create: `tests/e2e/fixtures.ts`, `tests/e2e/helpers/db.ts`, `tests/e2e/helpers/store.ts`, `tests/e2e/helpers/layout.ts`
- Test: `tests/e2e/fixtures.spec.ts`

**Interfaces:**
- Produces in `fixtures.ts`: `test` extended with `owner: { publicKey: string; page: Page; api: StoreApi }` where `publicKey` is unique per test (`GTEST` plus 51 random characters from the Stellar key alphabet), the page already has the wallet session seeded (the persisted `sorocart-auth-storage` entry with `isConnected: true`) and the fixture deletes that owner's rows afterwards, pass or fail.
- Produces in `helpers/store.ts`: `StoreApi` with `saveDraft(draft)`, `publish()`, `addProduct(partial)`, `readPublic(slug?)`; built on the existing `/api/store/*` routes.
- Produces in `helpers/db.ts`: `deleteOwner(publicKey)` using Prisma against the test database.
- Produces in `helpers/layout.ts`: `rectOf(locator)`, `sameRow(a, b)`, `noHorizontalOverflow(page)`, `computedStyle(locator, prop)`, `dragWithMouse(page, from, to, opts)`.

- [ ] **Step 1: Write failing tests** (`fixtures.spec.ts`): an owner fixture opens `/` already connected (the connected public key is shown truncated); creating a draft with `saveDraft` then reloading shows it in the builder; two owners in parallel do not see each other's blocks; after the test the owner's rows are gone (checked in an `afterAll` against the database).
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement the fixtures and helpers** with the signatures above. `dragWithMouse` moves in small steps so dnd-kit's activation distance is met.
- [ ] **Step 4: Run and confirm they pass.** Also run twice in a row to prove cleanup.
- [ ] **Step 5: Commit** `test: add browser test fixtures and layout helpers`

## Task 3: Behaviour and layout specs for the existing builder and storefront

**Files:**
- Create: `tests/e2e/builder-blocks.spec.ts`, `tests/e2e/layout-grid.spec.ts`, `tests/e2e/dragging.spec.ts`, `tests/e2e/pages-and-nav.spec.ts`, `tests/e2e/publish.spec.ts`, `tests/e2e/templates.spec.ts`

**Interfaces:**
- Consumes: Task 2 fixtures and helpers.

Each spec asserts on the rendered page, never on component internals.

- [ ] **Step 1: Write the failing specs.**
  - `layout-grid`: two blocks with `span: 6` have the same top and sit side by side at 1280 px (rect check) and stack (same left edge, second below first) at 375 px; `noHorizontalOverflow` holds at 375 px; a `span: 4` + `span: 8` pair fills one row; a block with `minHeight: 'lg'` is at least the expected height.
  - `builder-blocks`: editing the hero title updates the canvas text immediately and survives a reload; Layout tab Width Half changes the block's measured width to about half the grid; background colour shows as the computed `background-color` with readable text colour (contrast at least 4.5:1 computed in the test).
  - `dragging`: a real mouse drag of the grip moves a block into a new row position; dragging the resize handle changes the measured width and the badge shows the span; the keyboard reorder (Space, ArrowDown, Space) moves a block on a page tall enough to scroll; a palette drag inserts a block at the dropped position; resize handle is hidden at 375 px.
  - `pages-and-nav`: adding a page and a nav link, then reordering nav links and pages by dragging, changes the order shown in the builder and on the published page; deleting a page asks first (Cancel keeps it, Escape cancels, Confirm removes it and its nav links) and focus returns to the trigger on cancel.
  - `publish`: a draft change is visible at `/store/{key}/preview` but not at `/store/{key}`; after Publish it is visible on both; a later unpublished edit does not change the public page; an unknown slug shows the "couldn't find that page" message with a link home.
  - `templates`: an empty store offers "Choose a starting point" with Marketplace preselected; applying fills Home, Deals and Contact, shows the navbar, moves focus to the editing heading and shows the toast; a store with content shows "Start from template" and asks before replacing.
- [ ] **Step 2: Run them and confirm the intended failures** (they should pass against the current app except where a bug is found; any real failure found here is fixed or recorded, not skipped).
- [ ] **Step 3: Stabilise.** Replace any fixed wait with a web-first assertion; run each spec 10 times (`--repeat-each=10`) to prove no flake.
- [ ] **Step 4: Commit** `test: add browser tests for layout, dragging, pages, publish and templates`

## Task 4: Accessibility scans, contrast and review screenshots

**Files:**
- Create: `tests/e2e/a11y.spec.ts`, `tests/e2e/helpers/review-shots.ts`
- Modify: `package.json` (`@axe-core/playwright`), `.gitignore`

- [ ] **Step 1: Write the failing specs.**
  - `a11y`: an axe scan (WCAG 2.1 A and AA rules) of the builder (empty, with blocks, with a block's settings open, a dialog open), the public storefront (each theme preset) and the preview has no violations. Known, ticketed exceptions are listed by rule id with a reason in the spec; the list starts empty.
  - `contrast`: for each theme preset, the rendered hero text colour against its rendered background colour (read from computed styles) is at least 4.5:1, and the same for a block with a custom background.
  - Review screenshots: `reviewShot(page, name)` saves a full-page PNG under `test-results/review/` at the end of key flows (Marketplace storefront at 1280 and 375 px, each theme preset's hero, a mixed-layout builder canvas). These are for a human or agent to look at; they assert nothing and are never committed.
- [ ] **Step 2: Run them and review every finding and every review screenshot by eye.** Fix real accessibility violations found (or list them as exceptions with a follow-up).
- [ ] **Step 3: Confirm nothing image-like is tracked.** `git ls-files | grep -Ei '\\.(png|jpg|jpeg|webp)$'` must list only pre-existing app assets; `.gitignore` covers `test-results/` and `playwright-report/`.
- [ ] **Step 4: Commit** `test: add accessibility and contrast browser tests`

---

## Task 5: Pre-commit UI checking, CI and workflow rules

**Files:**
- Create: `.githooks/pre-commit`, `scripts/ui-check.sh`
- Modify: `package.json` (`test:ui`, `prepare`), `.github/workflows/test.yml`, `docs/testing.md`, `docs/git-strategy.md`, `AGENTS.md`

**Interfaces:**
- Produces: `npm run test:ui` = `npx tsc --noEmit && npm run test:ci && npm run test:e2e` (starting the test database if needed through `scripts/test-db.sh`); `.githooks/pre-commit`, enabled by `npm run prepare` (`git config core.hooksPath .githooks`), which runs `scripts/ui-check.sh`.
- `scripts/ui-check.sh`: if the staged files include anything under `src/` (excluding `__tests__`), `tests/e2e/` or `playwright.config.ts`, run `npm run test:ui` and block the commit on failure; for commits that only touch docs or non-UI files it exits 0 immediately. `SKIP_UI_CHECK=1` bypasses it for an emergency and prints a warning; the pull-request template asks for the reason.

- [ ] **Step 1: Write the failing check.** A shell-level test (`tests/hooks/ui-check.test.sh`, run in CI) that creates a temporary git repository, stages a file under `src/`, stubs `npm` to fail, runs `scripts/ui-check.sh` and expects a non-zero exit; stages only a doc and expects zero; with `SKIP_UI_CHECK=1` expects zero and a warning line.
- [ ] **Step 2: Run it and confirm it fails.**
- [ ] **Step 3: Implement** the scripts, the hook and the `prepare` script. The hook must work inside a git worktree (resolve the repository root with `git rev-parse --show-toplevel`).
- [ ] **Step 4: CI job.** Add `e2e` alongside `test`: Postgres service container, `npm ci --legacy-peer-deps`, `npx prisma generate`, `npx playwright install --with-deps chromium`, `scripts/test-db.sh`, `npm run test:e2e`; upload `playwright-report/` and `test-results/` (traces and review screenshots) as artifacts always, not just on failure. Verify on a pull request that a failing assertion fails the job.
- [ ] **Step 5: Update the rules.** `docs/testing.md` and the testing requirement at the top of `docs/git-strategy.md`: every feature branch that changes what a user sees adds or updates a browser test, and the UI check passes before each commit; screenshots are never committed. `AGENTS.md` gets one line to the same effect, and the subagent-driven workflow's manual browser-check step becomes "the browser spec passes".
- [ ] **Step 6: Commit** `ci: run UI checks before commits and in CI`

---

## Self-Review

- **Coverage:** layout geometry (Task 3), real pointer and keyboard (3), draft/publish isolation (3), accessibility and contrast (4), isolation and cleanup (1, 2), pre-commit enforcement, CI and rules (5).
- **Interfaces:** `owner`, `StoreApi`, `rectOf`, `sameRow`, `noHorizontalOverflow`, `dragWithMouse` are defined in Task 2 and used by name in Tasks 3 and 4.
- **Proportion:** five tasks, one branch; the specs encode checks already performed by hand in Phases 10–11.

## Decisions (settled by the owner)

1. **Runner:** Playwright.
2. **Screenshots:** never committed; no baseline comparison. Layout assertions and accessibility scans decide pass or fail; screenshots are review artifacts only.
3. **When it runs:** UI checking runs before every commit (pre-commit hook plus the same rule for agents), and in CI on every pull request.
