# Platform Admin Command Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Platform admins are existing Stellar wallets stored in a database table and granted or removed by a one-time command, replacing the `PLATFORM_ADMIN_WALLETS` setting after one transition release.

**Architecture:** A `PlatformAdmin` table holds admin wallets. `requirePlatformAdmin` admits a wallet found there, or (for one release) in the legacy env setting, with a deprecation warning. A plain Node ESM script (`scripts/platform-admin.mjs`) adds, removes and lists admins through Prisma and writes audit rows; it runs anywhere `DATABASE_URL` points at the target database (the app container, or an operator shell for Vercel deployments).

**Tech Stack:** Next.js 16, Prisma 5 (`db push`), PostgreSQL 15, `@stellar/stellar-sdk` `StrKey`, Jest, `node:test` for the script, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-platform-admin-command-design.md`

## Global Constraints

- An admin is an existing Stellar wallet: the command takes a public address (`StrKey.isValidEd25519PublicKey`), never creates keys and never accepts or prints a secret key.
- Admins sign in with their wallet as today; no username or password.
- No admin wallet appears in the repo, docs, commits, `.env.example` or `docker-compose.yml`.
- Table: `PlatformAdmin { wallet String @id, createdAt DateTime @default(now()), note String? }`.
- Commands: `npm run admin:add -- G… [--note "…"]`, `npm run admin:remove -- G…`, `npm run admin:list`. Add is idempotent; remove refuses to remove the last admin. Each add or remove writes a `PlatformAdminAudit` row with actor `cli`.
- Transition: for one release a wallet in `PLATFORM_ADMIN_WALLETS` is still admitted, and the server logs a deprecation warning; the next release removes it.
- Existing error copy stays: 401 'Verify your wallet to continue.', 403 'This wallet does not have platform admin access.'.
- Branch `feature/platform-admin-command` from `develop` after `feature/multi-store-handles` merges. The schema step needs a backup, a reviewed diff and owner approval.
- Run tools via `npm run …` or `node_modules/.bin/…` inside the Docker stack (`docs/testing.md`), never bare `npx`.

## Review Focus

1. A secret key (`S…`) pasted instead of the address: refused with "That is a secret key. Use the wallet's public address (G…)." and the value is never echoed or logged. Test in Task 2.
2. An address with surrounding spaces or in lowercase: trimmed and upper-cased before validation, so `admin:add` and the sign-in check agree. Test in Task 2.
3. Two operators removing the last two admins at once: the count check and the delete run in one serializable transaction, so at least one admin always remains. Test in Task 2 (the remove runs inside `$transaction` with `isolationLevel: 'Serializable'`).
4. `DATABASE_URL` missing or the database unreachable: the script exits non-zero with "Set DATABASE_URL to the target database." or the Prisma error message, never a stack trace with the URL. Test in Task 2.
5. A legacy env admin while the table is empty: still admitted for the transition release, and the warning is logged once per process, not on every request. Test in Task 1.

---

### Task 1: Admin table and access check

**Files:**
- Modify: `prisma/schema.prisma` (add `PlatformAdmin`)
- Modify: `src/lib/platformAdmin/access.ts`
- Test: `src/lib/platformAdmin/__tests__/access.test.ts`

**Interfaces:**
- Produces: `isPlatformAdmin(wallet: string): Promise<boolean>` in `access.ts`; `requirePlatformAdmin(request: Request): Promise<string>` keeps its signature.

- [ ] **Step 1: Write the failing tests** in `access.test.ts` (mock `@/lib/prisma` and `getSession` the way neighbouring tests do):
  - `admits a wallet in the PlatformAdmin table` → `requirePlatformAdmin` resolves to the wallet.
  - `admits a legacy PLATFORM_ADMIN_WALLETS wallet and warns once` → two calls; `console.warn` called once with a message containing `PLATFORM_ADMIN_WALLETS is deprecated` and `npm run admin:add`.
  - `refuses a wallet in neither` → `ApiError` 403 'This wallet does not have platform admin access.'.
  - `refuses without a session` → 401 'Verify your wallet to continue.'.
  - `ignores blank entries in the legacy setting` → `PLATFORM_ADMIN_WALLETS=' , '` with an unknown wallet → 403.
- [ ] **Step 2: Run** `node_modules/.bin/jest src/lib/platformAdmin/__tests__/access.test.ts` in the container. Expected: FAIL (`isPlatformAdmin` missing / table lookup not made).
- [ ] **Step 3: Add the model and implement `isPlatformAdmin`**: table lookup by `wallet` first; then the legacy env list (trimmed, blanks dropped), logging the deprecation warning once per process. `requirePlatformAdmin` calls it.
- [ ] **Step 4: Run** the test and `node_modules/.bin/prisma generate && node_modules/.bin/tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Push the schema to `sorocart_test` only** via `bash scripts/test-db.sh` (new table, no warning expected).

### Task 2: The admin command

**Files:**
- Create: `scripts/platform-admin.mjs`
- Modify: `package.json` (scripts `admin:add`, `admin:remove`, `admin:list`, `test:admin-cli`)
- Test: `tests/scripts/platform-admin.test.mjs` (`node:test`, like `tests/scripts/gaian-qr-pilot.test.mjs`)

**Interfaces:**
- Consumes: the `PlatformAdmin` model (Task 1), `PlatformAdminAudit` (existing: `actor, action, targetId, reason, details`).
- Produces: `export async function runAdminCommand(argv: string[], deps: { prisma, out: (line: string) => void }): Promise<number>` (exit code); the file's main block builds a real `PrismaClient`, calls it and sets `process.exitCode`.
- Scripts: `"admin:add": "node scripts/platform-admin.mjs add"`, `"admin:remove": "node scripts/platform-admin.mjs remove"`, `"admin:list": "node scripts/platform-admin.mjs list"`, `"test:admin-cli": "node --test tests/scripts/platform-admin.test.mjs"`.

- [ ] **Step 1: Write the failing tests** with a fake `prisma` (in-memory rows; `$transaction(fn, opts)` records `opts`):
  - `add stores a valid address and writes an audit row` → row with `note`; audit `{ actor: 'cli', action: 'platformAdmin.add', targetId: wallet }`; output `Added platform admin G….`; exit 0.
  - `add trims and upper-cases the address` → `'  gabc… '` stored as `GABC…`.
  - `add twice changes nothing` → second run prints `G… is already a platform admin.`; one row, one audit row; exit 0.
  - `add refuses an invalid address` → `That is not a Stellar public address (G…).`; exit 1; nothing written.
  - `add refuses a secret key without echoing it` → `That is a secret key. Use the wallet's public address (G…).`; exit 1; the secret appears in no output line.
  - `remove deletes and audits` → `Removed platform admin G….`; audit action `platformAdmin.remove`.
  - `remove refuses the last admin` → `Refusing to remove the last platform admin.`; exit 1; row kept.
  - `remove runs in a serializable transaction` → recorded `opts.isolationLevel === 'Serializable'`.
  - `remove of an unknown wallet` → `G… is not a platform admin.`; exit 1.
  - `list prints wallet, added date and note` → one line per admin, oldest first; `No platform admins yet.` when empty.
  - `usage` → no or unknown subcommand prints `Usage: npm run admin:add -- G… [--note "…"] | admin:remove -- G… | admin:list`; exit 2.
  - `missing DATABASE_URL` → main block prints `Set DATABASE_URL to the target database.` and exits 1 (test the exported `checkEnv(env)` helper).
- [ ] **Step 2: Run** `npm run test:admin-cli` in the container. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `scripts/platform-admin.mjs`: validate with `StrKey.isValidEd25519PublicKey` (secret detection: `StrKey.isValidEd25519SecretSeed`); `--note` capped at 200 characters; Prisma errors print `error.message` only. Notes go in the audit `reason`.
- [ ] **Step 4: Run** `npm run test:admin-cli`. Expected: PASS. Also run it once for real against `sorocart_test`: `DATABASE_URL=$E2E_DATABASE_URL npm run admin:add -- <a Keypair.random() public key>`, then `admin:list`, then `admin:remove` (expect the last-admin refusal), then clean the row up with a direct `prisma.platformAdmin.deleteMany()` in a one-off node call.

### Task 3: Browser tests, config and docs

**Files:**
- Create: `tests/e2e/global-setup.ts`
- Modify: `playwright.config.ts` (`globalSetup`; drop `PLATFORM_ADMIN_WALLETS` from the app env)
- Modify: `.env.example`, `docker-compose.yml` (remove `PLATFORM_ADMIN_WALLETS`)
- Modify: `docs/platform-admin.md`, `docs/deployment.md`, `docs/testing/e2e-coverage.md`

**Interfaces:**
- Consumes: the `PlatformAdmin` model; `E2E_PLATFORM_ADMIN_KEY` (already set in `playwright.config.ts`).

- [ ] **Step 1: Global setup** upserts `PlatformAdmin { wallet: Keypair.fromSecret(process.env.E2E_PLATFORM_ADMIN_KEY).publicKey() }` in the test database (`TEST_DATABASE_URL`, as `playwright.config.ts` defines it) and removes it in the returned teardown.
- [ ] **Step 2: Run** `npm run test:e2e -- tests/e2e/platform-admin.spec.ts tests/e2e/commission-statements.spec.ts` (desktop and mobile). Expected: PASS with the env setting gone from the app.
- [ ] **Step 3: Docs.**
  - `platform-admin.md`: admins are granted with `npm run admin:add -- G…`, run where `DATABASE_URL` points at the target database (the app container, or an operator shell holding the production URL for Vercel); `admin:list` and `admin:remove`; the setting is deprecated for one release.
  - `deployment.md`: the schema step (new table; backup, reviewed diff, approval); after deploy run `admin:add` for each admin, check `admin:list`, then delete `PLATFORM_ADMIN_WALLETS` from the environment.
  - `e2e-coverage.md`: the admin is seeded through the table.
- [ ] **Step 4: Commit** the branch's work as `feat: grant platform admins with a one-time command` (the pre-commit UI check runs).
