# Required Subscriptions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A platform-admin "Subscriptions required" billing mode in which a store publishes only while free, in trial, paid or in grace; owners pay invoices in USDC from their Stellar wallet; lapsed stores become unavailable automatically; a daily job issues renewal invoices and records status history.

**Architecture:** One pure function, `storeBillingStatus`, computes a store's status from stored dates, derived `paidThrough` (latest paid invoice period end) and admin settings at a given `now`; every enforcement point calls it through a loader. Wallet payments reuse the checkout Horizon helpers and payment-hash lock. A cron route runs an idempotent daily pass for renewal invoices and `StoreBillingEvent` history.

**Tech Stack:** Next.js 16, Prisma 5 (`db push`), PostgreSQL 15, `@stellar/stellar-sdk` (Testnet), Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-required-subscriptions-design.md`

## Global Constraints

- Stellar **Testnet** by default. USDC only (configured issuer from `src/lib/stellar/paymentConfig.ts` `usdcIssuer()`); no XLM.
- Statuses exactly: `NOT_REQUIRED`, `FREE`, `TRIAL`, `ACTIVE`, `GRACE`, `UNAVAILABLE`. Publishing and the live storefront are allowed for every status except `UNAVAILABLE`.
- Defaults: grace period 7 days; renewal invoices issued 7 days ahead; trial-ending banner 7 days ahead. Store limit seeded from `MAX_STORES_PER_OWNER` (or 1) on first read, then admin-owned.
- `paidThrough` = latest `periodEnd` of the store's invoices that are paid and not voided; never stored.
- Free start: stores with `firstPublishedAt < REQUIRED.effectiveAt` and no paid period: the owner's first store gets FREE or a trial counted from `effectiveAt`; others are `GRACE` until `effectiveAt + graceDays`. One grace period only.
- Trial starts at a first store's first publish under `REQUIRED` (or at the switch for a first store live then); `trialEndsAt` is stored and never recomputed.
- A first store with `freeFirstStoreSince` set stays `FREE` whatever the first-store setting is later; the free→trial settings change writes `freeFirstStoreSince` on all first stores `FREE` at that time, in the same transaction.
- Paying during `GRACE` continues from the old period end; paying while `UNAVAILABLE` starts the period at the payment time.
- A wallet transaction hash pays at most one invoice, and never one that also paid an order (unique `MerchantInvoicePayment.txHash`, plus `incomingHashUsed` and refund-hash checks under `lockPaymentHash`).
- Unavailable storefront copy exactly: "This store is temporarily unavailable." No billing words; `noindex`; `Cache-Control: private, no-store`.
- Billing address is an admin setting (Stellar public key), never an env var. `CRON_SECRET` is env only. No secrets or wallet addresses in the repo.
- Strict TypeScript; Shadcn/Tailwind; responsive; every user-visible change has a browser test; run tools in the Docker stack via `npm run …`/`node_modules/.bin/…`, never bare `npx`.
- Commit groups (each runs the UI check): Tasks 1–2, Task 3, Task 4, Tasks 5–6, Task 7.

## Review Focus

1. **Two tabs press "Pay now" at once:** one store must never get two open invoices for the same period. `ensurePayableInvoice` runs under the store's advisory lock; Task 4 test calls it concurrently and expects one invoice.
2. **One transaction hash submitted for two invoices, or for an order and an invoice:** the second claim is refused with 409 'This payment was already used.' Task 4 tests both.
3. **Exactly at a boundary** (`now` equal to `paidThrough`, trial end, grace end): `paidThrough ≤ now` is grace, `graceEnd ≤ now` is unavailable. Task 2 table tests pin each edge.
4. **An unavailable store still has open carts and an installed PWA:** add-to-cart and checkout return 403 'This store is temporarily unavailable.'; the service worker does not serve the offline copy when online. Task 3 tests.
5. **Admin schedules REQUIRED and free→trial for the same date:** grandfathering uses the change's effective time, and no live first store loses its free status. Task 5 test.

---

### Task 1: Schema and billing settings

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `src/lib/billing/settings.ts`; Test: `src/lib/billing/__tests__/settings.test.ts`
- Modify: `src/lib/stores/queries.ts` (`maxStoresPerOwner` → async from settings), `src/lib/stores/create.ts`, `src/app/api/stores/route.ts`
- Modify: `src/lib/stores/backfill.ts` (backfill `firstPublishedAt` from `publishedAt`)

**Interfaces:**
- Produces: `type BillingSettings = { storeLimit: number; firstStore: 'FREE' | 'TRIAL'; trialDays: number; graceDays: number; billingAddress: string | null }`; `readBillingSettings(tx?): Promise<BillingSettings>` (creates the single row with defaults on first read); `maxStoresPerOwner(tx?): Promise<number>`.
- Schema: `PlatformBillingMode` + `REQUIRED`; enum `FirstStoreMode { FREE TRIAL }`; model `PlatformBillingSettings { id String @id @default("default"), storeLimit Int, firstStore FirstStoreMode @default(FREE), trialDays Int @default(14), graceDays Int @default(7), billingAddress String?, updatedAt DateTime @updatedAt }`; `Store` + `firstPublishedAt DateTime?`, `freeFirstStoreSince DateTime?`, `trialEndsAt DateTime?`, `lastBillingStatus String?`; `MerchantInvoice` + `memo String? @unique`; `MerchantInvoicePayment` + `txHash String? @unique`; model `StoreBillingEvent { id String @id @default(cuid()), storeId String, store Store @relation(...), from String?, to String, at DateTime @default(now()), @@index([storeId, at]) }`.

- [ ] **Step 1: Failing tests:** `readBillingSettings` seeds `storeLimit` from `MAX_STORES_PER_OWNER=3` → 3, unset → 1, then returns the stored row even if the env changes; defaults `FREE`, 14, 7, `null`; `maxStoresPerOwner` returns `storeLimit`; existing create-store cap tests pass with the async limit.
- [ ] **Step 2: Run** the tests in the container (FAIL), then implement; `prisma generate`, `tsc --noEmit`, Jest for `src/lib/billing` and `src/lib/stores` (PASS).
- [ ] **Step 3:** `bash scripts/test-db.sh` pushes to `sorocart_test`. The unique index on the new nullable `MerchantInvoice.memo`/`txHash` may trigger Prisma's data-loss prompt; if so, report it (the controller applies it to the test database only).

### Task 2: Billing status

**Files:**
- Create: `src/lib/billing/status.ts`; Test: `src/lib/billing/__tests__/status.test.ts`

**Interfaces:**
- Consumes: `BillingSettings`, current policy (existing `PlatformBillingPolicy` reader in `src/lib/platformAdmin/*`).
- Produces:
  - `type BillingStatus = 'NOT_REQUIRED' | 'FREE' | 'TRIAL' | 'ACTIVE' | 'GRACE' | 'UNAVAILABLE'`
  - `type StoreBillingFacts = { isFirstStore: boolean; firstPublishedAt: Date | null; freeFirstStoreSince: Date | null; trialEndsAt: Date | null; paidThrough: Date | null }`
  - `storeBillingStatus(facts: StoreBillingFacts, ctx: { mode: PlatformBillingMode; requiredSince: Date | null; settings: BillingSettings }, now: Date): { status: BillingStatus; until: Date | null }` (pure; `until` = when the current status ends, or null)
  - `canPublish(status: BillingStatus): boolean`
  - `loadStoreBilling(storeId: string, now?: Date): Promise<{ status: BillingStatus; until: Date | null; facts: StoreBillingFacts }>` (derives `paidThrough` and `isFirstStore` via `firstStoreOrder`; `requiredSince` = effective time of the active REQUIRED policy)
  - `nowForRequest(request?: Request): Date` (returns `new Date()`; honours header `x-sorocart-test-now` only when `process.env.E2E_CLOCK === '1'`)

- [ ] **Step 1: Failing table tests,** one row per case: mode not REQUIRED → NOT_REQUIRED; first store + FREE → FREE; `freeFirstStoreSince` set + setting TRIAL → FREE; first store, TRIAL, `now < trialEndsAt` → TRIAL; trial ended, within grace → GRACE; after grace → UNAVAILABLE; `now < paidThrough` → ACTIVE (beats trial); paid period ended → GRACE then UNAVAILABLE; non-first store live before `requiredSince` → GRACE until `requiredSince + graceDays` → UNAVAILABLE; non-first store first published after `requiredSince`, unpaid → UNAVAILABLE; never published, unpaid, non-first → UNAVAILABLE (so publish is blocked); first store live before switch with TRIAL setting and no `trialEndsAt` → TRIAL until `requiredSince + trialDays`; boundary rows for `now` equal to each end date (Review Focus 3).
- [ ] **Step 2:** FAIL → implement → PASS; `loadStoreBilling` tested with mocked Prisma (paid vs voided vs reversed-to-unpaid invoices).
- [ ] **Step 3: Commit** Tasks 1–2: `feat: billing settings and store billing status`.

### Task 3: Enforcement

**Files:**
- Modify: `src/app/api/store/published/route.ts` (POST publish), `src/lib/shopper/store.ts` (`publishedStoreRef`), cart/checkout/order-create routes under `src/app/api/shopper/`, `src/lib/stores/storefrontPage.ts`, `src/app/s/[handle]/**` layout, `src/pwa/sw.ts` / `src/pwa/storefront.ts`
- Create: `src/components/storefront/StoreUnavailable.tsx`
- Tests: Jest beside each changed lib/route; `tests/e2e/store-availability.spec.ts`

**Interfaces:**
- Consumes: `loadStoreBilling`, `canPublish`, `nowForRequest`.
- Produces: publish sets `firstPublishedAt` once and, for a first store under REQUIRED with setting TRIAL and no `trialEndsAt`/`freeFirstStoreSince`, sets `trialEndsAt = now + trialDays`, in the publish transaction.

- [ ] **Step 1: Failing tests:** publish of an UNAVAILABLE store → 402 'Pay for this store to publish it.' with `{ billing: { status } }`; first publish writes `firstPublishedAt` and starts the trial; republish changes neither; `/s/{handle}` of an UNAVAILABLE store renders "This store is temporarily unavailable." with `noindex` and no-store (Global Constraints copy); add-to-cart and order create → 403 'This store is temporarily unavailable.'; existing order page, order lookup, refunds and issue messages still work; service worker skips the offline copy for a store marked unavailable (the storefront data response carries `available: false`); NOT_REQUIRED stores behave exactly as today.
- [ ] **Step 2:** FAIL → implement → PASS. Browser test uses `E2E_CLOCK=1` in the Playwright app env and the `x-sorocart-test-now` header to cross the grace end.
- [ ] **Step 3: Commit** `feat: enforce store availability under required subscriptions`.

### Task 4: Paying from the wallet

**Files:**
- Create: `src/lib/billing/invoices.ts`, `src/lib/billing/walletPayment.ts`; Tests in `src/lib/billing/__tests__/`
- Create: `src/app/api/store/billing/pay/route.ts` (POST prepare), `src/app/api/store/billing/pay/confirm/route.ts` (POST confirm)
- Modify: `src/components/builder/MerchantBilling.tsx` (Subscription panel), `src/lib/stellar/freighterPay.ts` (accept a generic payment view), store switcher badge, builder banner
- Test: `tests/e2e/subscription-payment.spec.ts` (fake Horizon, as the checkout specs do)

**Interfaces:**
- Consumes: `loadStoreBilling`, `readBillingSettings`, `lockPaymentHash`, `incomingHashUsed`, `fetchTransactionPayments`, `usdcIssuer`, owner session helpers (`requireOwnerSession`, `resolveOwnedStore`, `bodyStoreId`).
- Produces:
  - `ensurePayableInvoice(storeId: string, now: Date): Promise<{ invoiceId: string; memo: string; amount: string; destination: string; periodStart: Date; periodEnd: Date }>`: under `pg_advisory_xact_lock` on the store, reuses the open unpaid invoice or creates one for the store's active subscription (period rule from Global Constraints; memo `SCB-` + 8 base32 chars, ≤ 28 bytes); 409 'Choose a plan first.' without a subscription; 409 'Billing is not set up yet.' without a billing address.
  - `confirmWalletPayment(storeId: string, invoiceId: string, txHash: string): Promise<'paid' | 'pending'>`: verifies on Horizon (success, destination, USDC + issuer, amount ≥ outstanding, memo), then in one transaction under `lockPaymentHash` checks hash unused (invoice payments, orders, refunds) and records `MerchantInvoicePayment { amountCents, reference: txHash, txHash, receivedOn }`; 409 'This payment was already used.'; `pending` when Horizon has no record yet.
- Owner routes return `{ billing: { status, until }, invoice }`; storeId from the body (`bodyStoreId`).

- [ ] **Step 1: Failing tests:** period rule (grace → continues; unavailable → starts at payment); concurrent `ensurePayableInvoice` → one invoice (Review Focus 1); wrong destination / asset / issuer / memo / short amount each refused; hash reused for another invoice or an order → 409 (Review Focus 2); success moves status to ACTIVE via derived `paidThrough`; reversal by admin drops it back.
- [ ] **Step 2:** FAIL → implement → PASS. Panel: plan, status, paid-through or trial end, "Pay now" (hidden without a billing address, with the admin-facing reason shown to owners as "Payments open soon."), banners (a scheduled REQUIRED switch with its date and what it means for each of the owner's stores; trial ends in ≤ 7 days; due; grace; unavailable), switcher badges for TRIAL/GRACE/UNAVAILABLE. Browser test: pay → ACTIVE; badge and banner states.
- [ ] **Step 3: Commit** `feat: owners pay store subscriptions from their wallet`.

### Task 5: Platform admin settings and status

**Files:**
- Modify: `src/lib/platformAdmin/billing.ts` (new actions `saveBillingSettings`; `savePolicy` accepts `REQUIRED`), `src/lib/platformAdmin/dashboard.ts` (status + paid-through per store row, events), `src/components/admin/BillingForms.tsx`, `src/components/admin/PlatformAdminDashboard.tsx`
- Tests: `src/lib/platformAdmin/__tests__/requiredMode.test.ts`; extend `tests/e2e/platform-admin.spec.ts`

**Interfaces:**
- Consumes: `readBillingSettings`, `loadStoreBilling`.
- Produces: `saveBillingSettings` input `{ storeLimit (1–100), firstStore, trialDays (1–90), graceDays (0–60), billingAddress (StrKey public or empty), reason }`, audited; switching `firstStore` FREE→TRIAL (immediately, or with a scheduled REQUIRED policy, at its effective time) writes `freeFirstStoreSince` on every first store computed FREE at that time, same transaction.

- [ ] **Step 1: Failing tests:** validation errors per field; audit row; REQUIRED policy save/schedule/cancel like other modes; enrollment and activation allowed in REQUIRED; switching to COMMISSION still refused with open subscriptions; grandfathering (Review Focus 5); store rows show status and paid-through.
- [ ] **Step 2:** FAIL → implement → PASS (Jest + platform-admin spec, desktop and mobile).

### Task 6: Daily job

**Files:**
- Create: `src/lib/billing/daily.ts`, `src/app/api/cron/billing/route.ts`, `scripts/billing-daily.mjs`
- Modify: `vercel.json` (`"crons": [{ "path": "/api/cron/billing", "schedule": "0 1 * * *" }]`), `package.json` (`"billing:daily": "node scripts/billing-daily.mjs"` calling the route's logic through a tsx-free entry: the script POSTs to the running app's cron route with `CRON_SECRET`), `next.config.mjs` (no-store for `/api/cron/:path*`)
- Test: `src/lib/billing/__tests__/daily.test.ts`, route test

**Interfaces:**
- Produces: `runDailyBilling(now: Date): Promise<{ invoices: number; events: number }>`: in REQUIRED mode, issues the renewal invoice (via the Task 4 period rule) for ACTIVE stores due within 7 days with no open invoice; for every store whose computed status differs from `lastBillingStatus`, writes a `StoreBillingEvent` and updates `lastBillingStatus`. Idempotent.
- Route: 401 unless `Authorization: Bearer ${CRON_SECRET}` (and 503 'Billing job is not configured.' when `CRON_SECRET` is unset).

- [ ] **Step 1: Failing tests:** run twice → second run writes nothing; renewal invoice only within 7 days and only once; events recorded for each transition; auth cases.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3: Commit** Tasks 5–6: `feat: admin billing settings, required mode and the daily billing job`.

### Task 7: Docs and rollout

**Files:** `docs/platform-admin.md`, `docs/deployment.md`, `docs/roadmap.md` (Phase 17 progress), `docs/git-strategy.md`, `docs/testing/e2e-coverage.md`, `.env.example` (`CRON_SECRET=`)

- [ ] **Step 1:** Document: the REQUIRED mode and settings; owner payment flow (Testnet USDC, trustline needed); the unavailable page; rollout (schema step with backup and reviewed diff; set the billing address before scheduling REQUIRED; give owners notice by scheduling ahead; `CRON_SECRET` and the Vercel cron, or `npm run billing:daily` from the host scheduler for Docker); `MAX_STORES_PER_OWNER` is read once to seed the limit and can then be removed.
- [ ] **Step 2: Commit** `docs: required subscriptions rollout`.
