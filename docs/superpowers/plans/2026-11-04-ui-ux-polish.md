# UI/UX Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the quick-win gaps found in the Shopify/WooCommerce UI/UX review — stock-status wording, missing product description/price formatting, text-only loading states, a dead-end search empty state, no storefront chrome, and no delete confirmation — without touching anything already tracked for a later phase (admin navigation rework, product table/bulk-edit, image upload, sales dashboard all stay out of scope).

**Architecture:** Every change here is additive polish to existing, already-shipped components (`ProductGridBlock`, `ProductManager`, the storefront page, `Canvas`) — no new Prisma fields, no new API routes, no new pages. The one deliberate scope cut: "storefront chrome" is limited to a minimal footer. A header with an owner-settable store name would need a new `Store.name` editing UI and is out of scope for a polish pass — tracked as a future "store settings" feature, not built here.

**Tech Stack:** Next.js 14, Tailwind. No new dependencies.

**Spec:** The UI/UX review discussed in chat (comparing SoroCart's storefront and builder against Shopify/WooCommerce conventions, grounded against the `ui-ux-pro-max` skill's guideline database) plus `AGENTS.md`.

## Global Constraints

- Strict TypeScript, avoid `any` in all new/modified code (`AGENTS.md`).
- No raw CSS; Tailwind utility classes only (`AGENTS.md`).
- No new test framework exists in this codebase and none should be added — verification is `tsc --noEmit`, a Docker boot check, and manual UI checks, matching every prior change in this repo.
- No schema or API changes in this plan — if a task seems to need one, stop; it belongs in the publish/preview plan or a later phase, not here.
- `ProductGridBlock` is shared between the authenticated builder canvas and the public storefront route — every change to it must look and behave correctly in both places, since it's the same component in both.

## Review Focus

- A product with `inventory: 0` must show "Out of stock," not "Low stock" — these are different states to both the store owner and a shopper, and today they're visually identical.
- A product with no `description` (`null`) must not render an empty or broken paragraph — the description block should simply not appear when there isn't one.
- Clearing the search query via the new "Clear search" action must restore the full unfiltered product list, not just hide the "no results" message while leaving the grid empty.
- The new delete confirmation must actually prevent deletion when the user cancels — not call `removeProduct` regardless of what the user chose.
- Blur validation must only add inline errors, never block typing or silently swallow a value — a field that's merely empty while the user is still typing (before first blur) must not show an error on every keystroke.

---

## Task 1: Fix out-of-stock vs. low-stock badge taxonomy

**Files:**
- Modify: `src/components/builder/ProductGridBlock.tsx`
- Modify: `src/components/builder/ProductManager.tsx`

**Interfaces:**
- Consumes: `ProductDTO` (`src/types/product.ts`, existing — `inventory: number`, `lowStockThreshold: number`).
- Produces: nothing new — purely a rendering change in both files' existing badge logic.

Both files currently render the same condition — `product.inventory <= product.lowStockThreshold` → a "Low stock" badge — which is wrong at `inventory === 0`.

- [ ] **Step 1: Replace the badge condition in `ProductGridBlock.tsx`**

Where the component currently renders `{product.inventory <= product.lowStockThreshold && (<span ...>Low stock</span>)}`, replace it with a three-way branch: `product.inventory === 0` renders a badge reading "Out of stock" (use `text-red-600 font-medium` in place of the existing `text-amber-600 font-medium`); else if `product.inventory <= product.lowStockThreshold` renders the existing "Low stock" badge unchanged; else renders nothing (unchanged).

- [ ] **Step 2: Apply the identical fix in `ProductManager.tsx`**

Same three-way branch, same two badge texts/styles, in the product list item where the existing `product.inventory <= product.lowStockThreshold` badge is rendered.

- [ ] **Step 3: Verify types**

Run: `docker compose exec app npx tsc --noEmit` (start the stack first if needed: `docker compose up -d`)
Expected: exit 0.

- [ ] **Step 4: Manual verification of the Review Focus case**

In the browser (or via the seeded sample store): confirm a product with `inventory: 0` shows "Out of stock" in both the Product Manager list and the product grid (builder preview and public storefront); confirm a product with `inventory` between 1 and its threshold still shows "Low stock"; confirm a product comfortably above its threshold shows neither badge.

- [ ] **Step 5: Commit**

```bash
git add src/components/builder/ProductGridBlock.tsx src/components/builder/ProductManager.tsx
git commit -m "fix: distinguish out-of-stock from low-stock in product badges"
```

## Task 2: Show product description and format prices on the product grid

**Files:**
- Modify: `src/components/builder/ProductGridBlock.tsx`

**Interfaces:**
- Consumes: `ProductDTO.description: string | null`, `ProductDTO.priceAmount: number` (both existing, already fetched — `description` is currently captured in the data model but never rendered anywhere).
- Produces: nothing new.

- [ ] **Step 1: Render the description, format the price**

In each product card, below the existing `<p>` showing the product name, add `{product.description && (<p className="text-xs text-slate-500 mt-1">{product.description}</p>)}` — rendering nothing when `description` is `null` (Review Focus item). Change the price line from `{product.priceAmount} {product.priceAssetCode}` to `{product.priceAmount.toFixed(2)} {product.priceAssetCode}`.

- [ ] **Step 2: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 3: Manual verification**

Confirm a product with a description shows it on the card; confirm a product with no description (`null`) shows no empty paragraph or stray whitespace; confirm a price like `25` now renders as `25.00`.

- [ ] **Step 4: Commit**

```bash
git add src/components/builder/ProductGridBlock.tsx
git commit -m "feat: show product description and format prices on product cards"
```

## Task 3: Replace text-only loading states with skeleton placeholders

**Files:**
- Modify: `src/components/builder/ProductGridBlock.tsx`
- Modify: `src/app/store/[publicKey]/page.tsx`
- Modify: `src/components/builder/Canvas.tsx`

**Interfaces:**
- Consumes: each file's existing `isLoading` condition (unchanged).
- Produces: nothing new — pure rendering change in each file's existing loading branch.

Each of these three files currently renders a plain text message (e.g. `"Loading products..."`, `"Loading store..."`, `"Loading your store layout..."`) while loading. Replace each with a Tailwind `animate-pulse` skeleton shaped like the content that will replace it, per the `ui-ux-pro-max` guideline (loading feedback should match the final layout, not just announce "loading").

- [ ] **Step 1: `ProductGridBlock.tsx`'s loading branch**

Replace the text message with a `grid grid-cols-2 md:grid-cols-3 gap-4 my-4` grid of 3 placeholder cards, each `<div className="p-4 bg-white rounded-lg border border-slate-200 animate-pulse"><div className="w-full h-32 bg-slate-200 rounded mb-2" /><div className="h-4 bg-slate-200 rounded w-3/4 mb-1" /><div className="h-3 bg-slate-200 rounded w-1/2" /></div>` — matching the real card's image/name/price layout shape.

- [ ] **Step 2: the storefront page's loading branch**

Replace the text message with a simple centered skeleton: a `max-w-4xl mx-auto p-8 flex flex-col gap-4` container with 2-3 `<div className="h-24 bg-slate-200 rounded-lg animate-pulse" />` blocks, approximating the shape of the component stack about to render.

- [ ] **Step 3: `Canvas.tsx`'s loading branch**

Same treatment as Step 2, inside `Canvas`'s existing `w-full max-w-4xl mx-auto p-8` container shape.

- [ ] **Step 4: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 5: Manual verification**

Confirm each of the three loading states now shows gray pulsing placeholder blocks instead of plain text, and that they resolve into the real content once loading finishes without a jarring layout jump.

- [ ] **Step 6: Commit**

```bash
git add src/components/builder/ProductGridBlock.tsx src/app/store/\[publicKey\]/page.tsx src/components/builder/Canvas.tsx
git commit -m "feat: replace text-only loading states with skeleton placeholders"
```

## Task 4: Give the "no search results" state a way out

**Files:**
- Modify: `src/components/builder/ProductGridBlock.tsx`

**Interfaces:**
- Consumes: the existing `query`/`setQuery` local state (unchanged).
- Produces: nothing new.

- [ ] **Step 1: Add a "Clear search" action to the no-results state**

Where `filtered.length === 0 && products.length > 0` currently renders only the text "No products match your search.", add a button below it: `<button type="button" onClick={() => setQuery('')} className="mt-2 text-xs text-blue-600 hover:text-blue-700 font-medium">Clear search</button>`.

- [ ] **Step 2: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 3: Manual verification of the Review Focus case**

Type a query that matches nothing, confirm the "Clear search" button appears, click it, and confirm the full, unfiltered product list reappears (not just the message disappearing with an empty grid).

- [ ] **Step 4: Commit**

```bash
git add src/components/builder/ProductGridBlock.tsx
git commit -m "feat: add a clear-search action to the no-results state"
```

## Task 5: Add a minimal footer to the public storefront

**Files:**
- Modify: `src/app/store/[publicKey]/page.tsx`

**Interfaces:**
- Consumes: nothing new.
- Produces: nothing new.

- [ ] **Step 1: Add the footer**

Below the existing component-stack `<div>` (inside the same `max-w-4xl mx-auto p-8` wrapper, after it, or as a sibling — implementer's call on the exact placement as long as it reads as the page's footer), add `<footer className="mt-12 pt-6 border-t border-slate-200 text-center text-xs text-slate-400">Powered by SoroCart · Built on Stellar</footer>`. This uses fixed slate colors, not the store's `theme` — it's app-level chrome, not store content, so it should look the same regardless of the active theme.

- [ ] **Step 2: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 3: Manual verification**

Visit the storefront for a store with content and confirm the footer renders below it, readable against every theme preset (including Midnight) since its colors are fixed rather than theme-driven.

- [ ] **Step 4: Commit**

```bash
git add src/app/store/\[publicKey\]/page.tsx
git commit -m "feat: add a minimal footer to the public storefront"
```

## Task 6: Delete confirmation and blur validation in the Product Manager

**Files:**
- Modify: `src/components/builder/ProductManager.tsx`

**Interfaces:**
- Consumes: the existing `handleDelete`, `handleSubmit`, and the three validation checks currently inlined in `handleSubmit` (price > 0, inventory non-negative integer, lowStockThreshold non-negative integer).
- Produces: three small validation helper functions, `validatePrice(value: string): string | null`, `validateInventory(value: string): string | null`, `validateLowStockThreshold(value: string): string | null` (each returns an error message or `null`), extracted so both `onBlur` and `handleSubmit` call the same logic — nothing outside this file consumes them.

- [ ] **Step 1: Extract the three existing validation checks into named functions**

Pull the price/inventory/lowStockThreshold validation logic currently inline in `handleSubmit` into `validatePrice`, `validateInventory`, `validateLowStockThreshold` as described above, each taking the raw string field value and returning the existing error message or `null` on success. `handleSubmit` calls all three and sets the corresponding error state exactly as it does today, just via these functions instead of inline checks — behavior unchanged.

- [ ] **Step 2: Wire the same functions into each field's `onBlur`**

Add `onBlur={() => setPriceError(validatePrice(priceAmount))}` (and the analogous two for inventory/lowStockThreshold) to each of the three number inputs, so an error appears as soon as the user tabs away from an invalid field — not only at submit. Do not run these on every `onChange` keystroke (Review Focus item — only blur and submit trigger validation, matching the existing debounce-free pattern already used for submit).

- [ ] **Step 3: Add a confirmation before delete**

In `handleDelete`, before calling `removeProduct(productId)`, add `if (!window.confirm('Delete this product? This cannot be undone.')) return;`. A plain browser confirm is the minimal fix here — no custom modal component.

- [ ] **Step 4: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 5: Manual verification of the Review Focus cases**

Tab out of an empty/invalid price field without submitting and confirm the inline error appears immediately; confirm typing a single character doesn't show an error before blur. Click "Delete" on a product, cancel the confirmation dialog, and confirm the product is still present (network tab shows no DELETE request); click Delete again and confirm this time, and confirm the product is removed.

- [ ] **Step 6: Commit**

```bash
git add src/components/builder/ProductManager.tsx
git commit -m "feat: add delete confirmation and blur validation to the product form"
```
