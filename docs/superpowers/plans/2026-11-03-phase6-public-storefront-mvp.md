# Phase 6: Public Storefront & Shopping MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give SoroCart a real, public, unauthenticated storefront a shopper can visit and browse — closing the gap that no customer-facing page exists at all today — plus four small builder-side improvements (search, low-stock visibility, theme presets, a basic dashboard) that round out Phase 6 of `docs/git-strategy.md`.

**Architecture:** The public storefront is pure frontend reuse: `useStoreLayout`/`useProducts` and `ComponentRenderer` already fetch by `publicKey` and require no wallet connection, so the new route just renders them without the builder's drag/edit/palette affordances. The four smaller features extend the existing `Product`/`ContactSubmission` models and the `ProductManager`/`ThemeEditor`/`ProductGridBlock` components already shipped in Phase 2. No new libraries, no new auth mechanism — every new/extended endpoint follows the existing publicKey-scoped, upsert-on-write (or empty-on-read) pattern already used throughout `src/app/api/store/*`.

**Tech Stack:** Next.js 14 App Router (new dynamic route), Prisma/PostgreSQL, Tailwind. No new dependencies.

**Spec:** `docs/git-strategy.md` Phase 6 (added in this conversation), plus the Shopify/WooCommerce feature research discussed with the user (public storefront gates the rest; search/filter is client-side over an already-fetched list; low-stock and dashboard are small, additive).

## Global Constraints

- Strict TypeScript, avoid `any` in all new code (`AGENTS.md`).
- No raw CSS; Tailwind utility classes only, matching existing component style (`AGENTS.md`).
- Zustand is reserved for the pre-existing `authStore`; no new global store for any of this (`AGENTS.md`).
- No new test framework exists in this codebase and none should be added — verification is `tsc --noEmit`, a Docker boot check, and manual curl/UI checks, matching every prior change in this repo.
- Schema changes apply via `npx prisma db push`; do not add a `prisma/migrations` directory.
- No new auth mechanism: the public storefront route and every new/extended endpoint are unauthenticated and scoped by `publicKey`/record id only, exactly like the existing `/api/store/layout` and `/api/store/products` GET handlers already are.
- `dnd-kit` drag listeners stay off any component this plan touches — the public storefront route renders with no drag-and-drop at all, and none of this plan's other tasks touch `Canvas.tsx`/`SortableItem`.

## Review Focus

- Visiting `/store/{publicKey}` for a wallet that has never saved a store must show a graceful "this store hasn't been set up yet" state, not a blank page or a crash (the underlying GET endpoints already return empty layout/theme/products for an unknown key — the page must render that emptiness as a real state, not silently show nothing).
- Searching the product grid with a query that matches nothing must show a distinct "no results for your search" message, not the same empty state used for "this store has zero products."
- A `lowStockThreshold` that's missing, negative, or non-integer on product create/update must be rejected with 400, the same way `inventory`'s existing validation already works — not silently coerced or left to 500 inside Prisma.
- The dashboard's contact-submission count for a wallet with no store yet must return `0`, not error — matching the established empty-on-read pattern in `layout`/`products` GET.
- Applying a theme preset must persist immediately through the existing `saveTheme` path, the same as any manual color/font edit — not just update local state and get lost on reload.

---

## Task 1: Public storefront route

**Files:**
- Create: `src/app/store/[publicKey]/page.tsx`

**Interfaces:**
- Consumes: `useStoreLayout(publicKey: string | null)` (`src/hooks/useStoreLayout.ts`, existing — returns `{ components, theme, isLoading }` among other fields, works with no wallet connected), `useProducts(publicKey: string | null)` (`src/hooks/useProducts.ts`, existing — returns `{ products, isLoading }`), `ComponentRenderer({ component, theme, publicKey, products, productsLoading })` (`src/components/builder/ComponentRenderer.tsx`, existing, unchanged).
- Produces: nothing new consumed by later tasks — this is a standalone route.

- [ ] **Step 1: Implement the page component**

`src/app/store/[publicKey]/page.tsx`, a `'use client'` component:

```tsx
export default function StorefrontPage({ params }: { params: { publicKey: string } }) {
  const { components, theme, isLoading: layoutLoading } = useStoreLayout(params.publicKey);
  const { products, isLoading: productsLoading } = useProducts(params.publicKey);
  ...
}
```

While `layoutLoading`, render a centered loading message (reuse the Tailwind pattern from `Canvas.tsx`'s own loading state: `<div className="text-center p-10 text-slate-500">...</div>`).

Once loaded, wrap the page in a full-height div styled from `theme` (`backgroundColor`, `textColor`, `fontFamily` — mirror how `Canvas.tsx` applies `theme.backgroundColor`/`theme.textColor` to its container and `fontFamily` to its inner content wrapper). If `components.length === 0`, render a centered empty state: "This store hasn't been set up yet." (Review Focus item 1 — this must be a real rendered state, not a blank screen). Otherwise, map `components` in array order (same order `Canvas.tsx` renders them in, no separate sort) to `<ComponentRenderer key={c.id} component={c} theme={theme} publicKey={params.publicKey} products={products} productsLoading={productsLoading} />`, stacked in a `flex flex-col gap-4` container — no `SortableItem`, no drag handle, no remove button, no `ComponentPalette`.

- [ ] **Step 2: Verify types**

Run: `docker compose exec app npx tsc --noEmit` (start the stack first if needed: `docker compose up -d`)
Expected: exit 0.

- [ ] **Step 3: Manual verification**

With the stack running, pick a `publicKey` that already has a saved layout from earlier testing in this project and visit `http://localhost:3000/store/<that-publicKey>` — confirm the same blocks render read-only (no drag handles, no "×", no "Add" palette buttons), with the correct theme applied. Then visit the same URL with a publicKey that has never been used (e.g. `http://localhost:3000/store/GBRANDNEWKEY123`) and confirm the "hasn't been set up yet" empty state renders instead of a blank page.

- [ ] **Step 4: Commit**

```bash
git add src/app/store
git commit -m "feat: add public read-only storefront route"
```

## Task 2: Product search/filter on the product grid

**Files:**
- Modify: `src/components/builder/ProductGridBlock.tsx`

**Interfaces:**
- Consumes: `ProductDTO[]` (`src/types/product.ts`, existing, unchanged).
- Produces: no new exports — purely internal to this component, rendered identically wherever `ProductGridBlock` already appears (the builder canvas preview via `ComponentRenderer`, and Task 1's public storefront).

- [ ] **Step 1: Add a local search field and filtered rendering**

In `ProductGridBlock`, add `const [query, setQuery] = useState('');` and filter before rendering: `const filtered = products.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));`. Render a search `<input type="text" placeholder="Search products..." value={query} onChange={(e) => setQuery(e.target.value)} className="w-full mb-4 p-2 text-sm bg-slate-50 border border-slate-200 rounded-lg" />` above the grid, but only when `products.length > 0` (no point showing a search box over the existing "No products yet" empty state).

Keep the existing `products.length === 0` empty state exactly as-is (still means "this store has zero products"). Add a second, distinct empty state for `filtered.length === 0 && products.length > 0`: "No products match your search." (Review Focus item 2 — this must read differently from the zero-products state). Render the grid over `filtered` instead of `products` when there are matches.

- [ ] **Step 2: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 3: Manual verification**

In the builder (or the Task 1 storefront page) for a wallet with 2+ products: type a query matching one product's name and confirm only it renders; type a nonsense query and confirm "No products match your search." renders (distinct from the "No products yet" case, which only appears for a store with zero products at all); clear the query and confirm all products reappear.

- [ ] **Step 4: Commit**

```bash
git add src/components/builder/ProductGridBlock.tsx
git commit -m "feat: add client-side product search to the product grid"
```

## Task 3: Low-stock indicator

**Files:**
- Modify: `prisma/schema.prisma`
- Modify: `src/types/product.ts`
- Modify: `src/app/api/store/products/route.ts`
- Modify: `src/app/api/store/products/[id]/route.ts`
- Modify: `src/components/builder/ProductManager.tsx`
- Modify: `src/components/builder/ProductGridBlock.tsx`

**Interfaces:**
- Consumes: the existing `inventory` validation pattern in `route.ts`/`[id]/route.ts` (`if (inventory !== undefined ... Number.isInteger(inventory) && inventory >= 0)`) — `lowStockThreshold` gets the identical guard.
- Produces: `ProductDTO.lowStockThreshold: number`, consumed by `ProductManager` and `ProductGridBlock` for their badge rendering. No other task depends on this.

- [ ] **Step 1: Add the field to the schema**

In `prisma/schema.prisma`'s `Product` model, add `lowStockThreshold Int @default(5)` (my call on the default — a small, typical restock-alert threshold; stated here so the builder doesn't need to guess).

- [ ] **Step 2: Push the schema**

Run: `docker compose exec app npx prisma db push`
Expected: `🚀 Your database is now in sync with your Prisma schema.`

- [ ] **Step 3: Add the field to `ProductDTO`**

In `src/types/product.ts`, add `lowStockThreshold: number;` to the interface.

- [ ] **Step 4: Thread the field through the products API**

In both `src/app/api/store/products/route.ts` and `src/app/api/store/products/[id]/route.ts`:
- Add `lowStockThreshold: product.lowStockThreshold` to each file's `toDTO`.
- In `route.ts`'s `POST`, destructure `lowStockThreshold` from the body, validate it with the exact same guard already used for `inventory` (non-negative integer when provided, defaulting to `5` when omitted/null — mirror the existing `inventory !== undefined && inventory !== null` check and error message shape, substituting the field name), and pass `lowStockThreshold: lowStockThreshold ?? 5` into `prisma.product.create`.
- In `[id]/route.ts`'s `PATCH`, destructure `lowStockThreshold`, validate it with the same guard `PATCH` already uses for `inventory` (`if (lowStockThreshold !== undefined) { ... }`, no null-means-default case, matching how `inventory` is handled there), and add `if (lowStockThreshold !== undefined) data.lowStockThreshold = lowStockThreshold;` to the update payload.

- [ ] **Step 5: Add the field to the add-product form and show a low-stock badge**

In `src/components/builder/ProductManager.tsx`: add a `lowStockThreshold` text input (default value `'5'`) next to the existing `inventory` input, with the same client-side validation shape already used for `inventory` (non-negative integer, inline error on failure, blocking submit) — reuse the existing `inventoryError`-style pattern with a new `lowStockThresholdError` state. Pass the parsed value into `addProduct`. In the product list item, add a small badge (e.g. `<span className="text-xs text-amber-600 font-medium">Low stock</span>`) shown when `product.inventory <= product.lowStockThreshold`.

In `src/components/builder/ProductGridBlock.tsx`: add the same badge (same condition, same visual treatment) to each product card, next to the existing inventory line — this is deliberately shown to shoppers too (a common Shopify/WooCommerce urgency pattern), not just store owners.

- [ ] **Step 6: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 7: Manual verification of the Review Focus case**

```bash
# Negative lowStockThreshold rejected
curl -s -w "\n%{http_code}\n" -X POST -H "Content-Type: application/json" \
  -d '{"publicKey":"GLOWSTOCKKEY","name":"Widget","priceAmount":5,"lowStockThreshold":-1}' \
  http://localhost:3000/api/store/products
# Expect: 400

# Omitted lowStockThreshold defaults to 5
curl -s -X POST -H "Content-Type: application/json" \
  -d '{"publicKey":"GLOWSTOCKKEY","name":"Widget","priceAmount":5}' \
  http://localhost:3000/api/store/products
# Expect: 201, product.lowStockThreshold == 5
```
In the browser: add a product with `inventory` at or below its `lowStockThreshold` and confirm the "Low stock" badge appears in both the Product Manager list and the product grid; add one comfortably above its threshold and confirm no badge appears.

- [ ] **Step 8: Commit**

```bash
git add prisma/schema.prisma src/types/product.ts src/app/api/store/products src/components/builder/ProductManager.tsx src/components/builder/ProductGridBlock.tsx
git commit -m "feat: add low-stock threshold and indicator to products"
```

## Task 4: Theme presets

**Files:**
- Create: `src/lib/themePresets.ts`
- Modify: `src/components/builder/ThemeEditor.tsx`

**Interfaces:**
- Consumes: `StoreTheme` (`src/types/store.ts`, existing); `ThemeEditor`'s existing `setTheme`/`saveTheme` props.
- Produces: `THEME_PRESETS: { name: string; theme: StoreTheme }[]`, internal to this task — nothing else consumes it.

- [ ] **Step 1: Define the presets**

`src/lib/themePresets.ts`:

```ts
import { StoreTheme } from '@/types/store';

export const THEME_PRESETS: { name: string; theme: StoreTheme }[] = [
  { name: 'Classic', theme: { primaryColor: '#3b82f6', backgroundColor: '#ffffff', textColor: '#1e293b', fontFamily: 'Inter' } },
  { name: 'Sunset', theme: { primaryColor: '#f97316', backgroundColor: '#fff7ed', textColor: '#7c2d12', fontFamily: 'Montserrat' } },
  { name: 'Forest', theme: { primaryColor: '#16a34a', backgroundColor: '#f0fdf4', textColor: '#14532d', fontFamily: 'Roboto' } },
  { name: 'Midnight', theme: { primaryColor: '#6366f1', backgroundColor: '#0f172a', textColor: '#e2e8f0', fontFamily: 'Open Sans' } },
];
```

These exact 4 names/values are the builder's call — state them verbatim, don't let the implementer invent different ones.

- [ ] **Step 2: Add one-click preset buttons to `ThemeEditor`**

In `src/components/builder/ThemeEditor.tsx`, above the existing color/font controls, render one small swatch button per entry in `THEME_PRESETS` (label = `name`, a small colored square using `theme.primaryColor` as a visual preview, `className` matching the existing control style in this file). Each button's `onClick` calls `setTheme(preset.theme)` then `saveTheme(preset.theme)` (both, synchronously in that order — picking a preset is a full theme replacement that must persist immediately, per Review Focus item 5, exactly like every other edit in this file already does via `updateTheme`).

- [ ] **Step 3: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 4: Manual verification of the Review Focus case**

In the browser: click a preset swatch, confirm the color inputs and the canvas preview update immediately to the preset's values, then reload the page and confirm the preset's theme is still applied (proving it persisted through `saveTheme`, not just local state).

- [ ] **Step 5: Commit**

```bash
git add src/lib/themePresets.ts src/components/builder/ThemeEditor.tsx
git commit -m "feat: add one-click theme presets"
```

## Task 5: Basic builder dashboard (product + contact-submission counts)

**Files:**
- Modify: `src/app/api/store/contact/route.ts`
- Create: `src/hooks/useContactSubmissionCount.ts`
- Create: `src/components/builder/DashboardSummary.tsx`
- Modify: `src/app/page.tsx`

**Interfaces:**
- Consumes: the existing upsert-free, empty-on-read GET pattern from `src/app/api/store/products/route.ts`'s `GET` (store not found → return a zero/empty result, not an error).
- Produces: `GET /api/store/contact?publicKey=...` → `200 { count: number }` (`count` is `0` when no `Store` row exists). `useContactSubmissionCount(publicKey: string | null): { count: number; isLoading: boolean }`. `DashboardSummary({ productCount, contactSubmissionCount, isLoading }: { productCount: number; contactSubmissionCount: number; isLoading: boolean })`.

- [ ] **Step 1: Add a count-only GET to the contact route**

In `src/app/api/store/contact/route.ts`, add (alongside the existing `POST`, unchanged):

```ts
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const publicKey = searchParams.get('publicKey');

  if (!publicKey) {
    return NextResponse.json({ error: 'Public key required' }, { status: 400 });
  }

  try {
    const store = await prisma.store.findFirst({ where: { user: { publicKey } } });
    if (!store) {
      return NextResponse.json({ count: 0 });
    }
    const count = await prisma.contactSubmission.count({ where: { storeId: store.id } });
    return NextResponse.json({ count });
  } catch (error) {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
```

This returns only a count, never the submission contents — deliberately not building a submissions-read UI in this task.

- [ ] **Step 2: Implement `useContactSubmissionCount`**

`src/hooks/useContactSubmissionCount.ts`, mirroring `useProducts`'s shape (`useState`, `useEffect` on `[publicKey]`, skip with `isLoading: false` when `publicKey` is `null`, fetch `/api/store/contact?publicKey=...`, set `count` from `data.count`).

- [ ] **Step 3: Implement `DashboardSummary`**

`src/components/builder/DashboardSummary.tsx`: a small panel (same Tailwind container style as `ThemeEditor`/`ProductManager`: `p-6 bg-white rounded-2xl shadow-sm border border-slate-200`) with two stat tiles side by side — "Products" showing `productCount`, "Contact Submissions" showing `contactSubmissionCount`. While `isLoading`, show a lightweight loading placeholder instead of `0` (so a genuinely-empty store isn't visually indistinguishable from "still loading").

- [ ] **Step 4: Wire it into `page.tsx`**

In `src/app/page.tsx`, call `const contactCountHook = useContactSubmissionCount(isConnected ? publicKey : null);` alongside the existing `layoutHook`/`productsHook` calls, and render `<DashboardSummary productCount={productsHook.products.length} contactSubmissionCount={contactCountHook.count} isLoading={contactCountHook.isLoading} />` in the sidebar column, above the existing `<ThemeEditor .../>`.

- [ ] **Step 5: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 6: Manual verification of the Review Focus case**

```bash
# Fresh wallet with no store yet — count must be 0, not an error
curl -s "http://localhost:3000/api/store/contact?publicKey=GDASHFRESHKEY"
# Expect: {"count":0}
```
In the browser: submit the contact form (from Task 1's storefront page or the builder canvas) for a known wallet, then confirm the dashboard's "Contact Submissions" count increments on next load.

- [ ] **Step 7: Commit**

```bash
git add src/app/api/store/contact/route.ts src/hooks/useContactSubmissionCount.ts src/components/builder/DashboardSummary.tsx src/app/page.tsx
git commit -m "feat: add basic builder dashboard with product and contact-submission counts"
```
