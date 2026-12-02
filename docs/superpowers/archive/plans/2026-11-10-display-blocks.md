# Display Blocks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add eight blocks that store owners can drop on a page and that need no new data: Button, Divider/spacer, Feature strip, FAQ, Testimonials, Notice banner, Image gallery and Footer.

**Architecture:** Each block follows one recipe (below) through types, validation, a renderer, a settings editor and a library entry. A shared item-list editor, built first, edits the lists in Feature strip, FAQ, Testimonials, Gallery and Footer.

**Tech Stack:** Next.js 14, TypeScript (strict, no `any`), Tailwind, shadcn/Radix UI, dnd-kit, lucide-react, Jest + Testing Library, Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-11-10-builder-layout-and-components-design.md`, Part 2. Depends on the wide builder layout plan (`2026-11-10-wide-builder-layout.md`): its library registry (`src/lib/componentLibrary.ts`), its settings files (`src/components/builder/settings/`) and its `BlockSettings` delegation.

## Global Constraints

- Branch `feature/display-blocks` from `develop` after the layout plan has merged. Conventional commits (`feat:`, `test:`, `docs:`). One commit per task; the pre-commit `npm run test:ui` runs, no bypass.
- Strict TypeScript, no `any`. Tailwind literals. shadcn primitives. Icons from `lucide-react`.
- Owner text is rendered only as React text. Every link goes through `resolveLink` (page of the store, or an outside address through `safeHref`); every image address through `safeImageSrc` at validation and again at render. A link or image that fails these renders nothing, never a broken element.
- No database change. New block types are additive: no existing block's stored shape changes, and existing stores load unchanged.
- Limits are enforced on the server in `validateContent` and in the settings UI (add buttons disable at the limit).
- Item ids are unique within a block (generated with `crypto.randomUUID()`); validation rejects duplicates.
- Every block has unit tests for validation, its renderer and its settings, and a browser test for add, edit, publish and view. Screenshots are never committed. Docs never name any outside website or product.

## The block recipe

Every block below is done by the same eight edits. Tasks refer to this list; each task's own text gives the values.

1. `src/types/store.ts`: add the type literal to `ComponentType`, the props interface, and the `StoreComponent` union member.
2. `src/lib/storeContent.ts`: add the literal to `BLOCK_TYPES`; limits as exported constants; a case in `createComponent` (defaults), `normalizeBase` (repair missing or wrong fields to defaults, drop unknown item fields) and `checkBlocks` (reject too-long text, too many items, unsafe link or image, duplicate item ids, an invalid choice read from the raw props). Messages follow the existing pattern `<where>: <block> <field> is too long` (for example `layout: faq answer is too long`), `<where>: <block> has more than <N> items`, `<where>: <block> <field> is unsafe`, `<where>: block "<id>" has an invalid <field>` and `<where>: duplicate item id "<id>"`; tests pin the exact strings the implementer chooses.
3. `src/components/builder/<Name>Block.tsx`: the renderer, plus a `case` in `ComponentRenderer`. It renders nothing visible when it has no usable content on the storefront (`interactive` true); on the canvas (`interactive` false) an empty block shows a short placeholder so it can still be selected.
4. `src/components/builder/settings/<Name>Settings.tsx`: the Content-tab fields, plus a `case` in `BlockSettings`.
5. `src/lib/componentLibrary.ts`: a `LIBRARY` entry (name, `Add <name>` label, one-line description, group, keywords, lucide icon).
6. `src/components/builder/Canvas.tsx`: an entry in `BLOCK_NAMES` (the lower-case name used in "Edit <name> block").
7. Unit tests, each pinning exact values: `storeContent.test.ts` (defaults, normalize repairs, each rejection message), a renderer test, a settings test, `componentLibrary.test.ts` (entry exists, group, label).
8. `tests/e2e/display-blocks.spec.ts`: add from the library, edit, publish, open the public page and see the block.

## Review Focus

- **Unsafe input never renders.** A `javascript:` link, a `data:` image or an over-long address in any new block is refused by the server with a message the builder shows, and a stored draft that skipped validation still renders no link or image for it.
- **Lists stay stable.** Reordering or removing an item keeps the other items' text and ids; typing in an item keeps focus; the add button disables at the limit; a draft saved with one item over the limit is rejected.
- **Empty is safe.** A block with no label, no items or no usable link renders nothing on the storefront (no empty box, no dead button) and a placeholder on the canvas.
- **Accessible by default.** FAQ answers open and close by keyboard and are announced as expanded or collapsed; the decorative divider is hidden from screen readers; every new block passes the axe scans in both themes; the notice tones meet 4.5:1.
- **Dismissal is scoped.** Dismissing one notice banner does not hide another, does not hide the same banner in another store, and does not persist after the browser session ends.

---

### Task 1: The shared item-list editor

**Files:**
- Create: `src/components/builder/settings/ItemListEditor.tsx`
- Test: `src/components/builder/__tests__/ItemListEditor.test.tsx`

**Interfaces:**
- Produces: `ItemListEditor<T extends { id: string }>(props: { label: string; items: T[]; max: number; addLabel: string; createItem: () => T; itemName: (item: T, index: number) => string; onChange: (items: T[]) => void; renderItem: (item: T, update: (patch: Partial<T>) => void, index: number) => React.ReactNode }): JSX.Element`. It renders a heading (`label`), a sortable list (built on `SortableList`, vertical, with the drag handle named "Drag to reorder <name>" and the keyboard reordering `SortableList` already provides), a "Remove <name>" button per item and an add button named `addLabel` that is disabled at `max` with the text "Limit of <max> reached".

- [ ] **Step 1: Write the failing tests:** `renders each item through renderItem in order`; `add appends createItem() and calls onChange`; `add is disabled at max and shows the limit text`; `remove drops only that item and keeps the others' ids`; `editing through update patches only that item`; `reordering by keyboard calls onChange with the new order and the same item objects`; `each control has a unique accessible name built from itemName`; `typing in an item's field keeps focus when the parent re-renders with the patched item` (Review Focus 2).
- [ ] **Step 2: Run to see them fail.** `npx jest src/components/builder/__tests__/ItemListEditor.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the component; no new dependency.
- [ ] **Step 4: Run to see them pass.** Same command; then `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat: add a shared item-list editor for block settings`.

### Task 2: Button and Divider/spacer

**Files:** per the recipe, for `BUTTON` and `DIVIDER`: `ButtonBlock.tsx`, `DividerBlock.tsx`, `settings/ButtonSettings.tsx`, `settings/DividerSettings.tsx`, plus the shared recipe files; tests as listed in the recipe.

**Interfaces:**
- Produces: `ButtonProps { label: string; link: LinkTarget | null; style: 'solid' | 'outline'; size: 'sm' | 'md' | 'lg'; align: 'left' | 'center' | 'right' }`, defaults `{ label: 'Shop now', link: null, style: 'solid', size: 'md', align: 'center' }`. `DividerProps { kind: 'line' | 'space'; height: 'sm' | 'md' | 'lg' }`, defaults `{ kind: 'line', height: 'md' }`. Library: Button in group `banners` (keywords `cta`, `link`), Divider in `page` (keywords `spacer`, `line`, `gap`). `BLOCK_NAMES`: `button`, `divider`. Constants: label at most `MAX_LABEL`.

- [ ] **Step 1: Write the failing tests** (recipe items 7): defaults above; `normalizeComponents repairs an unknown style, size, align, kind or height to the default`; `validateContent rejects a label over MAX_LABEL ("button label is too long"), an unsafe address link ("button link has an unsafe URL") and an unknown style/kind/height ("block "<id>" has an invalid <field>")`; `ButtonBlock renders a link with the label for a page target and an anchor with rel="noopener noreferrer" for an outside address; renders nothing without a label or a resolvable link; the outline style and the size and alignment classes are literal`; `on the canvas (interactive false) it renders a span, never navigating`; `DividerBlock line renders an hr hidden from screen readers (aria-hidden) and space renders a block of the chosen height with no text`; settings tests for each field.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/storeContent.test.ts src/components/builder`. Expected: FAIL.
- [ ] **Step 3: Implement** the recipe for both blocks. The button reuses the hero's link resolution and the `LinkPicker` in its settings.
- [ ] **Step 4: Write the browser test** `tests/e2e/display-blocks.spec.ts`: `a button and a divider can be added, edited, published and seen` (desktop and phone): add Button, set label and a page link, add Divider, publish, open `/store/{key}` and assert the link target, the `hr` with `aria-hidden`, and (phone) no horizontal overflow.
- [ ] **Step 5: Run everything.** `npx tsc --noEmit && npm run test:ci && npm run test:e2e`. Expected: all pass.
- [ ] **Step 6: Commit** `feat: add Button and Divider blocks`.

### Task 3: Feature strip, FAQ and Testimonials

**Files:** per the recipe for `FEATURE_STRIP`, `FAQ`, `TESTIMONIALS`: renderers `FeatureStripBlock.tsx`, `FaqBlock.tsx`, `TestimonialsBlock.tsx`; settings files using `ItemListEditor`; recipe files.

**Interfaces:**
- Consumes: `ItemListEditor` (Task 1).
- Produces:
  - `FeatureIcon = 'truck' | 'rotate-ccw' | 'shield-check' | 'headset' | 'gift' | 'leaf' | 'star' | 'tag'`; `FeatureItem { id: string; icon: FeatureIcon; title: string; text: string }`; `FeatureStripProps { items: FeatureItem[] }`; `MAX_FEATURES = 6`; `MAX_FEATURE_TEXT = 160`; title at most `MAX_LABEL`. Defaults: three items (truck "Fast delivery", rotate-ccw "Easy returns", shield-check "Secure payments") with short placeholder text. Library: `content`, keywords `delivery`, `returns`, `benefits`.
  - `FaqItem { id; question: string; answer: string }`; `FaqProps { heading: string; items: FaqItem[] }`; `MAX_FAQ = 12`; question at most `MAX_TITLE`; `MAX_ANSWER = 1000`. Defaults: heading "Frequently asked questions" and two example items. Library: `content`, keywords `questions`, `help`.
  - `TestimonialItem { id; quote: string; name: string; place: string }`; `TestimonialsProps { heading: string; items: TestimonialItem[] }`; `MAX_TESTIMONIALS = 6`; `MAX_QUOTE = 400`; name and place at most `MAX_LABEL`. Defaults: heading "What customers say" and two example items. Library: `content`, keywords `reviews`, `quotes`.
- Rendering: FAQ uses native `<details>/<summary>` (works without JavaScript, by keyboard, announced as expanded/collapsed), text only. Feature strip and testimonials are CSS grids that wrap at narrow widths; testimonial quotes are `<blockquote>` with the name and place in a `<footer>`-style line.

- [ ] **Step 1: Write the failing tests** (recipe 7, per block): defaults above; `normalizeComponents repairs a missing items list to [], an unknown icon to 'star', drops items without an id and unknown fields`; `validateContent rejects more than MAX_* items ("<block> has more than 6 items"), duplicate item ids, over-long text (exact per-field messages), and a non-array items`; renderer tests: `feature strip renders each title and text with its icon hidden from screen readers; with no items renders nothing on the storefront`; `FAQ renders one details per item, answers closed by default, summary text is the question; the heading only when set`; `testimonials render blockquotes with name and place`; every owner string appears as text (a `<b>` in a quote stays literal); settings tests: `the list editors add, remove, reorder and edit; add disables at the limit`.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/storeContent.test.ts src/components/builder`. Expected: FAIL.
- [ ] **Step 3: Implement** the recipe for the three blocks.
- [ ] **Step 4: Write the browser tests** in `display-blocks.spec.ts`: `a feature strip, an FAQ and testimonials can be added, edited, published and seen`; `FAQ answers open and close with the keyboard (Enter and Space on the summary) and the open state is exposed`; `an item added past the limit is impossible in the UI and rejected by the API (POST a draft with 13 FAQ items and expect 400)`; `reordering FAQ items changes the order on the public page`; `axe: a store with all three blocks has no violations in light and dark` (extend the scan helper in `a11y.spec.ts` with one new case; add no known exceptions).
- [ ] **Step 5: Run everything.** `npx tsc --noEmit && npm run test:ci && npm run test:e2e`. Expected: all pass.
- [ ] **Step 6: Commit** `feat: add Feature strip, FAQ and Testimonials blocks`.

### Task 4: Notice banner

**Files:** per the recipe for `NOTICE_BANNER`: `NoticeBannerBlock.tsx` (a client component), `settings/NoticeBannerSettings.tsx`, recipe files.

**Interfaces:**
- Produces: `NoticeTone = 'info' | 'promo' | 'alert'`; `NoticeBannerProps { text: string; link: LinkTarget | null; linkLabel: string; tone: NoticeTone; dismissible: boolean }`; defaults `{ text: 'Free delivery on orders over 50 XLM', link: null, linkLabel: '', tone: 'promo', dismissible: true }`; text at most `MAX_SUBTITLE`, `linkLabel` at most `MAX_LABEL`. Tone colour pairs are fixed constants (background, text) each with contrast of at least 4.5:1, asserted by a unit test with `contrastRatio`. Library: `banners`, keywords `announcement`, `sale`, `promo`. `NoticeBannerBlock({ text, link, linkLabel, tone, dismissible, storeKey, blockId, pages, basePath, interactive })`: the dismissal is remembered in `sessionStorage` under the key `sorocart-notice-dismissed:<storeKey>:<blockId>` (reads and writes wrapped in try/catch; a failure just means it shows again). `ComponentRenderer` passes `storeKey={publicKey}` and `blockId={component.id}`.

- [ ] **Step 1: Write the failing tests:** defaults; normalize repairs an unknown tone to `promo` and a non-boolean `dismissible` to `true`; `validateContent` rejects over-long text/linkLabel and an unsafe link; `each tone's colour pair is at least 4.5:1`; renderer: `shows the text and, when it has a label and a safe link, a link`; `without text renders nothing on the storefront`; `a dismiss button named "Dismiss notice" appears only when dismissible, hides the banner and stores the key`; `a stored dismissal for the same store and block hides it on mount`; `a dismissal for another block id or another store key does not hide it` (Review Focus 5); `throwing sessionStorage still dismisses for the page`; `on the canvas (interactive false) the dismiss button is not offered and the banner is always shown`.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/storeContent.test.ts src/components/builder`. Expected: FAIL.
- [ ] **Step 3: Implement** the recipe. Start visible on the server and first client render, then hide after mount if a dismissal is stored (avoids a hydration mismatch).
- [ ] **Step 4: Write the browser tests:** `a notice banner can be added, edited, published and dismissed; it returns in a new browser context`; `two banners on one page dismiss independently` (seed a draft with two); `axe: each tone has no violations in light and dark`.
- [ ] **Step 5: Run everything.** `npx tsc --noEmit && npm run test:ci && npm run test:e2e`. Expected: all pass.
- [ ] **Step 6: Commit** `feat: add the Notice banner block`.

### Task 5: Image gallery and Footer

**Files:** per the recipe for `GALLERY` and `FOOTER`: `GalleryBlock.tsx`, `FooterBlock.tsx`, `settings/GallerySettings.tsx`, `settings/FooterSettings.tsx`, recipe files.

**Interfaces:**
- Consumes: `ItemListEditor` (Task 1); `ImageBlock`'s failure fallback pattern; `safeImageSrc`; `resolveLink`.
- Produces:
  - `GalleryImage { id; imageUrl: string; alt: string }`; `GalleryProps { heading: string; images: GalleryImage[]; columns: 2 | 3 | 4 }`; `MAX_GALLERY = 12`; address at most `MAX_URL`, alt at most `MAX_ALT`. Defaults: heading '', no images, `columns: 3`. Library: `media`, keywords `photos`, `pictures`, `grid`.
  - `FooterLink { id; label: string; target: LinkTarget }`; `FooterColumn { id; heading: string; links: FooterLink[] }`; `FooterProps { columns: FooterColumn[]; copyright: string; backToTop: boolean }`; `MAX_FOOTER_COLUMNS = 4`, `MAX_FOOTER_LINKS = 6`, copyright at most `MAX_SUBTITLE`; defaults two example columns ("Shop", "Help"), `copyright: ''`, `backToTop: true`. Library: `page`, keywords `links`, `bottom`, `copyright`. Block names: `gallery`, `footer`.
- Rendering: the gallery is a responsive grid of images with `loading="lazy"`; an image whose address is unsafe is skipped; one that fails to load shows its alt text in a box (the Image block's fallback). The footer renders columns of links (unlabelled links and unresolvable targets are skipped), the copyright text, and a "Back to top" link (`href="#"` replaced by a button that scrolls to the top, keyboard operable). The existing small "Powered by SoroCart" line in the storefront view stays beneath it.

- [ ] **Step 1: Write the failing tests:** defaults; normalize repairs (columns to 3, drops images or links without an id); `validateContent` rejects an unsafe image address ("gallery image address is unsafe"), more than 12 images, more than 4 columns or 6 links per column, duplicate ids (including a column and a link sharing an id across the block), and an unsafe footer link; renderer tests for skip, fallback and empty cases (`gallery with no usable image renders nothing; footer with no links, copyright or columns renders nothing on the storefront`); the back-to-top control is a button and scrolls to the top; settings tests including the nested editor (a footer column's links edited through a second `ItemListEditor`).
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/storeContent.test.ts src/components/builder`. Expected: FAIL.
- [ ] **Step 3: Implement** the recipe for both blocks.
- [ ] **Step 4: Write the browser tests** (image requests mocked with `page.route('https://images.test/**', ...)` registered before navigation, as in `images.spec.ts`): `a gallery shows its images, skips a broken one's image and shows its alt text`; `a footer's links navigate and Back to top scrolls to the top`; `an unsafe gallery address is refused by the server and the draft is unchanged`; `axe: gallery and footer have no violations in light and dark`.
- [ ] **Step 5: Run everything and look.** `npx tsc --noEmit && npm run test:ci && npm run test:e2e`; then review shots of a page using all eight blocks at desktop and phone width (never committed); fix visible problems (clipping, overflow).
- [ ] **Step 6: Update docs:** mark the eight blocks in `docs/git-strategy.md` Phase 13 (`feature/display-blocks`), and add the blocks to the testing doc's spec list. Commit `feat: add Image gallery and Footer blocks, and document the display blocks`.

### Task 6: The library at scale and Notice banner accessibility

**Goal:** keep a 13 to 17 entry library usable in the 70vh left pane, and fix two accessibility notes on the Notice banner.

**Files:** `src/components/builder/ComponentPalette.tsx`, `src/components/builder/NoticeBannerBlock.tsx`, their unit tests, `tests/e2e/sidebar.spec.ts`, `tests/e2e/display-blocks.spec.ts`, `tests/e2e/a11y.spec.ts`.

- [ ] The search section is `sticky top-0` with an opaque card background inside the pane's own scroll, so it stays visible while the list scrolls.
- [ ] Each group `h4` holds a `button` (`aria-expanded`, `aria-controls`) that toggles the group's list; expanded by default, local state, not persisted; the heading text shows the count, for example "Media (2)".
- [ ] A collapsed group renders no Add buttons or grips, so they cannot be tabbed to. While a search is active matching groups show expanded, the toggles are disabled, and clearing the search restores the earlier collapsed state.
- [ ] Accessible names, the "Add Component" `h3`, the status line and the drag exports are unchanged.
- [ ] A banner is a plain element with `data-notice`, not a `region` landmark; tests locate it by that attribute.
- [ ] Dismissing moves focus to the next focusable element after the banner, else the nearest preceding one, never `body` (unit and browser test).
- [ ] The mount effect sets `data-dismissal-checked="true"` after reading storage (also when the read fails); the "still visible after reload" browser assertions wait for it first.
- [ ] Browser tests at 1280x800: the pane scrolls the library while the search field stays at its top; collapse hides Add buttons; search expands matching groups; Tab skips a collapsed group. Review shots are looked at, never committed.
- [ ] Commit `feat: keep the library usable at scale and make Notice banners landmark-free with managed focus`.

---

## Out of scope

The promo card rail and the product row (their own plan), the newsletter (its own plan), a store-wide footer or notice bar, image uploads, and using the new blocks in the Marketplace template.
