# Several stores per owner, with store handles — design

Status: draft for owner approval, 2026-12-13. Project 1 of 3 (see "Later projects").

## Intent

Owners will run one or more stores. Today one wallet owns exactly one store (`Store.userId @unique`), and the wallet address doubles as the store's public address (`/store/{publicKey}`). This project separates "who you are" (the wallet) from "which store" (a store ID internally, a readable handle publicly), so an owner can create and run several stores, up to a limit, and shoppers reach each one at `/s/{handle}`.

It is the base for project 2 (store limit, free first store or trial, publish enforcement and grace period, subscription rules) and project 3 (account page). Billing stays per store (owner decision), so existing billing records keep their `storeId` links.

## Goals

- An owner can create additional stores from the builder and switch between them. Each store keeps its own layout, pages, theme, products, orders, discounts, issues, shoppers, Google sign-in, payment settings, newsletter and billing.
- Every store has a unique, owner-chosen handle; its public URL is `/s/{handle}`. Readable handles are the owner's choice over opaque IDs.
- Existing stores get a handle automatically; nothing already shared breaks: `/store/{wallet}/…` links redirect to the owner's first store, and a renamed handle keeps redirecting.
- Every owner API request names the store it acts on, and the server checks that the signed-in wallet owns that store.

## Non-goals

- Store limit, free first store or trial, publish enforcement, grace period, "store unavailable" page, subscription rule changes: project 2. In this project store creation is capped by the server setting `MAX_STORES_PER_OWNER` (default 1 when unset), so production stays at one store per owner until project 2 replaces it with the admin setting. Local, test and staging environments set it to 2 or more to exercise several stores. *(Builder-check call.)*
- Account page and cross-store billing view: project 3.
- Subdomains, custom domains (Phase 15, on hold), store deletion, transferring a store to another wallet, staff roles.

## Anti-goals

- An owner action landing on the wrong store (for example two tabs on different stores overwriting each other). Store choice is never implicit server state.
- A store reachable or editable by a wallet that does not own it.
- Breaking links, orders, payment memos or offline copies that exist today.

## Constraints

- Strict TypeScript, Shadcn/Tailwind, responsive and PWA-compliant; Prisma 5 with `db push` (no migrations folder). Schema changes need owner approval and the documented rollout (`docs/wallet-ownership-rollout.md` pattern: backup, reviewed diff, apply).
- Stellar Testnet. Payment memos are globally unique (`Order.paymentMemo @unique`), so several stores may share one receiving wallet; `paymentAddress` null still means the owner's wallet.
- Every UI change adds or updates browser tests; `npm run test:ui` before each commit.
- Offline cache stays minimal (24 entries, 24 hours).

## Approaches considered

1. **New `/s/{handle}` storefront; owner requests carry an explicit store ID** — chosen. Clean split between identity and store, explicit ownership checks, matches the Phase 15 handle design.
2. Keep `/store/{x}` accepting a handle or a wallet — fewer moved files, but one path with two meanings, conflicts with the chosen `/s/` address, and doubles offline-cache logic. Rejected.
3. A "current store" held in the owner's server session — smallest diff, but concurrent tabs would silently write to the wrong store. Rejected (anti-goal).

## Design

### Data

- `Store.userId`: drop `@unique`; add `@@index([userId, createdAt])`. `User.store Store?` becomes `User.stores Store[]`.
- `Store.handle String @unique` (stored lowercase). Rules from Phase 15: `a-z`, `0-9`, `-`; 3–63 characters; no leading or trailing hyphen; reserved list refused (`www api admin app mail static store s new account billing help support` plus the brand name `sorocart`).
- `StoreHandleRedirect { handle String @id, storeId, createdAt }`: an old handle keeps pointing at its store after a rename and cannot be claimed by another store. Renames are limited to 3 per store per 30 days.
- Backfill (part of the approved rollout, in one transaction): each existing store gets a handle from its store name (`theme.brandName`, then `name`, then `store`), slugified and made unique with `-2`, `-3`…; reserved results get a suffix. Make `handle` required after the backfill.
- "First store" of an owner = earliest `createdAt`, ties by `id`. Used by the legacy redirect and later by project 2's free-first-store rule.

### Public routes

- Move `src/app/store/[publicKey]/…` (home, `[slug]`, `cart`, `checkout`, `orders`, `order/[number]`, `preview`, `preview/[slug]`) to `src/app/s/[handle]/…`. Components receive a resolved store (`id`, `handle`, owner wallet for payments) instead of a wallet key.
- Resolution order for `/s/{handle}`: `Store.handle` → `StoreHandleRedirect` (308 to the current handle, same sub-path and query) → 404.
- `/store/{publicKey}/{rest}` becomes a redirect (308) to `/s/{first store handle}/{rest}`; unknown wallet → 404.
- Public APIs (`published`, `products`, `contact`, `newsletter`, shopper session and sign-in, cart, checkout, order lookup) take `store={handle}`. During one release they also accept the old `publicKey` parameter, resolving to the first store, so cached clients keep working.
- The service worker and `src/pwa/storefront.ts` key saved storefront pages and data by handle. On activation the worker drops entries keyed by wallet (they are re-fetched on the next online visit). The offline home lists saved stores by name and handle.

### Owner side

- Builder store switcher in the editing row: lists the owner's stores (name, handle), "Create store" (disabled with an explanation when the cap is reached), and the selected store. The selection lives in the URL (`/?store={storeId}`), so tabs are independent and reloads keep it; with no parameter the builder opens the owner's first store.
- First store: a wallet with no store keeps today's onboarding. The first save (layout, products or payment settings) creates the store, now through one shared `createStore` function with a handle derived from the store name (as in the backfill), which the owner can change later. The three implicit `upsert({ where: { userId } })` calls in `api/store/layout`, `api/store/products` and `lib/paymentSettings.ts` become "load the selected store, or create the first one". First-store creation counts toward the cap. *(Builder-check call.)*
- Create store: name and handle (suggested from the name, editable, live availability check), then the existing template picker. Starts as an unpublished draft.
- Store settings → Identity gains the handle field with availability check and the rename rules above.
- Owner APIs (`/api/store/*` owner routes and billing) take `storeId` (query for GET, body for writes). `requireStoreOwner(request, storeId)` returns `{ wallet, store }` only when the session wallet owns that store; otherwise 404 for an unknown or foreign store (no ownership oracle) and 401 without a session. Remove every `findFirst({ where: { user: { publicKey } } })` lookup for owner actions.
- The other owner pages (`/products`, `/orders` including `?filter=issues`, `/discounts`) carry the same `?store={storeId}` parameter and show the store switcher. Links between owner pages keep the parameter. Without it they open the owner's first store. *(Builder-check call.)*
- Shopper accounts, carts, orders, issues, discounts and Google sign-in are already stored per `storeId`; only their lookups change from wallet to store.

### Admin

- Stores list shows the handle and owner wallet; an owner with several stores appears once per store, and searching by wallet lists all of that owner's stores. Every admin billing lookup that finds "the" store by wallet (`lib/platformAdmin/statements.ts`, `merchant.ts` `findStore`, commission scope) switches to `storeId`, so a statement, invoice or commission can never attach to another store of the same owner. Totals across an owner's stores are project 3. *(Builder-check call.)*

## Rollout

Two releases, so no running app version ever meets a schema it cannot write to. Releases that carry a schema change apply it through the app container's `prisma db push` on start, so the schema and the app of one release always go live together; each schema step is part of the owner-approved release, after a backup and a reviewed diff. *(Builder-check call; amended while planning: the `userId` constraint can be dropped in Release A because the new app, which never relies on it, starts together with that schema.)*

1. **Release A:** schema adds the nullable unique `handle`, the `userId, createdAt` index and the redirect table, and drops the `userId` unique constraint. The app ships everything in this design; store creation always sets a handle and is serialized per owner, so the cap (1 in production) and the single first store hold without the constraint. An idempotent backfill runs on server start and assigns handles to existing stores; verify that every store has one.
2. **Release B:** schema makes `handle` required. No app behavior changes.
3. Verify on staging with `MAX_STORES_PER_OWNER=2`: an old `/store/{wallet}` link, a handle rename redirect, offline copy after the worker update, checkout and payment on Testnet for a second store sharing the owner's wallet, and that wallet A cannot read or write wallet B's store by ID or handle.

## Testing

- Unit: handle rules, slug backfill with collisions and reserved words, redirect resolution, `requireStoreOwner` ownership cases (own, foreign, missing, no session).
- Browser (desktop and mobile): create a second store, switch stores in two tabs without cross-writes, rename a handle and follow the old link, legacy wallet link redirect, checkout on a second store, offline revisit of a store by handle.

## Later projects (decided, designed separately)

- **Project 2 — limits, trial, enforcement, subscriptions.** Admin sets a platform default store limit with per-owner overrides; first store free or on a trial (admin setting, trial length in days). Other stores, and the first store after a trial, need an active subscription to publish. When a trial or subscription lapses, the live store stays up for an admin-set grace period with an owner banner, then automatically shows "store unavailable" and refuses checkout until resubscribed; checked on each request, no scheduled job; admins can extend one store's grace with an audited reason; nothing is deleted. Proposed rules: plan changes at next renewal; cancellation at period end; renewal dates roll forward; collection stays manual, and an admin pause for non-payment starts the grace period.
- **Project 3 — account page.** One place listing the owner's stores and status, billing totals across stores, billing contact and account status. Roles, invitations, wallet recovery and ownership transfer stay out of scope.

## Left to the builder

File layout of the moved routes and shared resolver, the store switcher's exact placement within the existing editing row, the handle-availability endpoint shape, and test fixture changes.
