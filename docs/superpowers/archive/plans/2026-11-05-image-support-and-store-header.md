# Image Support and Store Header Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let store owners put images on their store (hero background and a standalone Image block) and give stores a header with a product search box that opens a results page.

**Architecture:** Two branches, built in order. `feature/image-support` adds image addresses to the block model, validation and renderers, and the builder controls. `feature/store-header` adds a third navigation style (`header`) with a search form that submits, with no JavaScript needed, to a product results page served by the existing `[slug]` route when no owner page uses that address. Neither branch changes the database schema.

**Tech Stack:** Next.js 14 (app router), TypeScript (strict, no `any`), Tailwind, shadcn/Radix UI, Jest + Testing Library, Playwright (Chromium) with axe.

**Spec:** `docs/superpowers/plans/2026-11-05-marketplace-components-recommendation.md`, Tier 1 items 1 (image support) and 2 (store header with search). Deliberate differences from the spec, so approving this plan approves them:
- The header's second strip shows the owner's navigation links, not a department list. Departments need `category` on products, which arrives in `feature/product-merchandising`.
- The results page filters by name and description and sorts by default order, price or name. "Newest" needs a `createdAt` the product API does not return yet; it comes with merchandising.
- The notice banner (Tier 1 item 8) is left for a later plan.

## Global Constraints

- Branches from `develop`: Tasks 1–3 on `feature/image-support`; Tasks 4–6 on `feature/store-header`, started after the first branch is merged. One PR per branch, base `develop`, each linking this plan and `docs/git-strategy.md`.
- Conventional commits (`feat:`, `fix:`, `test:`, `docs:`). Strict TypeScript, no `any`. Tailwind utility classes only, every class a literal so the scanner emits it. Use the existing shadcn primitives in `src/components/ui`.
- Image addresses must be `http://` or `https://` with a literal `scheme://host`. No `data:`, `javascript:`, `mailto:`, protocol-relative or relative addresses. Maximum 2048 characters.
- Owner text is rendered only as React text children, never as HTML.
- `AGENTS.md`: every change to what a user sees adds or updates a browser test in `tests/e2e/`; `npm run test:ui` passes before each commit (needs `docs/superpowers/archive/plans/2026-11-05-tooling-cleanup.md` Task 2, or `SKIP_UI_CHECK=1` with the reason in the PR). Screenshots are never committed.
- Store content limits stay as in `src/lib/storeContent.ts`; new limits: `MAX_URL = 2048`, `MAX_ALT = 200`, `MAX_CAPTION = 200`, search query `MAX_QUERY = 100`.
- Existing stores must keep rendering exactly as before: a missing `imageUrl` or navigation style behaves as today, and a stored page whose slug is `products` stays valid and wins over the results page.
- Docs never name any outside website or product used as a visual reference.

## Review Focus

- An owner page whose slug is `products` (created before this change) must still open its own content, still be saveable, and not be replaced by the results page. New pages may not be given that slug automatically.
- A search query that contains HTML, quotes, `%` sequences or 5,000 characters: shown as plain text, cut to 100 characters, never executed or breaking the page; an empty query lists all products.
- An unsafe image address (`javascript:alert(1)`, `data:image/png;base64,AAA`, `http:/x`, `//host/x.png`, `/x.png`): rejected by the server with a message the builder shows, and never reaches an `<img src>` on a stored draft that bypassed validation.
- An image that fails to load (404, blocked): a hero falls back to its theme colour with readable text; an Image block shows its alt text in a box, never a broken-image icon.
- A hero with a background image keeps its title, subtitle and button readable (4.5:1) whatever the image and theme are, and passes the axe scan.

---

## Branch 1: `feature/image-support`

### Task 1: Image fields in the model, validation and normalization

**Files:**
- Modify: `src/types/store.ts`
- Modify: `src/lib/storeContent.ts`
- Test: `src/lib/__tests__/storeContent.test.ts`

**Interfaces:**
- Produces (types): `ComponentType` gains `'IMAGE'`; `export type ImageAspect = 'auto' | '1:1' | '4:3' | '16:9'`; `export interface ImageProps { imageUrl: string; alt: string; caption: string; aspect: ImageAspect }`; `HeroProps` gains `imageUrl?: string`; `StoreComponent` gains `{ id: string; position: number; type: 'IMAGE'; props: ImageProps; layout?: BlockLayout }`.
- Produces (lib): `export const MAX_URL = 2048`, `MAX_ALT = 200`, `MAX_CAPTION = 200`; `export const IMAGE_ASPECTS: readonly ImageAspect[]`; `export const isImageAspect = (v: unknown): v is ImageAspect`; `export function safeImageSrc(src: string): string | null` (returns the trimmed address for a valid http/https address, else `null`); `createComponent('IMAGE', id, position)` returns props `{ imageUrl: '', alt: '', caption: '', aspect: 'auto' }`.

- [ ] **Step 1: Write the failing tests** in `storeContent.test.ts`:
  - `safeImageSrc accepts https and http addresses` (`https://img.example.com/a.png`, `http://img.example.com/a.png`) and returns them trimmed.
  - `safeImageSrc rejects everything else`: `javascript:alert(1)`, `data:image/png;base64,AAA`, `mailto:a@b.co`, `//img.example.com/a.png`, `/a.png`, `https:evil.com`, `https:///x`, `''`, a 2049-character https address → all `null`.
  - `normalizeComponents keeps a hero imageUrl only when it is a non-empty string` (absent key stays absent; `''` and `5` are dropped).
  - `normalizeComponents fills a missing IMAGE block's props` (`alt`/`caption` become `''`, an unknown `aspect` becomes `'auto'`).
  - `validateContent accepts an image block with an empty address` (an unfilled block is allowed) and with a valid one.
  - `validateContent rejects an unsafe image address` → `{ ok: false, error: 'layout: image address is unsafe' }`; the same address on a hero → `'layout: hero image address is unsafe'`.
  - `validateContent rejects too-long alt, caption and address` with `'image alt text is too long'`, `'image caption is too long'`, `'image address is too long'` (prefixed by the `where` text like the existing errors).
  - `validateContent rejects an unknown aspect` → `'layout: block "<id>" has an invalid aspect ratio'`.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/storeContent.test.ts`. Expected: FAIL (`safeImageSrc` and `'IMAGE'` do not exist).
- [ ] **Step 3: Implement** the types, constants and `safeImageSrc` (build on the existing `safeHref`, then reject the `mailto:` result and anything longer than `MAX_URL`). Add `'IMAGE'` to `BLOCK_TYPES`, a case in `createComponent`, `normalizeBase` and `checkBlocks`. For the aspect check follow `PRODUCT_GRID`'s columns check, which reads the raw props because normalization repairs the value.
- [ ] **Step 4: Run to see them pass.** Same command. Expected: PASS. Then `npx tsc --noEmit`. Expected: clean (`ComponentRenderer` shows its "Unknown Component" fallback for an `IMAGE` block until Task 2, and nothing can create one until Task 3, so every commit on the branch compiles).
- [ ] **Step 5: Commit** `feat: add image address fields and validation`.

### Task 2: Render the hero background image and the Image block

**Files:**
- Create: `src/components/builder/ImageBlock.tsx`
- Create: `src/components/builder/HeroBlock.tsx` (the `HERO` case body moved out of `ComponentRenderer.tsx` unchanged, plus the image; it needs state for load failure)
- Modify: `src/components/builder/ComponentRenderer.tsx` (delegate `HERO` to `HeroBlock`; add `IMAGE`, passing `placeholder={!interactive}`, since `interactive` is false only on the builder canvas)
- Test: `src/components/builder/__tests__/ComponentRenderer.test.tsx`, new `src/components/builder/__tests__/ImageBlock.test.tsx`

**Interfaces:**
- Consumes: `safeImageSrc`, `ImageAspect`, `ImageProps` (Task 1).
- Produces: `ImageBlock({ src, alt, caption, aspect, placeholder }: { src: string; alt: string; caption: string; aspect: ImageAspect; placeholder: boolean }): JSX.Element | null`, where `placeholder` is true on the builder canvas (shows "Add an image address" when `src` is empty) and false on the storefront (renders `null` when `src` is empty or unsafe). `HeroBlock(props: HeroBlockProps)` takes the same props the `HERO` case used plus `imageUrl?: string`.

- [ ] **Step 1: Write the failing tests:**
  - `a hero with a valid imageUrl renders a decorative image behind the text`: an `<img>` with `alt=""` and `aria-hidden="true"` and the address as `src`, inside the hero box; the title text colour is `#ffffff`.
  - `a hero without an image renders exactly as before` (existing hero assertions keep passing, no `<img>`).
  - `a hero with an unsafe imageUrl renders no image and keeps the theme colours` (`javascript:alert(1)` and `data:` addresses).
  - `a hero image that fails to load is removed and the theme colours and readable text return`: `fireEvent.error(img)` → no `<img>`; the box background equals the theme primary colour; text colour equals `readableTextOn(primary)`.
  - `an image block renders an img with its alt text, a caption in a figcaption, and the aspect class` (`aspect-square` for `1:1`, `aspect-[4/3]` for `4:3`, `aspect-video` for `16:9`, none for `auto`).
  - `an image block with an empty or unsafe address renders nothing on the storefront and a placeholder on the canvas` (`placeholder` false vs true).
  - `an image block whose image fails to load shows its alt text in a box and no img` (`fireEvent.error`; with empty alt it shows "Image unavailable").
  - `an image block uses the block layout` (background colour and padding from `layout`, like the text block's tests).
- [ ] **Step 2: Run to see them fail.** `npx jest src/components/builder/__tests__/ComponentRenderer.test.tsx src/components/builder/__tests__/ImageBlock.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Hero: the box becomes `relative overflow-hidden`; with a safe address and no load error, render the `<img>` as `absolute inset-0 h-full w-full object-cover`, then an overlay `absolute inset-0 bg-black/50`, then the content in a `relative` wrapper, with the text forced to `#ffffff` and the button logic unchanged. Use an `<img>` element, not a CSS `background-image`, so no address ever reaches CSS. State: `failed` set by the image's `onError`. `ImageBlock`: `<figure>` with `<img loading="lazy" className="w-full object-cover rounded-md" />`, aspect class from a literal map, `onError` swaps to a bordered box with the alt text. Use `safeImageSrc` for every address before rendering.
- [ ] **Step 4: Run to see them pass.** Same command, then `npx jest src/components/builder` to confirm the existing hero, canvas and drag tests still pass.
- [ ] **Step 5: Commit** `feat: render hero background images and the image block`.

### Task 3: Builder controls and browser tests for images

**Files:**
- Modify: `src/components/builder/ComponentPalette.tsx` (add `{ type: 'IMAGE', name: 'Image', label: 'Add Image' }` to `PALETTE_ITEMS`)
- Modify: `src/components/builder/BlockSettings.tsx` (a hero field "Background image address"; an `IMAGE` case with "Image address", "Alt text", "Caption" and an "Aspect ratio" choice)
- Test: `src/components/builder/__tests__/BlockSettings.test.tsx`, `ComponentPalette.test.tsx`
- Create: `tests/e2e/images.spec.ts`

**Interfaces:**
- Consumes: `MAX_URL`, `MAX_ALT`, `MAX_CAPTION`, `IMAGE_ASPECTS`, `isImageAspect`, `safeImageSrc` (Task 1); `ImageBlock`, `HeroBlock` (Task 2).
- Produces: nothing later tasks use.

- [ ] **Step 1: Write the failing unit tests:**
  - `the palette offers Add Image and adds an IMAGE block` (`onAdd` called with `'IMAGE'`).
  - `the hero settings edit the background image address` (typing sets `props.imageUrl`; clearing the field removes the key rather than storing `''`).
  - `the image settings edit address, alt text, caption and aspect` (each field calls `onChange` with the new props in the same event, like the existing fields).
  - `an address that is not a valid https/http address shows a hint` (`Use an address that starts with https://`, `role="alert"`, input `aria-invalid`), and the value is still saved so the owner sees the server's refusal.
- [ ] **Step 2: Write the failing browser spec** `tests/e2e/images.spec.ts`. Intercept images with `page.route('https://images.test/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }))`, where `PNG_1X1` is a 1×1 PNG buffer constant in the spec. Tests:
  - `an owner adds an image block, publishes, and the public page shows it`: add via the palette, fill address and alt text, wait for auto-save, Publish, open `/store/{key}` and assert `getByRole('img', { name: '<alt>' })` is visible with `naturalWidth > 0`.
  - `a hero background image shows behind readable text`: seed a draft with a hero `imageUrl`, open the preview, assert the decorative `img` exists and the title's contrast against `rgb(0, 0, 0)` overlay is at least 4.5 using `contrastRatio` from `helpers/layout.ts`.
  - `a hero image that fails to load falls back to the theme colour`: route the address to `status: 404`; assert no hero `img` remains and the title is still readable.
  - `an image block with an unsafe address is refused and the draft is unchanged`: type `javascript:alert(1)`; assert the save error banner shows `image address is unsafe` and `api.readDraft()` still has the previous address.
  - `an image block whose image fails shows its alt text`: 404 route; assert the alt text is visible as text and no broken `img` is left.
- [ ] **Step 3: Run to see them fail.** `npx jest src/components/builder/__tests__/BlockSettings.test.tsx src/components/builder/__tests__/ComponentPalette.test.tsx` and `npx playwright test images`. Expected: FAIL.
- [ ] **Step 4: Implement the palette item and the settings fields** following the existing `TextField` / `Choice` helpers (aspect labels: Auto, Square (1:1), Landscape (4:3), Wide (16:9)). The hero address field stores nothing when empty.
- [ ] **Step 5: Run everything.** `npx tsc --noEmit && npm run test:ci && npm run test:e2e`. Expected: all pass, including the existing `a11y.spec.ts`.
- [ ] **Step 6: Commit** `feat: add image controls to the builder`, push, open the PR for `feature/image-support`.

---

## Branch 2: `feature/store-header` (after Branch 1 is merged)

### Task 4: The `header` navigation style with a search form

**Files:**
- Modify: `src/types/store.ts` (`StoreNavigation.style: 'navbar' | 'sidebar' | 'header'`)
- Modify: `src/lib/storeContent.ts` (`normalizeNavigation` accepts `'header'`; `export const LISTING_SLUG = 'products'`; `export const MAX_QUERY = 100`)
- Modify: `src/components/builder/NavigationEditor.tsx` (style option `{ value: 'header', label: 'Header with search' }`)
- Modify: `src/components/storefront/StoreNavigation.tsx`
- Test: `src/lib/__tests__/storeContent.test.ts`, `src/components/storefront/__tests__/StoreNavigation.test.tsx`, `src/components/builder/__tests__/NavigationEditor.test.tsx`

**Interfaces:**
- Produces: `LISTING_SLUG`, `MAX_QUERY` (used by Task 5). The header's form is `<form role="search" action={`${basePath}/${LISTING_SLUG}`} method="get">` with an input `name="q"` and a submit button.

- [ ] **Step 1: Write the failing tests:**
  - `normalizeNavigation keeps the header style, and an unknown style becomes navbar`; `validateContent accepts a header navigation`.
  - `the header style renders a search form that submits to the results address`: `getByRole('search')` has `action` `/store/GABC/products`; with `basePath="/store/GABC/preview"` the action is `/store/GABC/preview/products`; the input is named `q` with `maxLength` 100 and an accessible name "Search products"; the button is "Search".
  - `the header shows its search even with no brand and no links` (the existing "render nothing when empty" rule does not apply to this style).
  - `the header lists the owner's links in a strip below the search` and marks the current page with `aria-current="page"`, like the navbar.
  - `the navigation editor offers Header with search` and switching to it keeps the brand and links.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/storeContent.test.ts src/components/storefront/__tests__/StoreNavigation.test.tsx src/components/builder/__tests__/NavigationEditor.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Reuse the navbar's colours (`theme.primaryColor` bar, `readableTextOn` text, darker link strip) so the two styles share code; the header adds the form in the top bar between the brand and the right edge, wrapping under the brand on narrow screens. The submit button is the same yellow as the hero button (`bg-[#ffd814] text-slate-900`) so it contrasts with any primary colour. Plain form, no client JavaScript.
- [ ] **Step 4: Run to see them pass.** Same command, then `npx jest src/components/storefront`.
- [ ] **Step 5: Commit** `feat: add a header navigation style with product search`.

### Task 5: Product results page

**Files:**
- Create: `src/components/builder/ProductCard.tsx` (the card markup moved out of `ProductGridBlock.tsx`, unchanged)
- Create: `src/lib/productListing.ts`
- Create: `src/components/storefront/ProductListing.tsx`
- Modify: `src/components/builder/ProductGridBlock.tsx` (use `ProductCard`)
- Modify: `src/components/storefront/StorefrontView.tsx` (new optional prop `listing?: { query: string; sort: ListingSort }`; when set, render `ProductListing` instead of the page blocks)
- Modify: `src/components/storefront/PublishedStorefront.tsx` and `PreviewStorefront.tsx` (new optional prop `search?: { q?: string | string[]; sort?: string | string[] }`; use the listing when `slug === LISTING_SLUG` and no page has that slug)
- Modify: `src/app/store/[publicKey]/[slug]/page.tsx` and `src/app/store/[publicKey]/preview/[slug]/page.tsx` (read `searchParams` and pass it as `search`)
- Modify: `src/lib/storeContent.ts` (`slugify` never returns `products` for a new page: add a separate `AVOID_SLUGS = [LISTING_SLUG]` used only by `slugify`, so `validateContent` and `RESERVED_SLUGS` do not change)
- Test: `src/lib/__tests__/productListing.test.ts`, `src/components/storefront/__tests__/ProductListing.test.tsx`, `StorefrontView.test.tsx`, `PublishedStorefront.test.tsx`, `PreviewStorefront.test.tsx`, `src/lib/__tests__/storeContent.test.ts`; Create: `tests/e2e/store-header.spec.ts`

**Interfaces:**
- Consumes: `LISTING_SLUG`, `MAX_QUERY` (Task 4).
- Produces: `export type ListingSort = 'default' | 'price-asc' | 'price-desc' | 'name'`; `export const LISTING_SORTS: readonly ListingSort[]`; `export function parseListingParams(raw: { q?: string | string[]; sort?: string | string[] }): { q: string; sort: ListingSort }` (first value of an array; `q` trimmed and cut to `MAX_QUERY`; unknown sort becomes `'default'`); `export function filterAndSortProducts(products: ProductDTO[], q: string, sort: ListingSort): ProductDTO[]` (case-insensitive match on name and description; stable; does not mutate the input); `ProductCard({ product }: { product: ProductDTO }): JSX.Element`; `ProductListing({ products, isLoading, query, sort, basePath }: ...)`.

- [ ] **Step 1: Write the failing tests:**
  - `parseListingParams`: array input uses the first value; whitespace is trimmed; a 5,000-character query is cut to 100; an unknown sort is `'default'`; missing params give `{ q: '', sort: 'default' }`.
  - `filterAndSortProducts`: matches name and description case-insensitively; an empty query returns all; `'price-asc'` and `'price-desc'` order by `priceAmount`; `'name'` orders A–Z ignoring case; equal keys keep the original order; the input array is not mutated.
  - `slugify never returns products for a new page` (`slugify('Products', [])` is `'products-2'`), and `validateContent still accepts an existing page with slug "products"`.
  - `ProductListing`: shows "All products" with a count when there is no query and `N results for “q”` with one; the `role="status"` count updates text; no matches shows `No products match “q”.` and a "View all products" link to `${basePath}/products`; the sort control is a GET form with a select named `sort` and a hidden `q`; a query containing `<img src=x onerror=alert(1)>` appears as literal text and creates no `img` element; loading shows `Loading products...`.
  - `StorefrontView` with `listing` renders the listing, not the page blocks, and the navigation still renders.
  - `PublishedStorefront` / `PreviewStorefront`: slug `products` with no such page shows the listing; slug `products` with an owner page of that slug shows the owner page; the listing is not shown when nothing is published.
  - `ProductGridBlock` tests keep passing unchanged after the `ProductCard` extraction.
- [ ] **Step 2: Write the failing browser spec** `tests/e2e/store-header.spec.ts` (`autoSave` fixture default is on): seed products (`Ceramic mug`, `Steel bottle`, `Mug warmer`) and a draft with header navigation; publish.
  - `searching from the header shows matching products`: type `mug`, press Enter, URL is `/store/{key}/products?q=mug`, two products listed, count text says 2 results, the third is absent.
  - `searching from the preview stays in the preview`: URL starts `/store/{key}/preview/products`.
  - `sorting by price reorders the results`: choose price low to high, assert the order.
  - `an empty search lists every product`.
  - `a search with markup shows it as text and runs nothing`: query `<img src=x onerror=window.__pwned=1>`; assert `window.__pwned` is undefined and the text is visible.
  - `a very long query is cut to 100 characters` in the input and the heading.
  - `an owner page called products still wins`: seed a page with slug `products` and a hero; open `/store/{key}/products` and assert the hero, not the listing.
  - Phone width (the `mobile` project runs it too): the search form is visible and usable without horizontal scroll.
- [ ] **Step 3: Run to see them fail.** `npx jest src/lib src/components/storefront` and `npx playwright test store-header`. Expected: FAIL.
- [ ] **Step 4: Implement.** Extract `ProductCard` first and re-run the grid tests before adding anything (a safe refactor step). The page components are server components; they pass `searchParams` through as props, so no `useSearchParams` and no Suspense boundary is needed. `ProductListing` uses the same four-column grid classes as the grid block.
- [ ] **Step 5: Run everything.** `npx tsc --noEmit && npm run test:ci && npm run test:e2e`. Expected: all pass.
- [ ] **Step 6: Commit** `feat: add the product results page`.

### Task 6: Make the header the Marketplace default, scan it, update docs

**Files:**
- Modify: `src/lib/templates.ts` (`buildMarketplace` navigation `style: 'header'`)
- Modify: `src/lib/__tests__/templates.test.ts` (the `nav.style` assertion)
- Modify: `tests/e2e/templates.spec.ts` (any navbar assumption), `tests/e2e/a11y.spec.ts`
- Modify: `docs/git-strategy.md` (Phase 13: mark `feature/image-support` and `feature/store-header` as done and note what was deferred), `docs/testing.md` only if a documented behaviour changed

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write the failing tests:** `templates.test.ts` `the marketplace template uses the header navigation style` (`nav.style` is `'header'`); `a11y.spec.ts` new cases `axe scan: the Marketplace storefront header` and `axe scan: a product results page` (published store with header navigation, one scan at `/store/{key}` and one at `/store/{key}/products?q=mug`), and `axe scan: a hero with a background image` (mocked image route). Update `templates.spec.ts` where it asserts a navbar.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/templates.test.ts` and `npx playwright test templates a11y`. Expected: FAIL.
- [ ] **Step 3: Implement** the one-line template change and any contrast fixes the scans report (the yellow search button on dark text should pass; fix the element, never add an exception unless it is a genuine pre-existing issue, as `docs/testing.md` says).
- [ ] **Step 4: Update `docs/git-strategy.md`** Phase 13 entries; keep the wording neutral (no outside names).
- [ ] **Step 5: Run everything and look at it.** `npx tsc --noEmit && npm run test:ci && npm run test:e2e`; then open the Marketplace store on desktop and phone widths (the `review-shots` helper writes screenshots to `test-results/review/`, never committed) and check the header, search and an image hero.
- [ ] **Step 6: Commit** `feat: use the header navigation in the Marketplace template`, push, open the PR for `feature/store-header`.

---

## Out of scope for this plan

Notice banner, product categories and the department strip, filters and "newest" sorting, product merchandising fields, promo cards and the product row, store-level footer, hero slides, image uploads, "Add sample products", cart and account slots in the header. They stay in Phase 13's later branches (`docs/superpowers/plans/2026-11-05-marketplace-components-recommendation.md`).
