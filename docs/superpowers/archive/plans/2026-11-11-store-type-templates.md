# Store-Type Templates and Starter Media Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the two-item template list with a collection (Retail, Clothing, Cosmetics, Sports, a rebuilt Marketplace, Blank) chosen from a filterable card grid, with original bundled placeholder pictures and optional, removable sample products.

**Architecture:** A template stays pure data (`StoreTemplate` in `src/lib/templates.ts`) built from small block helpers; the new fields are a category, a thumbnail path and sample products. Placeholder art is original SVG produced by a pure generator (`src/lib/starterMediaArt.ts`), committed under `public/media/`, and referenced through one catalogue (`src/lib/starterMedia.ts`). The shared safe-image rule is widened for exactly that folder. The picker becomes a card grid with chips; samples are created after the layout is applied, through the existing products hook.

**Tech Stack:** Next.js 14, TypeScript (strict, no `any`), Tailwind, shadcn/Radix UI, Jest + Testing Library, Playwright + axe.

**Spec:** `docs/superpowers/archive/specs/2026-11-11-store-type-templates-design.md` (including its "Calls the writer made"). Depends on the block plans already built (hero, product row, promo rail, feature strip, testimonials, FAQ, newsletter, footer, notice banner, gallery).

## Global Constraints

- Branch `feature/store-type-templates`, stacked on `docs/phase-14-richer-ui` (which carries the unmerged block branches). Conventional commits. One commit per task; the pre-commit `npm run test:ui` runs, no `SKIP_UI_CHECK`.
- Strict TypeScript, no `any`. Tailwind literals. shadcn primitives. Owner text only as React text.
- No database change. No change to the products API. Existing stores are untouched; applying a template over content keeps today's confirm-first rule and replaces theme, pages, blocks and navigation wholesale.
- Template ids: `'marketplace' | 'retail' | 'clothing' | 'cosmetics' | 'sports' | 'blank'`. `DEFAULT_TEMPLATE_ID` stays `'marketplace'`. Categories: `'general' | 'fashion' | 'beauty' | 'sports'` (chips: All, General, Fashion, Beauty, Sports; Blank has no category and shows only under All).
- Sample products: names start with `Sample: ` (`SAMPLE_PREFIX`), description says it is a sample, price asset `XLM`, about 8 per template; added only when the box is ticked and the store has no products.
- Bundled pictures: same-origin paths under `/media/` only; each file at most 15 000 bytes; original artwork; folder README states that. Text over a picture keeps 4.5:1 through `readableTextOn` or a plain background strip.
- Every template's draft passes `validateContent` and builds with fresh ids each call. Every user-visible change has a browser test; screenshots are never committed. Docs never name any outside website or product.

## Review Focus

- **Hostile image paths.** `/media/../x`, `/media/%2e%2e/x`, `//evil.test/media/a.svg`, `/mediax/a.svg`, `/media/a.svg?x`, `/media\a.svg` and an over-long path are refused by `safeImageSrc`; only `/media/` plus safe path segments ending in `.svg` pass; `javascript:` and `data:` still fail.
- **Samples never duplicate or hide.** The checkbox is absent while products are loading, absent when products exist, and a double click on Apply creates the samples once; a failing create still applies the template and says so.
- **Remove samples is narrow.** The button deletes only products whose name starts with `Sample: `, never an owner product named otherwise (including `sample:` lower-case and `Sampler`), asks first, and disappears when none remain.
- **Picker access.** Chips are a labelled group of toggle buttons; the visible count is announced after a chip changes the list; the grid has no sideways page scroll at 375 px; keyboard order follows the visual order; the default choice is still Marketplace.
- **Every template renders.** Each one applies on an empty store, publishes, shows its hero and pictures (no broken images, no failed requests to `/media/`), passes axe in light and dark, and never scrolls sideways at 375 and 1280 px.

---

### Task 1: Allow the bundled media folder

**Files:**
- Modify: `src/lib/storeContent.ts` (`safeImageSrc`, new `isBundledMediaPath`)
- Test: `src/lib/__tests__/storeContent.test.ts`

**Interfaces:**
- Produces: `isBundledMediaPath(src: string): boolean` (true only for `/media/` followed by one or more segments of `[a-z0-9-]` joined by `/`, ending in `.svg`, at most `MAX_URL` long). `safeImageSrc(src)` returns `src` for such a path and keeps its current behaviour for everything else. Block validation (`image address is unsafe` messages) and render-time checks already call `safeImageSrc`, so they accept the folder with no further change.

- [ ] **Step 1: Write the failing tests:** `accepts /media/clothing/hero.svg`; one test per hostile path in Review Focus 1, each expecting `null`; `still refuses javascript: and data: addresses`; `a Gallery, Hero and Promo card with a bundled path validate`; `a bundled path longer than MAX_URL is refused`.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/storeContent.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `isBundledMediaPath` and call it first in `safeImageSrc`. Do not touch `safeHref` (links must not gain relative paths).
- [ ] **Step 4: Run to see them pass.** Same command; then `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat: allow the bundled media folder as an image address`.

### Task 2: Starter media art and catalogue

**Files:**
- Create: `src/lib/starterMediaArt.ts`, `src/lib/starterMedia.ts`, `scripts/generate-starter-media.mjs` (or another runner of the implementer's choice; no heavy new dependency), `public/media/README.md`, generated `public/media/<templateId>/*.svg` for `marketplace`, `retail`, `clothing`, `cosmetics`, `sports`
- Modify: `package.json` (script `media:generate`)
- Test: `src/lib/__tests__/starterMedia.test.ts`

**Interfaces:**
- Produces: `renderStarterMedia(): Record<string, string>` (file path under `public/` to SVG text; pure and deterministic). `STARTER_MEDIA: Record<Exclude<TemplateId, 'blank'>, { hero: string; promos: readonly string[]; products: readonly string[]; thumb: string }>` of `/media/...` paths; per template: 1 hero, 4 promos, 8 products, 1 thumbnail. `type TemplateId` is exported from `src/lib/starterMedia.ts` (Task 3 reuses it).
- Art: soft colour fields with simple shapes and icons (a garment for Clothing, a bottle for Cosmetics, a ball for Sports, a bag/box for Retail and Marketplace), tinted from a palette per template. Pictures carry no text (so they never fail contrast).

- [ ] **Step 1: Write the failing tests:** `every path in STARTER_MEDIA is produced by renderStarterMedia`; `every committed file under public/media equals the generator output` (drift guard); `every file is valid SVG (starts with <svg, has a viewBox, no <script>, no external href, no on* attributes)`; `every file is at most 15000 bytes`; `every path passes isBundledMediaPath`; `each template has 1 hero, 4 promos, 8 products and a thumbnail`.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/starterMedia.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the art functions and the catalogue; run `npm run media:generate` to write the files; write `public/media/README.md` (original artwork, generated by the script, how to regenerate).
- [ ] **Step 4: Run to see them pass.** Same command; then `npx tsc --noEmit`. Open three generated files (one per kind) with the Read tool or a browser to confirm they look like tasteful placeholders; report what you saw. (Tasks that show them in the app add browser tests; this task has no user-visible UI, so it adds no browser test.)
- [ ] **Step 5: Commit** `feat: add original starter media and its catalogue`.

### Task 3: Template model and the card-grid picker

**Files:**
- Modify: `src/lib/templates.ts`, `src/components/builder/TemplatePicker.tsx`, `src/components/builder/StartingPoint.tsx`, `src/app/page.tsx` (call sites only)
- Test: `src/lib/__tests__/templates.test.ts`, `src/components/builder/__tests__/TemplatePicker.test.tsx`, `src/components/builder/__tests__/StartingPoint.test.tsx`, `tests/e2e/templates.spec.ts`

**Interfaces:**
- Produces: `StoreTemplate` gains `category: TemplateCategory | null`, `thumbnail: string | null`, `sampleProducts: readonly SampleProduct[]` (empty for now). `TemplateCategory`, `SampleProduct = Omit<ProductDTO, 'id'>`, `SAMPLE_PREFIX = 'Sample: '`, `isSampleProduct(p: { name: string }): boolean`. `TemplatePicker` props become `{ onApply: (draft: StoreDraft, options: { withSamples: boolean }) => void; canAddSamples?: boolean; disabled?; applyLabel?; secondaryAction?; className? }`; `StartingPoint` forwards `canAddSamples` and the two-argument `onApply`. Markup: a labelled `role="group"` of chips (`aria-pressed`), a result count in a `role="status"`, native radio inputs inside cards (keep arrow-key behaviour), the thumbnail as a decorative `<img alt="">`, and the checkbox "Add sample products" (ticked by default) rendered only when `canAddSamples` is true and the chosen template has samples. `page.tsx` passes the options through but does not yet create products (Task 4).
- Consumes: `TemplateId` from Task 2.

- [ ] **Step 1: Write the failing tests:** unit `STORE_TEMPLATES ids are unique and DEFAULT_TEMPLATE_ID exists`; `isSampleProduct is true for "Sample: Shirt" only (not "sample: x", "Sampler", "My Sample: x")`; picker `shows all templates under All; a chip narrows the list and the status announces "2 templates"`; `chips are toggle buttons in a labelled group and exactly one is pressed`; `Marketplace is chosen by default and Apply passes its draft and {withSamples: false} when the box is absent`; `the sample checkbox is hidden when canAddSamples is false and ticked by default when true`; `unticking passes withSamples: false`; `arrow keys move between cards`; StartingPoint tests updated honestly. Browser: update `templates.spec.ts` for the new picker markup (chips filter, count, apply still works, replace dialog still asks first).
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/templates.test.ts src/components/builder`. Expected: FAIL.
- [ ] **Step 3: Implement** the model changes (existing two templates get `category: 'general'`/`null`, `thumbnail` from `STARTER_MEDIA` for marketplace, `null` for blank) and the picker.
- [ ] **Step 4: Run to see them pass.** Same command; `npx tsc --noEmit`; `npx playwright test templates a11y`. Take a review shot of the picker at 1280 and 375 px, open it, fix visible problems; never commit it.
- [ ] **Step 5: Commit** `feat: show templates as a filterable card grid`.

### Task 4: Sample products and Remove sample products

**Files:**
- Modify: `src/app/page.tsx` (`applyTemplate`), `src/components/builder/ProductManager.tsx`, `src/lib/templates.ts` (a shared `sampleProductsFor(id)` helper only; template data arrives in later tasks)
- Test: `src/app/__tests__/page.test.tsx`, `src/components/builder/__tests__/ProductManager.test.tsx`, `tests/e2e/template-samples.spec.ts`

**Interfaces:**
- Consumes: `useProducts().addProduct(input: Omit<ProductDTO,'id'>): Promise<void>` and `removeProduct(id)`; `isSampleProduct`; Task 3's `onApply(draft, {withSamples})`.
- Produces: `page.tsx`: `canAddSamples = draftReady && !productsHook.isLoading && productsHook.products.length === 0`; `applyTemplate(draft, {withSamples})` first saves the draft (existing behaviour), then, if `withSamples && canAddSamples`, creates the template's samples one after another (guard against a second call while running with a ref), then toasts "Added N sample products", or "Template applied, but some sample products could not be added" on any failure. `ProductManager` shows "Remove sample products" while `products.some(isSampleProduct)`; it opens an `AlertDialog` ("Remove N sample products?"), deletes only sample products, toasts the count, and returns focus to the products heading.

- [ ] **Step 1: Write the failing tests:** page `with samples ticked and no products, addProduct is called once per sample in order`; `not called when unticked`; `not called when products exist or are loading`; `a rejecting addProduct still applies the template and shows the failure toast`; `a second Apply while creating adds nothing more`; ProductManager `the button appears only with sample products`; `confirming removes exactly the "Sample: " products and keeps others, including "sample: x" and "Sampler"`; `cancel removes nothing`. These unit tests inject sample data through the template argument, since no template carries samples yet; the end-to-end "tick the box and the samples appear" flow is asserted in Task 6's browser test. This task's own browser test (`template-samples.spec.ts`) is `the Remove sample products button deletes only "Sample: " products and keeps the owner's`, using products created through the products API.
- [ ] **Step 2: Run to see them fail.** `npx jest src/app src/components/builder/__tests__/ProductManager.test.tsx`; `npx playwright test template-samples`. Expected: FAIL.
- [ ] **Step 3: Implement** both pieces.
- [ ] **Step 4: Run to see them pass.** Same commands; `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat: add optional sample products and a way to remove them`.

### Task 5: Rebuild the Marketplace on the new blocks

**Files:**
- Modify: `src/lib/templates.ts`
- Test: `src/lib/__tests__/templates.test.ts`, `tests/e2e/templates.spec.ts`, `tests/e2e/template-collection.spec.ts` (create)

**Interfaces:**
- Produces: `buildMarketplace` keeps the navy/grey theme, the Deals and Contact pages, the header-with-search navigation and the `'marketplace'` id; Home becomes: hero with the Deals button (hero image from `STARTER_MEDIA.marketplace.hero` if the hero block supports an image, otherwise unchanged), promo rail of four departments (promo pictures), product row "Deals of the day" (all products), the product grid with search, feature strip (delivery, returns, secure payments), newsletter, footer. About stays out (the spec keeps the Marketplace page set). `sampleProducts` gets 8 entries using `STARTER_MEDIA.marketplace.products`. A generic helper `expectTemplateApplies(page, api, templateId)` is created in `tests/e2e/template-collection.spec.ts` with a `TEMPLATES` table `{ id, name, heroTitle }` that later tasks append to.
- Existing assertions about Marketplace Home (`MARKETPLACE_HERO` text, page chips `['Deals', 'Contact']`) must keep passing unchanged; if the hero title changes, change it in one place and update the spec constant honestly.

- [ ] **Step 1: Write the failing tests:** unit `marketplace validates, builds twice with disjoint ids, uses only existing block types, and every link target resolves to a page that exists`; `its images are all bundled paths and exist in STARTER_MEDIA`; `it has 8 sample products, all named "Sample: …" with XLM prices > 0`; browser (collection spec, Marketplace row): `applies on an empty store, publishes, the public Home shows the hero and the promo rail, no sideways scroll at 375 and 1280, axe clean in light and dark, and no failed /media/ requests`.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/templates.test.ts`; `npx playwright test template-collection templates`. Expected: FAIL.
- [ ] **Step 3: Implement** the rebuild using the existing small builders (`hero`, `grid`) plus new ones for the other blocks; read each block's props type in `src/types/store.ts`.
- [ ] **Step 4: Run to see them pass.** Same commands; `npx tsc --noEmit`. Review shot of the published Home at 1280 and 375 px; open and fix visible problems.
- [ ] **Step 5: Commit** `feat: rebuild the Marketplace template on the new blocks`.

### Task 6: Retail and Clothing templates

**Files:**
- Modify: `src/lib/templates.ts` (or split into `src/lib/templates/<id>.ts` files re-exported from `templates.ts` if the file passes about 500 lines; the implementer decides), `tests/e2e/template-collection.spec.ts`
- Test: `src/lib/__tests__/templates.test.ts`

**Interfaces:**
- Produces: `retail` (category `general`) and `clothing` (category `fashion`) templates added to `STORE_TEMPLATES` after Marketplace. Pages Home, Shop (grid with search), About, Contact; navigation header with links to all four. Retail theme: clean neutral, one strong accent, sans-serif; Home: hero with shop button, promo rail of departments, product row of picks, feature strip, newsletter, footer. Clothing theme: warm light background, dark text, a soft or serif heading font that the theme supports; Home: large hero, promo rail of collections, product row of new arrivals, gallery (lookbook), testimonials, newsletter, footer. Each has 8 samples and a thumbnail from `STARTER_MEDIA`. Colours must give 4.5:1 for body text and for button text through `readableTextOn`.

- [ ] **Step 1: Write the failing tests:** per template the same unit checks as Task 5 plus `theme text/background contrast is at least 4.5` (use the project's contrast helper); `a Shop page exists with a product grid`; browser rows appended to the `TEMPLATES` table for both (the generic test from Task 5 runs for them), plus `ticking Add sample products adds 8 products named "Sample: …" and the public product row shows them; unticking adds none` for Retail.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/templates.test.ts`; `npx playwright test template-collection`. Expected: FAIL.
- [ ] **Step 3: Implement** both templates.
- [ ] **Step 4: Run to see them pass.** Same commands; `npx tsc --noEmit`. Review shots (both at 1280 and 375); fix visible problems.
- [ ] **Step 5: Commit** `feat: add the Retail and Clothing templates`.

### Task 7: Cosmetics and Sports templates, docs

**Files:**
- Modify: `src/lib/templates.ts` (or its split files), `tests/e2e/template-collection.spec.ts`, `docs/git-strategy.md` (mark `feature/marketplace-template-v2` done; Phase 14 note: templates and a first set of starter media are done by this branch, the rest of media-library (picker, uploads) and the other branches remain proposals), `docs/testing.md` (new specs, the generator and the drift test)
- Test: `src/lib/__tests__/templates.test.ts`

**Interfaces:**
- Produces: `cosmetics` (category `beauty`) and `sports` (category `sports`). Cosmetics: soft pastels, contrast kept at 4.5:1; Home: hero, feature strip (cruelty-free, ingredients, shipping; placeholder wording the owner replaces), product row, testimonials, FAQ, newsletter, footer. Sports: bold primary with an energetic accent and a light page (a dark page is allowed only if every text colour passes 4.5:1); Home: hero, promo rail by sport, product row of best sellers, notice banner for a sale, feature strip, newsletter, footer. 8 samples and a thumbnail each. Pages as in Task 6.

- [ ] **Step 1: Write the failing tests:** the Task 6 unit checks for both; browser rows appended; plus `the picker lists six templates and the Fashion chip shows only Clothing`.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/templates.test.ts`; `npx playwright test template-collection templates`. Expected: FAIL.
- [ ] **Step 3: Implement** both templates and the docs.
- [ ] **Step 4: Run everything.** `npx tsc --noEmit && npm run test:ci && npm run test:e2e`. Expected: all pass. Review shots of all six templates' public Home at 1280 and 375 px; fix visible problems.
- [ ] **Step 5: Commit** `feat: add the Cosmetics and Sports templates, and document the collection`.

---

## Out of scope

Real photographs, image upload, an image picker inside the builder, store name and logo, shadows and hover effects, a template marketplace, user-made templates, and any change to checkout, payments or the products API.
