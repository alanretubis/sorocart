# Store Publish & Preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the store owner a safe draft/publish split: builder edits keep auto-saving to a draft exactly as today, but the public storefront only ever shows an explicitly-published snapshot, with a preview of the draft (rendered through the exact same component the live page uses) and a repeatable Publish action to push updates.

**Architecture:** `Store.layout`/`Store.theme` stay the draft the builder reads/writes through the existing, unchanged `useStoreLayout` hook and `/api/store/layout` route. Two new nullable columns (`publishedLayout`, `publishedTheme`) plus `publishedAt` hold the published snapshot, read and written through one new route, `/api/store/published` (GET reads it, POST copies the current draft into it). The real storefront page and the new preview page both render through one new shared component, `StorefrontView`, so there is zero risk of the two ever looking different — the only difference between them is which data source feeds it (published vs. draft) and whether a "you're previewing a draft" banner wraps it.

**This plan assumes `docs/superpowers/archive/plans/2026-11-04-ui-ux-polish.md` has already merged** — Task 3 here extracts the storefront page into `StorefrontView`, and that extraction should carry over that plan's footer and skeleton loading state rather than duplicating or reverting them.

**Tech Stack:** Next.js 14 App Router, Prisma/PostgreSQL, Tailwind. No new dependencies.

**Spec:** The brainstorming conversation in chat: builder edits must never instantly affect what shoppers see; publish is a repeatable action, not a one-time switch; preview must show exactly what publishing would produce; products and the contact form are explicitly out of scope and keep publishing instantly as they do today. Plus `AGENTS.md`.

## Amendments during execution

The feature as built differs from the tasks below in these ways. The tasks are kept as originally written.

- `useStorePublish` also returns `isLoading`. It describes only the status fetch and does not disable Publish.
- `useStoreLayout` is no longer unchanged. Saves go through an ordered queue and it exposes `flushSaves()`. `useStorePublish` takes an optional `flushDraft`, and `PublishPanel` passes `flushSaves` as it, so Publish waits for pending saves and refuses to publish if the latest save failed.
- `useStoreLayout` reports failed loads through `loadError` and `retryLoad`. The default Hero + Product Grid seed is gone. State and the save queue reset when the key changes, and `saveStore` and `flushSaves` won't write without a successful load for the current key. The builder shows a Try again message in place of the canvas and theme editor, and `PublishPanel` takes `canPublish`.
- `usePublishedStore` returns `error`, and the public page shows "This store is temporarily unavailable. Please try again shortly." rather than the not-set-up state.
- `useStorePublish` returns `statusError`, shown as "Couldn't check publish status.", and `publish()` resolves to whether it published.
- The preview page refetches the draft on Publish Now through `refreshDraft`. A failed refetch shows an error and a changed draft is swapped in for review, and neither publishes. A successful publish links to the live store. A failed draft load shows an error with no Publish Now.
- `POST /api/store/published` returns 400 with "Add at least one block before publishing." for an empty draft and leaves the snapshot unchanged. The missing-row 404 uses the same message, replacing "a clear message" in Review Focus. An owner can't take a store offline by emptying it; that would need its own unpublish feature.

## Global Constraints

- Strict TypeScript, avoid `any` in all new code (`AGENTS.md`).
- No raw CSS; Tailwind utility classes only (`AGENTS.md`).
- No new test framework — verification is `tsc --noEmit`, `prisma db push`, and manual curl/UI checks, matching every prior change in this repo.
- Schema changes apply via `npx prisma db push`; no `prisma/migrations` directory.
- No new auth mechanism: `/api/store/published` is unauthenticated and publicKey-scoped, exactly like every other `/api/store/*` route — this plan does not change that trust model (already tracked as a pre-existing, separate blocker-before-public-deployment in `docs/git-strategy.md`).
- `GET /api/store/published` must never write data (read-only, empty-on-read for a store that was never published, matching the project's established pattern) — nothing except the explicit publish action may ever set `publishedLayout`/`publishedTheme`/`publishedAt`.
- Products and `ContactSubmission` are unaffected by this plan — they keep publishing instantly through their existing routes, unchanged.

## Review Focus

- Visiting the real storefront for a store that has draft content but has never been published must show the existing "hasn't been set up yet" empty state, not the draft content — publish is the only thing that makes content live.
- Editing the canvas (add/remove/reorder a block, change the theme) after a publish must not retroactively change what's already published — the published snapshot changes only on an explicit, later Publish action.
- `POST /api/store/published` for a publicKey with no `Store` row at all must fail cleanly (404 with a clear message), not 500 and not silently create an empty store — publishing is only meaningful for a store that has already saved a draft.
- The preview page must reflect the current draft, including edits made since the last publish — not the last-published snapshot — so an owner previewing right after an edit sees what they just changed.
- Publishing twice in a row with no changes in between must be safe: the second publish just re-copies the same draft and succeeds, it doesn't error or double-create anything.

---

## Task 1: Schema and the `/api/store/published` route

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `src/app/api/store/published/route.ts`

**Interfaces:**
- Consumes: the existing `prisma` client singleton (`src/lib/db/prisma.ts`); the empty-on-read pattern from `src/app/api/store/layout/route.ts`'s `GET`.
- Produces: `GET /api/store/published?publicKey=...` → `200 { layout: Json, theme: Json, publishedAt: string | null }` (empty `{ layout: [], theme: {}, publishedAt: null }` if no `Store` row, or if one exists but has never been published). `POST /api/store/published` → body `{ publicKey: string }` → `200 { success: true, publishedAt: string }` or `404 { error: string }` if no `Store` row exists for that `publicKey`. Consumed by Tasks 2 and 3.

- [ ] **Step 1: Add the published-snapshot fields to the `Store` model**

In `prisma/schema.prisma`'s `Store` model, add:

```prisma
publishedLayout Json?
publishedTheme  Json?
publishedAt     DateTime?
```

- [ ] **Step 2: Push the schema**

Run: `docker compose up -d` (if not already running) then `docker compose exec app npx prisma db push`
Expected: `🚀 Your database is now in sync with your Prisma schema.` If the running dev server then 500s on the next request, run `docker compose restart app` (a known stale-Prisma-client quirk hit in earlier tasks on this project).

- [ ] **Step 3: Implement `GET`/`POST` in `src/app/api/store/published/route.ts`**

`GET`: read `publicKey` from the query string (400 if missing, matching every other route's `GET`). `prisma.store.findFirst({ where: { user: { publicKey } } })`; if no store, or `store.publishedLayout` is `null`, return `{ layout: [], theme: {}, publishedAt: null }` with `200`. Otherwise return `{ layout: store.publishedLayout, theme: store.publishedTheme, publishedAt: store.publishedAt?.toISOString() ?? null }`.

`POST`: read `{ publicKey }` from the JSON body (400 if missing, matching the existing pattern). `prisma.store.findFirst({ where: { user: { publicKey } } })`; if no store, return `404 { error: 'Nothing to publish yet' }` (Review Focus item — do NOT upsert a store here, unlike `layout`/`products`/`contact`'s POST handlers; publishing only makes sense for a store that has already saved a draft). Otherwise `prisma.store.update({ where: { id: store.id }, data: { publishedLayout: store.layout, publishedTheme: store.theme, publishedAt: new Date() } })`, then return `200 { success: true, publishedAt: <the new Date as ISO string> }`.

- [ ] **Step 4: Manual verification of the Review Focus cases**

```bash
# Nothing to publish yet for a wallet with no store
curl -s -w "\n%{http_code}\n" -X POST -H "Content-Type: application/json" \
  -d '{"publicKey":"GNEVERSAVEDKEY"}' \
  http://localhost:3000/api/store/published
# Expect: 404

# GET for the same never-published key returns empty, not an error
curl -s "http://localhost:3000/api/store/published?publicKey=GNEVERSAVEDKEY"
# Expect: {"layout":[],"theme":{},"publishedAt":null}

# Save a draft for a real test key first (reuse an existing seeded key or save one via /api/store/layout),
# then publish it and confirm the snapshot now matches what GET /api/store/layout currently returns
curl -s -X POST -H "Content-Type: application/json" -d '{"publicKey":"<test-key>"}' \
  http://localhost:3000/api/store/published -w "\n%{http_code}\n"
# Expect: 200, publishedAt present

curl -s "http://localhost:3000/api/store/published?publicKey=<test-key>"
# Expect: layout/theme matching the draft saved via /api/store/layout

# Publishing twice in a row succeeds both times (idempotent, Review Focus item)
curl -s -X POST -H "Content-Type: application/json" -d '{"publicKey":"<test-key>"}' \
  http://localhost:3000/api/store/published -w "\n%{http_code}\n"
# Expect: 200 again, with a newer publishedAt
```

- [ ] **Step 5: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add prisma/schema.prisma src/app/api/store/published
git commit -m "feat: add published-snapshot fields and /api/store/published route"
```

## Task 2: `useStorePublish` hook

**Files:**
- Create: `src/hooks/useStorePublish.ts`

**Interfaces:**
- Consumes: `GET`/`POST /api/store/published` (Task 1).
- Produces: `useStorePublish(publicKey: string | null): { publishedAt: string | null, isLoading: boolean, isPublishing: boolean, publish: () => Promise<void>, error: string | null }`. Consumed by Tasks 4 and 5. **`isLoading` is `true` until the initial `GET` resolves** — without it, a consumer rendering "Last published: X" vs. "Never published yet" off `publishedAt === null` cannot tell "the fetch hasn't resolved yet" from "this store has genuinely never published," and will show a false "Never published yet" on every page load for a store with real publish history. Tasks 4 and 5 must gate on this field (e.g. show nothing or a loading placeholder, not either text state, while `isLoading` is `true`).

- [ ] **Step 1: Implement the hook**

Mirror `useProducts`'s shape for the load half: `useState<string | null>(null)` for `publishedAt`, `useState(true)` for `isLoading`, a `useEffect` on `[publicKey]` that sets `isLoading: false` and returns when `publicKey` is `null`, otherwise fetches `GET /api/store/published?publicKey=...`, sets `publishedAt` from the response (ignore `layout`/`theme` — this hook only needs the metadata), and sets `isLoading: false` in a `finally` inside the effect. Add `isPublishing`/`error` state. `publish()`: if `!publicKey`, return; set `isPublishing: true`, `error: null`; `POST /api/store/published` with `{ publicKey }`; on a non-2xx response, set `error` from the response's `error` field (or a generic fallback) and leave `publishedAt` unchanged; on success, set `publishedAt` from the response's `publishedAt`; always set `isPublishing: false` in a `finally`. `publish()` never touches `isLoading` — that field is solely for the initial fetch.

- [ ] **Step 2: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 3: Commit**

```bash
git add src/hooks/useStorePublish.ts
git commit -m "feat: add useStorePublish hook"
```

## Task 3: Extract `StorefrontView` and switch the public route to published data

**Files:**
- Create: `src/hooks/usePublishedStore.ts`
- Create: `src/components/storefront/StorefrontView.tsx`
- Modify: `src/app/store/[publicKey]/page.tsx`

**Interfaces:**
- Consumes: `GET /api/store/published` (Task 1); `ComponentRenderer` (`src/components/builder/ComponentRenderer.tsx`, existing, unchanged); whatever loading-skeleton and footer markup the UI/UX polish plan already put into the current `src/app/store/[publicKey]/page.tsx` — carry that markup into `StorefrontView` rather than reverting it.
- Produces: `usePublishedStore(publicKey: string | null): { components: StoreComponent[], theme: StoreTheme, isLoading: boolean }` (read-only — no setters, no save function; this hook never writes). `StorefrontView({ components, theme, publicKey, products, productsLoading }: { components: StoreComponent[]; theme: StoreTheme; publicKey: string; products: ProductDTO[]; productsLoading: boolean })`. Consumed by Task 4.

- [ ] **Step 1: Implement `usePublishedStore`**

In `src/hooks/usePublishedStore.ts`, mirror `useStoreLayout`'s load half (including its `DEFAULT_THEME` merge-over-defaults fix and its `loadedKey`-derived `isLoading`, both already fixed there — reuse `DEFAULT_THEME` by importing it from `src/hooks/useStoreLayout.ts` rather than redefining it) but fetch `GET /api/store/published?publicKey=...` instead of `/api/store/layout`, and expose no setters and no save function — this hook is read-only by design (Global Constraint: nothing but the explicit publish action may write the published snapshot).

- [ ] **Step 2: Extract `StorefrontView`**

Read the current `src/app/store/[publicKey]/page.tsx` in full first — it already has a themed wrapper, an empty-state branch, the component-stack map, a loading skeleton, and a footer (all from the UI/UX polish plan). Move everything from the themed wrapper div down into a new component, `StorefrontView`, taking `components`, `theme`, `publicKey`, `products`, `productsLoading` as props exactly as `ComponentRenderer` already does. Do not change any of the markup, copy, or styling while extracting — this step is a pure move, not a rewrite.

- [ ] **Step 3: Update the storefront page to use published data**

`src/app/store/[publicKey]/page.tsx` becomes: call `usePublishedStore(params.publicKey)` instead of `useStoreLayout(params.publicKey)`, call `useProducts(params.publicKey)` unchanged, keep the existing loading-skeleton branch, and render `<StorefrontView components={components} theme={theme} publicKey={params.publicKey} products={products} productsLoading={productsLoading} />` for the non-loading case (the empty-state/populated branching now lives inside `StorefrontView` from Step 2, not duplicated here).

- [ ] **Step 4: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 5: Manual verification of the Review Focus case**

For a test publicKey with draft content that has never been published, visit `/store/{publicKey}` and confirm the "hasn't been set up yet" empty state renders (not the draft content) — this is the core behavior change this task introduces. Then `POST /api/store/published` for that key (Task 1's endpoint) and reload the same URL — confirm the content now appears.

- [ ] **Step 6: Commit**

```bash
git add src/hooks/usePublishedStore.ts src/components/storefront/StorefrontView.tsx src/app/store/\[publicKey\]/page.tsx
git commit -m "feat: extract StorefrontView and serve the public route from published data"
```

## Task 4: Preview route

**Files:**
- Create: `src/app/store/[publicKey]/preview/page.tsx`

**Interfaces:**
- Consumes: `useStoreLayout` (`src/hooks/useStoreLayout.ts`, existing, unchanged — this is the DRAFT hook, used here purely for reading; this page never calls `saveStore`), `useProducts` (existing, unchanged), `StorefrontView` (Task 3), `useStorePublish` (Task 2).
- Produces: nothing new consumed elsewhere — this is a standalone route.

- [ ] **Step 1: Implement the preview page**

A `'use client'` component at `src/app/store/[publicKey]/preview/page.tsx`. Call `useStoreLayout(params.publicKey)` (the draft hook — destructure `components`, `theme`, `isLoading`, ignore `setComponents`/`setTheme`/`saveStore`), `useProducts(params.publicKey)`, and `useStorePublish(params.publicKey)`. While the layout is loading, reuse the same loading-skeleton markup Task 3's `StorefrontView`/storefront page already has (copy the pattern, since this page renders its banner above `StorefrontView` rather than through it). Once loaded, render a sticky banner above everything: `<div className="sticky top-0 z-10 bg-amber-100 border-b border-amber-300 text-amber-900 text-sm px-4 py-3 flex items-center justify-between gap-4"><span>Preview — showing your unpublished draft, not what's currently live.</span><button type="button" onClick={publish} disabled={isPublishing} className="px-4 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-700 transition disabled:opacity-60 whitespace-nowrap">{isPublishing ? 'Publishing...' : 'Publish Now'}</button></div>` (using `publish`/`isPublishing` from `useStorePublish`), followed by `<StorefrontView components={components} theme={theme} publicKey={params.publicKey} products={products} productsLoading={productsLoading} />`. If `useStorePublish`'s `error` is set, show it beneath the banner (e.g. `<p className="text-xs text-red-500 px-4 py-2">{error}</p>`).

- [ ] **Step 2: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 3: Manual verification of the Review Focus case**

Edit the canvas for a test key (add a block), do NOT publish, then visit `/store/{publicKey}/preview` and confirm the new block appears (proving preview reflects the current draft, not the last-published snapshot) while `/store/{publicKey}` (the real page) still does not show it. Click "Publish Now" in the preview banner, confirm it succeeds, then reload the real `/store/{publicKey}` page and confirm the new block now appears there too. Then add a SECOND block to the canvas and, without publishing again, reload the real `/store/{publicKey}` page once more — confirm it still shows only the first new block, not the second (Review Focus item: an unpublished draft edit must not retroactively change what's already published). Publish again and confirm the second block now also appears live.

- [ ] **Step 4: Commit**

```bash
git add src/app/store/\[publicKey\]/preview
git commit -m "feat: add a draft preview route with an inline publish action"
```

## Task 5: Builder-side Publish panel

**Files:**
- Create: `src/components/builder/PublishPanel.tsx`
- Modify: `src/app/page.tsx`
- Modify: `src/components/builder/Canvas.tsx`

**Interfaces:**
- Consumes: `useStorePublish` (Task 2).
- Produces: `PublishPanel({ publicKey }: { publicKey: string })`. Consumed only by `page.tsx`.

- [ ] **Step 1: Implement `PublishPanel`**

A panel matching the existing sidebar container style (`p-6 bg-white rounded-2xl shadow-sm border border-slate-200 h-fit`, same as `ThemeEditor`/`ProductManager`/`DashboardSummary`). Calls `useStorePublish(publicKey)`. Shows: while `isLoading` is `true`, a neutral loading placeholder (e.g. `"Checking publish status..."`) instead of either text state below — this is the fix for the Task 2 finding that `publishedAt === null` alone can't distinguish "still fetching" from "never published." Once `isLoading` is `false`: a line reading `Last published: {new Date(publishedAt).toLocaleString()}` when `publishedAt` is set, or `"Never published yet"` when it's `null`; a "Preview" link — `<a href={`/store/${publicKey}/preview`} target="_blank" rel="noopener noreferrer" ...>` styled as a secondary button; a "Publish" button calling `publish`, disabled while `isPublishing`, showing `"Publishing..."` while disabled; the hook's `error`, if set, shown as an inline `text-red-500` message.

- [ ] **Step 2: Wire `PublishPanel` into `page.tsx`**

Render `<PublishPanel publicKey={publicKey!} />` in the sidebar column (`lg:col-span-3 flex flex-col gap-8`), above the existing `<DashboardSummary .../>` — it's the primary call-to-action for this page, so it goes first.

- [ ] **Step 3: Relabel the canvas's "live" badge**

In `src/components/builder/Canvas.tsx`, the badge currently reading `"Auto-saving to Cloud"` next to "Store Preview" now overstates things — edits are still auto-saved, but to the draft, not to what's live. Change its text to `"Draft auto-saving"` (keep the existing green styling — this isn't an error state, just more accurate wording now that publish exists).

- [ ] **Step 4: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 5: Manual verification**

In the browser: confirm the Publish panel shows "Never published yet" for a fresh test key, click Publish, confirm it switches to a real timestamp; confirm the Preview link opens the Task 4 preview page in a new tab; confirm the canvas badge now reads "Draft auto-saving".

- [ ] **Step 6: Commit**

```bash
git add src/components/builder/PublishPanel.tsx src/app/page.tsx src/components/builder/Canvas.tsx
git commit -m "feat: add builder-side publish panel and relabel the draft auto-save badge"
```
