# Several Stores per Owner, with Store Handles — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let one wallet own several stores, each with a unique handle served at `/s/{handle}`, with every owner action scoped to an explicit, ownership-checked store.

**Architecture:** A `src/lib/stores/` module owns handle rules, store lookup and creation (cap and first-store race guarded by a per-user advisory lock). Owner APIs take `storeId` and go through `requireOwnedStore`. Public pages move to `src/app/s/[handle]/`; `/store/{wallet}` and renamed handles redirect. Release A ships the code with `handle` nullable and `userId` no longer unique; Release B makes `handle` required after every store has one.

**Tech Stack:** Next.js 16 (App Router, webpack), React 19, Prisma 5 (`db push`), PostgreSQL 15, Jest, Playwright, Serwist.

**Spec:** `docs/superpowers/specs/2026-12-13-multi-store-handles-design.md` (approved 2026-12-13).

## Global Constraints

- Handle rules: `a-z`, `0-9`, `-`; 3–63 characters; no leading or trailing hyphen; stored lowercase; unique across `Store.handle` and `StoreHandleRedirect.handle`.
- Reserved handles: `www api admin app mail static store s new account billing help support sorocart`.
- Renames: at most 3 per store per 30 days; an old handle redirects (308) to the current one and is never claimable by another store.
- Store cap: `MAX_STORES_PER_OWNER` env, positive integer, default `1` when unset or invalid; first-store creation counts.
- Unknown or foreign store for an owner request → 404 `Store not found.`; no session → 401 (existing message).
- Legacy `/store/{publicKey}/{rest}` → 308 to `/s/{first store handle}/{rest}` with the query kept; unknown wallet → 404.
- Public APIs accept `store={handle}`; for one release they also accept `publicKey={wallet}` (resolves to the first store).
- "First store" = earliest `createdAt`, then `id`.
- Builder and owner pages carry `?store={storeId}`; without it they open the first store.
- Strict TypeScript, no `any`; Shadcn/Tailwind; responsive; every UI change has a browser test (desktop and mobile projects).
- Schema changes are applied to any database only with owner approval. The UI check (`npm run test:ui`) pushes the schema to `sorocart_test` itself; that is covered by the build approval for commits.
- Each commit that touches `src/` or `tests/e2e/` runs the full UI check (a build): it needs the owner's build approval for this branch.

## Review Focus

1. Two concurrent first saves (possible from Release A on, since `userId` is no longer unique) by a new wallet (layout and products at once) → exactly one store is created.
2. Two tabs on different stores saving at the same time → each write lands on its own store.
3. A handle differing only in case, or with surrounding spaces (`Cedar-Goods `), → treated as `cedar-goods`; taken check is case-insensitive.
4. An owner sends another owner's `storeId` (or a random cuid) → 404, never a 403 that confirms the store exists.
5. A shopper's cart or session from `/store/{wallet}` days ago (offline copy, open tab) → still works after the move: the APIs accept the legacy parameter, and old offline entries are dropped, not served for the wrong store.

---

## File Structure

- `src/lib/stores/handle.ts`: handle rules, slugify, reserved list (pure).
- `src/lib/stores/queries.ts`: `storeByHandle`, `firstStoreOf`, `storesOf`, `resolvePublicStore`.
- `src/lib/stores/create.ts`: `maxStoresPerOwner`, `createStore`, `ensureFirstStore`, `renameHandle`.
- `src/lib/stores/backfill.ts` and `src/instrumentation.ts`: Release A handle backfill on server start.
- `src/lib/auth/session.ts`: `requireOwnedStore` replaces `requireStoreOwner`.
- `src/app/api/stores/…`: list, create, availability, rename.
- `src/hooks/useSelectedStore.ts` and `src/components/builder/StoreSwitcher.tsx`, `CreateStoreDialog.tsx`: owner store choice.
- `src/app/s/[handle]/…`: moved public pages; `src/app/store/[publicKey]/[[...rest]]/route.ts`: legacy redirect.
- `src/pwa/storefront.ts`, `src/pwa/sw.ts`: handle-keyed offline cache.

---

### Task 1: Handle rules

**Files:**
- Create: `src/lib/stores/handle.ts`
- Test: `src/lib/stores/__tests__/handle.test.ts`

**Interfaces:**
- Produces: `RESERVED_HANDLES: ReadonlySet<string>`; `normalizeHandle(raw: string): string` (trim + lowercase); `validateHandle(raw: unknown): { ok: true; handle: string } | { ok: false; error: string }`; `slugifyHandle(name: string): string` (always returns a valid, possibly reserved-suffixed base such as `store`).

- [ ] **Step 1: Write the failing tests**

```ts
test('accepts and normalizes', () => expect(validateHandle(' Cedar-Goods ')).toEqual({ ok: true, handle: 'cedar-goods' }));
test.each(['ab', 'a'.repeat(64), '-cedar', 'cedar-', 'cedar_goods', 'café', 'admin', 'SoroCart'])('rejects %p', (h) =>
  expect(validateHandle(h).ok).toBe(false));
test('accepts 3 and 63 characters', () => { expect(validateHandle('abc').ok).toBe(true); expect(validateHandle('a'.repeat(63)).ok).toBe(true); });
test('slugifies names', () => {
  expect(slugifyHandle('Café & Co. — Manila')).toBe('cafe-co-manila');
  expect(slugifyHandle('  ')).toBe('store');
  expect(slugifyHandle('A')).toBe('a-store');
  expect(slugifyHandle('Admin')).toBe('admin-store');
  expect(slugifyHandle('x'.repeat(80))).toHaveLength(63);
});
```

- [ ] **Step 2: Run `node_modules/.bin/jest src/lib/stores/__tests__/handle.test.ts` in the Docker stack (docs/testing.md); expect FAIL (module not found).**
- [ ] **Step 3: Implement.** Slugify: NFKD, strip combining marks, lowercase, non-`[a-z0-9]` runs → `-`, trim hyphens, cut to 63 and re-trim; empty → `store`; shorter than 3 or reserved → append `-store`. Error copy: `Use 3 to 63 lowercase letters, numbers or hyphens, not starting or ending with a hyphen.` and `That handle is reserved.`
- [ ] **Step 4: Run the test; expect PASS.**
- [ ] **Step 5: Commit** `feat: add store handle rules` (Task 1 to 3 may share one commit to save UI-check runs; see Global Constraints).

### Task 2: Release A schema, lookups, creation and backfill

**Files:**
- Modify: `prisma/schema.prisma` (Store: `handle String? @unique`, drop `@unique` on `userId`, `@@index([userId, createdAt])`, relation `handleRedirects StoreHandleRedirect[]`; `User.store Store?` → `User.stores Store[]` and fix its uses; new model `StoreHandleRedirect { handle String @id; storeId String; store Store @relation(fields: [storeId], references: [id], onDelete: Cascade); createdAt DateTime @default(now()); @@index([storeId, createdAt]) }`)
- Create: `src/lib/stores/queries.ts`, `src/lib/stores/create.ts`, `src/lib/stores/backfill.ts`, `src/instrumentation.ts`
- Test: `src/lib/stores/__tests__/create.test.ts`, `queries.test.ts`, `backfill.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `type StoreRef = { id: string; handle: string; name: string; ownerWallet: string; createdAt: Date }`
  - `storeByHandle(handle: string): Promise<{ store: StoreRef } | { redirectTo: string } | null>`
  - `firstStoreOf(wallet: string): Promise<StoreRef | null>`; `storesOf(wallet: string): Promise<StoreRef[]>` (first store first)
  - `resolvePublicStore(params: URLSearchParams): Promise<StoreRef | null>` (`store` handle, else legacy `publicKey`)
  - `maxStoresPerOwner(): number`
  - `createStore(wallet: string, input: { name: string; handle?: string }): Promise<StoreRef>`: throws `ApiError(409, 'You have reached the store limit for your account.')` or `ApiError(409, 'That handle is taken.')`
  - `ensureFirstStore(wallet: string): Promise<StoreRef>` (returns the first store, creating it with a slugified handle from `'store'` when none exists)
  - `renameHandle(storeId: string, next: string): Promise<StoreRef>`: 409 when taken, 429 `You can change the handle 3 times in 30 days.`
  - `backfillStoreHandles(): Promise<{ assigned: number }>`

- [ ] **Step 1: Write the failing tests** (prisma mocked, as in `src/app/api/store/__tests__`):
  - `createStore` runs inside `prisma.$transaction` and first executes `SELECT pg_advisory_xact_lock(hashtext($1))` with the user id; with `MAX_STORES_PER_OWNER` unset and one existing store it rejects with the limit message; with `'2'` it creates; `'0'`, `'-1'`, `'abc'` behave as `1`.
  - A handle collision suffixes `-2`, `-3` in `ensureFirstStore` and backfill, but returns 409 for an explicit `createStore` handle.
  - `storeByHandle('Old-Name')` finds a `StoreHandleRedirect` and returns `{ redirectTo: 'new-name' }`.
  - `renameHandle` stores the old handle in `StoreHandleRedirect` in the same transaction; the 4th rename within 30 days → 429; renaming back to one of its own old handles deletes that redirect row and succeeds.
  - `backfillStoreHandles` names from `theme.brandName`, then `name`, then `store`; is a no-op on a second run.
- [ ] **Step 2: Run them; expect FAIL.**
- [ ] **Step 3: Implement.** `src/instrumentation.ts` exports `register()` that, when `process.env.NEXT_RUNTIME === 'nodejs'`, calls `backfillStoreHandles()` once and logs `store handles assigned: N`; errors are logged, not thrown.
- [ ] **Step 4: Run them; expect PASS.**
- [ ] **Step 5: Commit** `feat: add store lookup, creation and handle backfill`.

### Task 3: Owner authorization by store

**Files:**
- Modify: `src/lib/auth/session.ts`; every caller of `requireStoreOwner` and every owner lookup by wallet in `src/app/api/store/**` and `src/lib/{discounts,issues,refunds,shopper}/*`, `src/lib/ownerOrders.ts`, `src/lib/paymentSettings.ts` (list: `grep -rlE "requireStoreOwner|user: \{ publicKey" src`).
- Test: `src/app/api/store/__tests__/ownership.test.ts` plus each route test's request helpers.

**Interfaces:**
- Produces: `requireOwnedStore(request: Request, storeId: unknown): Promise<{ wallet: string; storeId: string }>`; `ownedStoreOrFirst(request: Request, storeId: unknown): Promise<{ wallet: string; storeId: string }>` (no `storeId` → `ensureFirstStore`, for the three first-save routes only). `requireStoreOwner` is removed.
- Library functions that took `publicKey` to find a store now take `storeId: string` (e.g. `listDiscounts(storeId)`, `ownerOrders(storeId, …)`).

- [ ] **Step 1: Write the failing tests** in `ownership.test.ts`: own store → 200; foreign `storeId` → 404 `Store not found.`; missing `storeId` on a non-first-save route → 400 `Choose a store.`; no session → 401; non-GET without matching Origin → 403 (unchanged).
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** and migrate every route: GET reads `storeId` from the query, writes from the JSON body. `layout`, `products` POST and `payment-settings` use `ownedStoreOrFirst`, replacing their `store.upsert({ where: { userId } })`. Update existing route tests to send `storeId`.
- [ ] **Step 4: Run the full Jest suite; expect PASS.**
- [ ] **Step 5: Commit** `feat: scope owner APIs to an explicit store`.

### Task 4: Stores API

**Files:**
- Create: `src/app/api/stores/route.ts` (GET list, POST create), `src/app/api/stores/handle/route.ts` (GET `?handle=` availability), `src/app/api/stores/[storeId]/handle/route.ts` (PATCH rename)
- Test: `src/app/api/stores/__tests__/stores.test.ts`

**Interfaces:**
- Consumes: Tasks 2–3.
- Produces: `GET /api/stores` → `{ stores: { id, handle, name }[]; limit: number }`; `POST /api/stores { name, handle }` → 201 `{ id, handle, name }`; `GET /api/stores/handle?handle=x` → `{ available: boolean; handle?: string; error?: string }` (owner session required; a store's own old handles count as available to that store only when `storeId` is passed); `PATCH /api/stores/{id}/handle { handle }` → `{ handle }`.

- [ ] **Step 1: Failing tests:** list returns only the session wallet's stores, first first; POST at the cap → 409 limit message; invalid handle → 400 with the Task 1 copy; availability of `Cedar-Goods` when `cedar-goods` exists → `{ available: false }`; PATCH on a foreign store → 404.
- [ ] **Step 2–4:** run (FAIL), implement, run (PASS).
- [ ] **Step 5: Commit** `feat: add stores API`.

### Task 5: Owner store choice in the builder and owner pages

**Files:**
- Create: `src/hooks/useSelectedStore.ts`, `src/components/builder/StoreSwitcher.tsx`, `src/components/builder/CreateStoreDialog.tsx`
- Modify: `src/app/page.tsx`, `src/app/{products,orders,discounts}/page.tsx`, owner hooks in `src/hooks/*` that call owner APIs, `src/components/builder/IdentityEditor.tsx` (handle field), owner links between pages
- Test: Jest tests beside each component; `tests/e2e/multi-store.spec.ts`; update `tests/e2e/helpers/{builder,store,db}.ts` to create stores with handles and pass `?store=`.

**Interfaces:**
- Produces: `useSelectedStore(): { storeId: string | null; stores: StoreSummary[]; limit: number; select(id: string): void; refresh(): Promise<void> }` (reads and writes `?store=` with `router.replace`); `ownerHref(path: string, storeId: string | null): string`.

- [ ] **Step 1: Failing browser tests** in `multi-store.spec.ts` (run with `MAX_STORES_PER_OWNER=2` in the e2e env): create a second store from the switcher and land in its empty builder; switch back and see the first store's blocks; two pages (tabs) on different stores each save a block and each store keeps only its own; Orders page opened from store 2 lists only store 2's orders; at the limit the Create button is disabled with `You have reached the store limit for your account.`; renaming a handle in Identity shows availability and keeps the old link working.
- [ ] **Step 2–4:** run in the Playwright container (FAIL), implement, run (PASS). The switcher sits in the builder's editing row next to Store settings; on phones it collapses to a Select.
- [ ] **Step 5: Commit** `feat: switch and create stores in the builder`.

### Task 6: Public storefront at `/s/{handle}`

**Files:**
- Move: `src/app/store/[publicKey]/**/page.tsx` → `src/app/s/[handle]/**/page.tsx`
- Create: `src/app/store/[publicKey]/[[...rest]]/route.ts` (legacy redirect)
- Modify: public APIs (`published`, `products`, `contact`, `newsletter`, cart, checkout, order lookup, `api/shopper/*`) to use `resolvePublicStore`; storefront components and hooks to take `store: { handle; ownerWallet }` instead of `publicKey`; `PublishPanel` and every link builder to `/s/{handle}`.
- Test: route tests for the APIs; `tests/e2e/multi-store.spec.ts` (public part); update all specs and helpers that build `/store/${publicKey}` URLs.

**Interfaces:**
- Consumes: `storeByHandle`, `resolvePublicStore`, `firstStoreOf`.
- Produces: `storefrontPath(handle: string, rest?: string): string` in `src/lib/stores/queries.ts`, used by every link.

- [ ] **Step 1: Failing tests:** `/store/{wallet}/cart?x=1` → 308 `/s/{handle}/cart?x=1`; old handle → 308 to new with sub-path; `/s/unknown` → 404 page; published API with `publicKey=` still returns the first store; a second store sharing the owner's wallet completes checkout against the fake Horizon with its own order number 1 and unique memo.
- [ ] **Step 2–4:** run (FAIL), implement, run (PASS).
- [ ] **Step 5: Commit** `feat: serve storefronts at /s/{handle}`.

### Task 7: Offline cache keyed by handle

**Files:**
- Modify: `src/pwa/storefront.ts` (`publicStorefrontKey` → handle from `/s/{handle}`; `storefrontDataPath(resource, handle, offline)` builds `?store=`), `src/pwa/sw.ts` (on activate, delete cache entries whose URL path starts with `/store/` or whose query has `publicKey=`; offline home lists name and handle)
- Test: `src/pwa/__tests__/storefront.test.ts`; `tests/e2e/pwa-storefront.spec.ts`

- [ ] **Step 1: Failing tests:** handle extraction from `/s/cedar-goods/about`; data path uses `store=`; offline revisit of `/s/{handle}` shows the saved copy; an entry saved under `/store/{wallet}` before activation is gone after it.
- [ ] **Step 2–4:** run (FAIL), implement, run (PASS).
- [ ] **Step 5: Commit** `feat: key offline storefronts by handle`.

### Task 8: Platform admin per store

**Files:**
- Modify: `src/lib/platformAdmin/{statements,merchant,commissionLedger,dashboard,view}.ts`, `src/components/admin/PlatformAdminDashboard.tsx`, `src/app/api/admin/**`
- Test: existing `src/lib/platformAdmin/__tests__/*`; `tests/e2e/platform-admin.spec.ts`

- [ ] **Step 1: Failing tests:** admin store list shows handle and wallet, one row per store; wallet search returns all that owner's stores; issuing a statement, invoice or subscription action targets the `storeId` sent, never another store of the same wallet.
- [ ] **Step 2–4:** run (FAIL), switch lookups to `storeId`, run (PASS).
- [ ] **Step 5: Commit** `feat: scope platform admin billing to a store`.

### Task 9: Release B schema and docs

**Files:**
- Modify: `prisma/schema.prisma` (`handle String @unique`); `StoreRef.handle` and lookups lose their null handling
- Modify docs: `docs/roadmap.md` (Phase 15 note: handles delivered here), `docs/git-strategy.md` status row, `docs/platform-admin.md`, `docs/deployment.md` (Release A/B rollout and `MAX_STORES_PER_OWNER`), `docs/testing/e2e-coverage.md`
- Test: full UI check

- [ ] **Step 1:** Make `handle` required and remove null-handle code paths; `node_modules/.bin/tsc --noEmit` passes.
- [ ] **Step 2:** Run `npm run test:ui` through the commit hook; expect PASS, including `multi-store.spec.ts` with two stores per wallet.
- [ ] **Step 3: Commit** `feat: require a handle for every store`. Release B ships as its own PR, only after Release A is deployed and every production store has a handle (rollout in the spec).
