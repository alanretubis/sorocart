# Product merchandising implementation proposal

Status: Proposed; implementation and database/build authorization remain separate. Defaults and limits below are recommendations for review.

## Goal and roadmap fit

Deliver Phase 13 `feature/product-merchandising` from [the roadmap](../../git-strategy.md) and [marketplace recommendation](2026-11-05-marketplace-components-recommendation.md): category and featured products, compare-at pricing, and useful product-grid collections. Existing Product Row already supports all/picked products and a limit; preserve that behavior rather than replacing it.

Branch: `feature/product-merchandising` from accepted `develop`. Prefer integrating ownership enforcement first. This feature cannot remove the public-deployment blocker itself. Schedule shared ProductCard work sequentially with [rich UI polish](2026-11-13-rich-ui-polish.md).

## Proposed first slice

Add optional category text, a featured checkbox and an optional compare-at amount in the same asset as the selling price. Product grids can select all, featured or one category, choose ordering and optionally cap results. Product rows retain picked-id order; expanded row collection controls, department menus, category URLs, uploads, ratings, bulk edits and checkout remain follow-ups.

Recommended defaults: category null, featured false, compare-at null. Legacy grids continue showing all products without a new cap and retain existing ordering/search behavior. New collection controls follow existing draft/save/publish semantics; product data remains live, as it is today, so editing a price or category can change a published collection without republishing. Explain this in the Product Manager.

## Tasks

### 1. Extend product data with backward-compatible fields

Files: `prisma/schema.prisma`, `src/types/product.ts`, both product route handlers, product fixtures and focused route tests.

- [ ] Propose `category String?`, `featured Boolean @default(false)` and `compareAtPrice Float?` on Product. Retain the current amount representation for this display-only feature; do not treat it as an approved payment/accounting model.
- [ ] Normalize category by trimming, with empty becoming null and a proposed maximum of 80 characters. Compare category filters case-insensitively; define one deterministic display label for casing variants.
- [ ] Validate types server-side. A compare-at amount must be finite, positive and strictly greater than the effective selling price. Reject a PATCH whose resulting pair is invalid, including a selling-price-only update above an existing compare-at amount; clearing it with null is supported. Omitted PATCH fields preserve stored values.
- [ ] Use the same rules in POST and PATCH, and return all fields from both DTO serializers. Keep ownership enforcement when integrated; do not accept an id as authority.
- [ ] Add optional fields to creation input types so templates/sample products and older callers can omit them. Normalize absent fields at the data boundary rather than scattering defaults in cards.
- [ ] Add regressions for null/defaults, malformed types, whitespace, length boundaries, invalid price pairs and partial updates. Coordinate mutation validation with ownership so reading effective values cannot expose foreign products.

Schema rollout requires explicit authorization and a documented backup/rollback approach for the target environment. Inspect current Prisma tooling before choosing an approved application command; do not copy historical `db push` commands into a live database blindly. Client generation alone does not apply a schema.

### 2. Make merchandising editable

Files: `src/components/builder/ProductManager.tsx`, `src/hooks/useProducts.ts`, relevant component/hook tests.

- [ ] Add labeled Shadcn category/compare-at inputs and a featured control, with validation and inline errors. Verify mobile settings geometry and keyboard operation.
- [ ] The current manager/hook primarily add and remove products. Add a focused edit action and typed `updateProduct` operation so existing products can be merchandised; reuse the form instead of forcing deletion/recreation.
- [ ] Update local products only on confirmed server success; retain entered values on failure. Prevent double submissions and stale prior-wallet responses from changing the current catalog.
- [ ] Preserve sample product creation/removal and the existing stock/asset fields. Announce that product changes are live rather than suggesting Publish gates them.

### 3. Define collection rules and settings

Files: `src/types/store.ts`, `src/lib/storeContent.ts`, new `src/lib/productCollections.ts`, `ProductGridSettings.tsx`, `ComponentRenderer.tsx`, `ProductGridBlock.tsx` and focused tests.

- [ ] Add optional typed grid collection settings: source all/featured/category, category text, sort default/price ascending/price descending/name/newest, and an optional limit. Proposed valid explicit limit: integer 1–48; absence means no new cap.
- [ ] Supply `createdAt` as a read-only ISO timestamp in the product DTO if newest is included. Reject invalid stored dates safely and define a stable id tie-breaker for equal timestamps. Keep legacy default order unchanged.
- [ ] Centralize a pure selection pipeline: source filter, existing grid search, chosen sort, then limit. Do not mutate the products array. Preserve name-only grid search unless expanding it is separately accepted; the results-page name/description search already differs.
- [ ] Validate/normalize new block properties in shared content rules. Old snapshots with no settings retain current defaults; malformed persisted settings use safe fallbacks.
- [ ] Category choices come from this store's products. Preserve a saved missing category and show an understandable empty result; do not silently switch to all products. Hide/show search without retaining a hidden active query, as today.
- [ ] Keep Product Row's all/picked/limit rules intact and avoid changing the generated results page's URL contract in this slice. Sharing a pure sort helper is acceptable if existing behavior stays covered.

### 4. Upgrade the shared card

Files: `src/components/builder/ProductCard.tsx`, grid/row/results tests and new card tests.

- [ ] Display compare-at pricing and a text deal badge only for valid discounted products, in the same asset as the current price. Use readable “Was”/“Now” labels in the accessible text; do not convey a deal through color alone.
- [ ] Decide badge rounding before implementation. Prefer a simple “Sale” badge for this slice to avoid implying a precisely rounded percentage from display-price Floats.
- [ ] Keep existing price precision, stock wording, description clamping, images and focus behavior. Guard invalid legacy compare-at values at render time as well as validating writes.
- [ ] Apply the shared card change once so grid, row and results stay consistent. Reconcile any effect classes with the accepted rich-UI implementation instead of creating another motion system.

### 5. Browser evidence and documentation

Files: new `tests/e2e/merchandising.spec.ts`, relevant template/row/a11y specs, `docs/testing.md`, `docs/git-strategy.md`.

- [ ] Create and edit a categorized/featured/sale product; reload and assert persistence. Confirm clear/reset and error recovery.
- [ ] Verify featured/category source, sort and cap combinations using known products, including empty collections, equal sort keys and multiple asset codes. Existing numeric amount sorting remains nominal; do not imply currency conversion across assets.
- [ ] Save grid settings without publishing: the draft preview changes while the published grid settings stay unchanged. Publish, then verify them live. Separately verify live product price/category edits affect public products immediately.
- [ ] Exercise grid, row and generated results sale display; preserve picked ordering and sample cleanup. Check desktop/mobile overflow and light/dark accessibility with no new exceptions.
- [ ] Document passing example: a featured-only grid excludes an unfeatured product after its live product update. Document rejected case: a compare-at amount at/below the selling price cannot be saved. Add assertions for rejection without intentionally breaking the suite.

## Completion and verification

Run focused unit/API/component tests and TypeScript, then the full `npm run test:ui` gate before a UI commit after scoped build/test-database authorization. Record actual results; this planning task executes none of those checks. Inspect existing lint availability and report limitations accurately.

Acceptance: existing stores/templates render unchanged until configured; new fields round-trip; existing products are editable; collection settings follow draft/publish boundaries; products retain live-data semantics; all three shared-card surfaces agree; ownership protections, sample cleanup, accessibility and mobile geometry pass. Mark only this Phase 13 slice complete. Category navigation, promo tiles, shared footer, store identity and payments remain separate work.
