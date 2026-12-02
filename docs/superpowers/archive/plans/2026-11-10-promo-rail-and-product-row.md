# Promo Card Rail and Product Row Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add two blocks that scroll sideways: a promo card rail (tall image cards with a link) and a product row (all products or a hand-picked selection, with an optional "See all" link).

**Architecture:** A shared `ScrollRow` component provides the sideways scrolling, arrow buttons and keyboard behaviour. The promo rail and the product row are blocks built on it, following the block recipe from the display blocks plan. The product row's settings list the store's products, so `BlockSettings` gains a `products` prop.

**Tech Stack:** Next.js 14, TypeScript (strict, no `any`), Tailwind, shadcn/Radix UI, lucide-react, Jest + Testing Library, Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-11-10-builder-layout-and-components-design.md`, Part 3. Depends on the wide builder layout plan (library registry, settings files, right-pane settings) and the display blocks plan (the block recipe and `ItemListEditor`; its text is the reference for "the block recipe" below).

## Global Constraints

- Branch `feature/promo-rail-and-product-row` from `develop` after the display blocks plan has merged. Conventional commits. One commit per task; the pre-commit `npm run test:ui` runs, no bypass.
- Strict TypeScript, no `any`. Tailwind literals. shadcn primitives. Icons from `lucide-react`.
- Owner text rendered only as React text. Links through `resolveLink`; image addresses through `safeImageSrc` at validation and again at render (unsafe or failed images never render as broken elements). Background colours are `#rrggbb` only (the existing `HEX_COLOR`), with text colour chosen by `readableTextOn`.
- No database change. Block shapes are additive; existing stores unchanged.
- The product row's picked products are live data (the same products the product grid shows), referenced by id; an id with no product is skipped silently.
- Error messages follow the existing pattern, for example `<where>: promo card heading is too long`, `<where>: promo rail has more than 8 cards`.
- Every block has unit tests for validation, renderer and settings, and a browser test. Screenshots are never committed. Docs never name any outside website or product.

## Review Focus

- **Stale and empty selections.** A product row whose picked ids no longer exist shows only the remaining products, and shows nothing (no empty box, no heading) when none remain; a limit of 12 with 3 products shows 3.
- **Keyboard and screen reader.** Every card link and product card is reachable by Tab in order; the arrow buttons are named and disabled at the ends; scrolling by keyboard works inside the row; `prefers-reduced-motion` gives instant, not animated, scrolling; the row is a labelled region.
- **No page-level horizontal scroll.** At 375 px and 1280 px the page itself never scrolls sideways because of a row; only the row scrolls.
- **Images and colours.** A failed card image falls back without a broken icon and the card text stays readable; a card background chosen by the owner always gets readable text (4.5:1) and a missing background gets a safe default.
- **Unsafe input.** A `javascript:` card link or `data:` card image is refused by the server and never rendered if it slips through.

---

### Task 1: ScrollRow

**Files:**
- Create: `src/components/builder/ScrollRow.tsx`
- Test: `src/components/builder/__tests__/ScrollRow.test.tsx`

**Interfaces:**
- Produces: `ScrollRow(props: { label: string; children: React.ReactNode; className?: string }): JSX.Element`. It renders a `role="region"` named `label` containing a horizontally scrolling flex track (`overflow-x-auto`, scroll snapping, no visible page overflow) and two buttons, "Scroll left" and "Scroll right" (with `aria-controls` pointing at the track), that scroll the track by about one visible width. The left button is disabled at the start and the right at the end; the buttons are not rendered when the content fits. The track is focusable only through its contents (no extra tab stop except the buttons). Scrolling is instant under `prefers-reduced-motion: reduce` and smooth otherwise.

- [ ] **Step 1: Write the failing tests** (mock `scrollBy`, `scrollWidth`, `clientWidth`, `scrollLeft`, `matchMedia`): `renders a region named by label with its children`; `shows no buttons when the content fits`; `shows both buttons when it overflows; left is disabled at the start, right at the end`; `clicking Scroll right calls scrollBy with a positive left offset about one width, behavior smooth`; `with prefers-reduced-motion the behavior is auto`; `after scrolling, button disabled states update`; `the buttons name the row`; `children keep their tab order`.
- [ ] **Step 2: Run to see them fail.** `npx jest src/components/builder/__tests__/ScrollRow.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** it with a ref, a resize/scroll listener that recomputes the two flags, and cleanup on unmount.
- [ ] **Step 4: Run to see them pass.** Same command; then `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat: add a scrolling row component`.

### Task 2: Product row

**Files:** per the block recipe for `PRODUCT_ROW`: `ProductRowBlock.tsx`, `settings/ProductRowSettings.tsx`, recipe files. Also modify `BlockSettings.tsx` and the page/right-pane wiring so settings receive the store's products.

**Interfaces:**
- Consumes: `ScrollRow` (Task 1); `ProductCard`; `ProductDTO`; the page's existing `productsHook.products`.
- Produces: `ProductRowProps { heading: string; source: 'all' | 'picked'; productIds: string[]; limit: number; showSeeAll: boolean; seeAllLabel: string }`; defaults `{ heading: 'Featured products', source: 'all', productIds: [], limit: 8, showSeeAll: true, seeAllLabel: 'See all' }`; constants `MAX_ROW_LIMIT = 12`, `MAX_PICKED = 24`; heading at most `MAX_TITLE`, `seeAllLabel` at most `MAX_LABEL`; ids are strings of at most 64 characters. `BlockSettings` gains an optional `products?: ProductDTO[]` prop (default `[]`), passed from `Canvas` (which already has `products` and renders the settings, inline or into the right-pane slot). Library: `products`, keywords `featured`, `carousel`, `scroll`, `slider`. Block name: `product row`.
- Rendering: `all` shows the first `limit` products in the store's own order; `picked` shows the picked products in the owner's pick order, skipping missing ids, up to `limit`. "See all" links to `${basePath}/products` (the results page, no query). With nothing to show it renders nothing on the storefront (not even the heading).
- Settings: heading, source (select), the product checklist when `picked` (name and price per row, each a labelled checkbox; a "No products yet" note when the store has none), limit (number select 1 to 12), See all on/off and its label.

- [ ] **Step 1: Write the failing tests:** defaults; normalize repairs (unknown source to `all`, non-array ids to `[]`, `limit` clamped into 1 to `MAX_ROW_LIMIT`, non-string ids dropped, duplicates removed); `validateContent` rejects more than 24 ids ("product row has more than 24 picked products"), an over-long heading/label, a limit outside 1 to 12 and an unknown source; renderer: `all shows the first limit products`; `picked shows picked products in pick order and skips missing ids` (Review Focus 1); `renders nothing when no products remain`; `See all points at the results page and is hidden when off`; `loading shows skeleton cards, not an empty heading`; settings: `the checklist lists the store's products and picking updates productIds in pick order`; `unticking removes the id`; `the checklist is hidden for source all`.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/storeContent.test.ts src/components/builder`. Expected: FAIL.
- [ ] **Step 3: Implement** the recipe, thread `products` into `BlockSettings`, and render the row inside `ScrollRow` with fixed-width cards.
- [ ] **Step 4: Write the browser tests** (`tests/e2e/rows.spec.ts`): `a product row shows all products, then a picked selection in pick order, after publishing`; `deleting a picked product leaves the others and no error` (delete through the products API, reload the public page); `the row scrolls with the buttons and the page does not scroll sideways at 375 and 1280 px` (assert `noHorizontalOverflow`); `See all opens the results page`; `a row with a long list is keyboard reachable: Tab visits each product card in order`.
- [ ] **Step 5: Run everything.** `npx tsc --noEmit && npm run test:ci && npm run test:e2e`. Expected: all pass.
- [ ] **Step 6: Commit** `feat: add the Product row block`.

### Task 3: Promo card rail

**Files:** per the block recipe for `PROMO_RAIL`: `PromoRailBlock.tsx`, `settings/PromoRailSettings.tsx` (uses `ItemListEditor`), recipe files.

**Interfaces:**
- Consumes: `ScrollRow` (Task 1), `ItemListEditor`, `safeImageSrc`, `resolveLink`, `readableTextOn`, `HEX_COLOR`.
- Produces: `PromoCard { id: string; heading: string; subline: string; imageUrl: string; finePrint: string; background: string | null; link: LinkTarget | null }`; `PromoRailProps { heading: string; cards: PromoCard[] }`; `MAX_PROMO_CARDS = 8`; heading and subline at most `MAX_TITLE` / `MAX_SUBTITLE`, `finePrint` at most `MAX_SUBTITLE`, image at most `MAX_URL`. Defaults: heading '' and three example cards (headings such as "New arrivals", "Home essentials", "Gift ideas"; no images; backgrounds `#e0f2fe`, `#fef3c7`, `#dcfce7`; no links). Library: `banners`, keywords `cards`, `carousel`, `promotions`, `slider`. Block name: `promo rail`.
- Rendering: tall cards about 2:3, about five visible at 1280 px (card width about 16rem with `ScrollRow`). Each card: heading at the top, the subline, the image (decorative, `alt=""`, a failed or unsafe image is omitted and the card keeps its background), fine print at the bottom; the whole card is one link when it has a resolvable link (otherwise a static card). Text colour from `readableTextOn(background ?? default)`; the default background is `#f1f5f9`. The settings edit a card's heading, subline, image address (the shared `AddressField`), fine print, background (the hex field with colour picker used in the layout settings, extracted into `fields.tsx` as `ColorField`) and link (`LinkPicker`).

- [ ] **Step 1: Write the failing tests:** defaults; normalize repairs (a non-hex background to `null`, a missing cards list to `[]`, items without an id dropped); `validateContent` rejects more than 8 cards, an unsafe card image ("promo card image address is unsafe"), an unsafe link, duplicate ids, over-long fields; renderer: `a card with a link is one link with an accessible name from its heading`; `without a link it is not a link`; `text is readable on every example background and on an owner background such as #000000`; `an unsafe or failed image is omitted and the heading still shows`; `a rail with no cards renders nothing on the storefront`; settings: the list editor works and `ColorField` rejects a non-hex value with the existing hint.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/storeContent.test.ts src/components/builder`. Expected: FAIL.
- [ ] **Step 3: Implement** the recipe, extracting `ColorField` from the layout settings first (a move covered by the existing tests).
- [ ] **Step 4: Write the browser tests** (in `rows.spec.ts`, image requests mocked as in `images.spec.ts`): `a promo rail with images, links and colours is published and each card link navigates`; `a card whose image fails still shows its heading, readable`; `an unsafe card link is refused by the server and the draft is unchanged`; `the rail scrolls with its buttons and the page does not scroll sideways at 375 px`; `axe: the rail and the product row have no violations in light and dark`.
- [ ] **Step 5: Run everything and look.** `npx tsc --noEmit && npm run test:ci && npm run test:e2e`; then review shots of a page with both blocks at desktop and phone width (never committed) and fix visible problems.
- [ ] **Step 6: Update docs:** mark `feature/promo-rail-and-product-row` in `docs/git-strategy.md` Phase 13. Commit `feat: add the Promo card rail block, and document the rows`.

---

## Out of scope

Autoplay or slide timers, a card image upload, product categories or a "featured" product field, and using the new blocks in the Marketplace template.
