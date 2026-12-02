# UI Framework and Layout Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the builder's interface onto shadcn/ui (Radix + Tailwind), then let owners size and arrange blocks: width, height, spacing and appearance per block, with drag-and-drop for placing, resizing and reordering. Finally, ship a ready-made Marketplace starter template that owners can begin from.

**Architecture:** Three pull requests, in order. `feature/shadcn-ui` adds the component primitives and swaps the existing hand-written controls onto them with no change to stored data. `feature/layout-controls` adds an optional `layout` object to every block, renders pages on a 12-column grid, and extends the existing `@dnd-kit` canvas so blocks can sit side by side, be resized by dragging, and be dropped in from the palette. A third PR adds starter templates built from those layout controls. No schema change: `layout` lives inside the existing JSON.

**Tech Stack:** Next.js 14, Tailwind 3, shadcn/ui with Radix primitives (new), `class-variance-authority`, `clsx`, `tailwind-merge`, `tailwindcss-animate`, `sonner` (new), `@dnd-kit` (existing), Jest and React Testing Library.

**Spec:** This document's Design section, Phase 11 of `docs/git-strategy.md`, `docs/tech-stack.md` (which already names Shadcn UI) and `AGENTS.md` ("strict adherence to the Shadcn UI design system").

## Design

**Why shadcn/ui.** `AGENTS.md` requires it and `docs/tech-stack.md` lists it, but the repo has no `components.json` and no `src/components/ui`; every control is hand-written Tailwind. shadcn copies component source into the repo, so there is no runtime styling library, and Radix supplies the focus, keyboard and ARIA behaviour the review rounds kept patching by hand.

**Scope of the migration.** Builder chrome moves fully to the primitives. The storefront keeps its look: shoppers see the same colours, spacing and fonts, because the storefront is styled by the owner's runtime theme (inline `style`), not by shadcn tokens. Only its controls (search box, contact form, buttons) change implementation, for focus and keyboard behaviour.

**Layout model.** Every block may carry an optional `layout`. A block without one renders exactly as today.

| Setting | Values | Notes |
|---|---|---|
| `span` | 3, 4, 6, 8, 9, 12 (of 12 columns) | Default 12. On screens below `md` every block is full width. |
| `minHeight` | `auto`, `sm`, `md`, `lg` | Default `auto`. A minimum, so long content never clips. |
| `padding` | `default`, `none`, `compact`, `spacious` | `default` keeps each block's current padding. |
| `background` | `#rrggbb` or `null` | `null` keeps the block's current colour. |
| `corners` | `default`, `square`, `rounded` | |

Blocks flow left to right on a 12-column grid and wrap, so two 6-column blocks sit side by side and a 4 + 8 pair fills a row. Block order is still the array order, so API, preview, publish and legacy stores keep their meaning.

**Readable text.** When a block's background is set (and for the hero's primary colour), text colour is chosen by contrast: white, slate-900 or black, whichever has the highest contrast on that colour (at least 4.5:1 wherever one of them reaches it; a few mid-tone colours top out a little below). This fixes the known hero contrast gap and **changes the hero text to dark on Classic, Sunset and Forest (and any custom primary where dark text wins)**; Classic is the default theme, so every store on it changes. Midnight stays white. Flagged for your decision below.

**Drag-and-drop.**
- Reorder: the existing handle, now on a grid (`rectSortingStrategy`), so dropping beside a block places them in the same row.
- Resize: a handle on a block's right edge snaps to the nearest allowed span while dragging, shows the span, and works from the keyboard (Arrow Left/Right on the focused handle).
- Insert: palette items can be dragged onto the canvas to insert before the block they land on, or appended. The Add buttons stay.
- Lists: navigation links and pages can be dragged to reorder. The move up/down buttons stay as the fallback.

**Starter templates.** A template is a complete draft (blocks with layouts, theme, extra pages, navigation) that an owner can start from. The first one, **Marketplace**, is the default: a dense, shop-first storefront.

- Top navigation bar (dark, with the store's name and links to Home, Deals and Contact pages).
- A full-width promotional banner (hero).
- A search-first product grid, shown 4 across. (One grid only: grids have no product filter, so a second one would repeat the same products.)
- Three side-by-side reassurance blocks (4 + 4 + 4): fast delivery, easy returns, payments secured on Stellar, with placeholder text that describes rather than promises.
- A Deals page with its own banner and grid, and a Contact page with the contact form.
- A matching theme: dark slate navigation and text, a warm amber accent, light grey page background.

It is an original layout in the same marketplace spirit: dense grids and a clear search and navigation hierarchy. It uses no third-party names, logos or artwork.

Choosing a template never happens silently. An empty store shows a "Choose a starting point" card with Marketplace (recommended, preselected) and Blank. A "Start from template" action in the builder replaces the current draft only after an `AlertDialog` confirmation. Existing stores with content are never changed. Products are not part of a template.

**Not in this phase:** free-form pixel positioning, nested containers, per-breakpoint layouts, dragging blocks between pages, new block types, image upload, dark mode for the builder, and auth.

**Decisions for you (the plan assumes the answers shown):**
4. The template is offered as a first-run choice and a confirmed replace, never applied automatically. Alternative: apply Marketplace to every new store with no choice.
1. Hero text becomes dark on Classic, Sunset and Forest (and any custom primary where dark text wins). Alternative: leave white and accept the contrast gap.
2. Two PRs, shadcn first. Alternative: one PR.
3. Structured 12-column layout, not free positioning. Free positioning is a much larger change and breaks mobile.

## Global Constraints

- Strict TypeScript, no new `any` (`AGENTS.md`).
- Tailwind only, no raw CSS files. Inline `style` only for runtime theme and owner-chosen colours (`AGENTS.md`). All layout classes come from static lookup tables so Tailwind's scanner sees them; never build a class name by string concatenation.
- Follow shadcn conventions: primitives in `src/components/ui`, `cn()` from `src/lib/utils.ts`, no edits to a primitive's behaviour to suit one caller.
- Every task follows `docs/testing.md`: failing test first, then `docker compose exec -T app npm run test:ci` and `docker compose exec -T app npx tsc --noEmit`, both clean, before each commit.
- Dependency changes need `docker compose up --build -d -V app`. Never `docker compose down -v`.
- Owner text is rendered only as React text. No `dangerouslySetInnerHTML`.
- A store saved before this phase opens, saves and renders exactly as before (same classes on blocks without `layout`).
- Don't name reference sites in code, docs or commit messages.
- No new auth. The blocker in `docs/git-strategy.md` still applies.
- Existing tests keep passing. Where a test queries by a name the migration changes, update the query, not the behaviour.

## Review Focus

- A legacy block (no `layout`) renders the same classes and DOM as before, and re-saving it does not add a `layout` the owner never set (Tasks 5 and 6).
- An invalid layout value through the API (`span: 5`, `background: "red"`, `minHeight: "huge"`) is rejected with a clear error, and a stored invalid one falls back to defaults at render (Tasks 5 and 6).
- Phone width: side-by-side blocks stack, and nothing overflows horizontally (Task 6 test, Task 8 browser check).
- Dragging must not fire while typing or clicking inside block content, and resizing must not start a reorder (Task 8).
- Radix components work under Jest and in the browser: a Select, a Dialog and a toast open and close with keyboard only (Tasks 1 and 3).
- A failed save mid-drag or mid-resize keeps the owner's change on screen and shows the existing save error banner (Task 8).
- Applying a template to a store that already has content never happens without a confirmation, and replaces the whole draft in a single save (Task 10).

---

## File Structure

**PR 1: `feature/shadcn-ui`**
- Create `components.json`, `src/lib/utils.ts`, `src/components/ui/*` (button, input, textarea, label, select, switch, card, alert, alert-dialog, tabs, sonner).
- Modify `tailwind.config.js`, `src/app/globals.css`, `jest.setup.ts`, `package.json`, `docs/tech-stack.md`.
- Modify builder components to use the primitives: `BlockSettings`, `LinkPicker`, `NavigationEditor`, `ThemeEditor`, `PageManager`, `PublishPanel`, `ProductManager`, `SaveErrorBanner`, `DashboardSummary`, `ComponentPalette`, `Canvas`.
- Modify storefront controls: `ProductGridBlock`, `ContactFormBlock`, `StoreNavigation`.

**PR 2: `feature/layout-controls`**
- Create `src/lib/blockLayout.ts` (class lookup tables, `layoutOf`, `readableTextOn`), `src/components/builder/ResizeHandle.tsx`, `src/components/builder/SortableList.tsx`.
- Modify `src/types/store.ts`, `src/lib/storeContent.ts`, `ComponentRenderer`, `StorefrontView`, `PreviewStorefront`, `Canvas`, `BlockSettings`, `ComponentPalette`, `PageManager`, `NavigationEditor`.

**PR 3: `feature/default-template`**
- Create `src/lib/templates.ts`, `src/components/builder/TemplatePicker.tsx`.
- Modify `src/types/store.ts` (`ProductGridProps.columns`), `src/lib/storeContent.ts`, `ProductGridBlock.tsx`, `BlockSettings.tsx`, `src/app/page.tsx`.

---

# PR 1: shadcn/ui

## Task 1: Foundation

**Files:**
- Create: `components.json`, `src/lib/utils.ts`, `src/components/ui/button.tsx`, `input.tsx`, `textarea.tsx`, `label.tsx`, `select.tsx`, `switch.tsx`, `card.tsx`, `alert.tsx`, `alert-dialog.tsx`, `tabs.tsx`, `sonner.tsx`
- Modify: `tailwind.config.js`, `src/app/globals.css`, `jest.setup.ts`, `package.json`, `docs/tech-stack.md`
- Test: `src/lib/__tests__/utils.test.ts`, `src/components/ui/__tests__/ui.test.tsx`

**Interfaces:**
- Produces: `cn(...inputs: ClassValue[]): string` in `src/lib/utils.ts`; the primitives above with shadcn's standard exports (`Button`, `Input`, `Textarea`, `Label`, `Select`/`SelectTrigger`/`SelectValue`/`SelectContent`/`SelectItem`, `Switch`, `Card*`, `Alert`/`AlertDescription`, `AlertDialog*`, `Tabs`/`TabsList`/`TabsTrigger`/`TabsContent`, `Toaster`).

- [ ] **Step 1: Write failing tests.** `utils.test.ts`: `cn('p-2', 'p-4')` returns `'p-4'`; `cn('a', false && 'b', 'c')` returns `'a c'`. `ui.test.tsx`: a `Select` opens with a click and a keyboard Enter and selecting an option calls `onValueChange`; an `AlertDialog` opens, Escape closes it, Cancel closes it without calling the action; a `Switch` toggles with Space; `Button` renders `disabled`.
- [ ] **Step 2: Run them and confirm they fail** (modules missing): `docker compose exec -T app npx jest src/lib src/components/ui`.
- [ ] **Step 3: Install and configure.** Add `class-variance-authority`, `clsx`, `tailwind-merge`, `tailwindcss-animate`, `lucide-react`, `sonner` and the `@radix-ui/react-*` packages the primitives import. Use the shadcn CLI release that supports Tailwind 3 (pin the version in the commit message) with `style: new-york`, `baseColor: slate`, `cssVariables: true`, alias `@/components/ui` and `@/lib/utils`, or copy the primitives by hand if the CLI cannot run non-interactively. Add the CSS variable block to `globals.css` (light only) and `tailwindcss-animate` to the Tailwind plugins. Keep `darkMode: 'class'`.
- [ ] **Step 4: Make Radix work in jsdom.** In `jest.setup.ts` add the polyfills Radix needs (`ResizeObserver`, `Element.prototype.hasPointerCapture`, `setPointerCapture`, `releasePointerCapture`, `scrollIntoView`) as no-op stubs. Mount `<Toaster />` once in `src/app/layout.tsx`.
- [ ] **Step 5: Run the new tests and the full suite**, `tsc`, then `docker compose up --build -d -V app` and confirm the home page still loads with no console errors.
- [ ] **Step 6: Document.** In `docs/tech-stack.md` record that primitives live in `src/components/ui`, are owned by the repo, and that the storefront is themed by the owner's runtime theme rather than shadcn tokens.
- [ ] **Step 7: Commit** `feat: add shadcn/ui foundation`

## Task 2: Builder forms on the primitives

**Files:**
- Modify: `BlockSettings.tsx`, `LinkPicker.tsx`, `NavigationEditor.tsx`, `ThemeEditor.tsx`, `PageManager.tsx`, `Canvas.tsx`
- Test: the existing tests for each, plus `LinkPicker.test.tsx` and `NavigationEditor.test.tsx` additions

**Interfaces:**
- Consumes: Task 1 primitives.
- Produces: no prop or data changes. `LinkPicker` keeps `{ value, pages, onChange, allowNone?, fallbackName? }`.

- [ ] **Step 1: Write the failing tests for two carried-over review findings.**
  - `Canvas.test.tsx`: two hero blocks have different Edit button names (`Edit hero block 1`, `Edit hero block 2`); a lone block of its type is `Edit text block`.
  - `NavigationEditor.test.tsx`: a link whose target is `{kind:'url', href:'https://a.com'}`, switched to a blank outside address, shows `points to https://a.com`, not `Home`.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Swap controls.** Replace the native inputs, textareas, selects, checkboxes and labels in the listed files with `Input`, `Textarea`, `Select`, `Switch` and `Label`, keeping every `htmlFor`/`id` pairing and `maxLength`. Native `<select>` becomes `Select`, so tests that used `selectOptions` move to `userEvent.click` on the trigger then the option. Fix `NavigationEditor.targetName` to return the kept href for a url target. Number the Edit names only when a type appears more than once on the page.
- [ ] **Step 4: Run the full suite** and `tsc`. Every existing behaviour test passes; only queries changed.
- [ ] **Step 5: Commit** `refactor: build builder forms on shadcn primitives`

## Task 3: Dialogs, feedback and panels

**Files:**
- Modify: `PageManager.tsx`, `ProductManager.tsx`, `PublishPanel.tsx`, `SaveErrorBanner.tsx`, `DashboardSummary.tsx`, `ComponentPalette.tsx`, `src/app/page.tsx`
- Test: existing tests for each, plus new ones below

**Interfaces:**
- Consumes: Task 1 primitives, `toast` from `sonner`.
- Produces: no data changes.

- [ ] **Step 1: Write failing tests.**
  - `PageManager`: Delete opens an `AlertDialog` titled `Delete "<title>"?`; Cancel keeps the page; Confirm calls `onChange` with the page and its nav links removed; Escape cancels.
  - `ProductManager`: removing a product asks first in an `AlertDialog`; Cancel makes no `removeProduct` call.
  - `PublishPanel`: a successful publish shows a toast `Store published`; a failure shows the error in an `Alert` with role `alert`.
  - `SaveErrorBanner`: renders as an `Alert` with role `alert` and its Try again button calls `onRetry`.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.** Replace the inline delete confirmations with `AlertDialog`, the banners with `Alert`, panel wrappers with `Card`, and publish and copy-link confirmations with `toast`. Keep the existing polite live-region text for screen readers where a toast replaces visible text.
- [ ] **Step 4: Run the full suite and `tsc`.**
- [ ] **Step 5: Browser check** against the rebuilt app with headless Chromium, scripts and screenshots outside the repo: keyboard-only delete of a page (Tab to Delete, Enter, Escape), publish toast appears and disappears, focus returns to the Delete button after the dialog closes. Look at the screenshots.
- [ ] **Step 6: Commit** `refactor: use shadcn dialogs, alerts and toasts in the builder`

## Task 4: Storefront controls

**Files:**
- Modify: `ProductGridBlock.tsx`, `ContactFormBlock.tsx`, `StoreNavigation.tsx`
- Test: existing tests for each, plus a legacy-look test below

**Interfaces:**
- Consumes: Task 1 primitives.
- Produces: no prop changes.

- [ ] **Step 1: Write failing tests.** A snapshot-free structural test per component: the search box and contact form fields are reachable by label; the submit button is disabled while sending and shows the existing success and error text; focus-visible styling is present on interactive elements (class contains `focus-visible:`).
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement** with `Input`, `Textarea`, `Label` and `Button`. Pass the owner's theme through the existing inline `style`; do not let shadcn's CSS variables recolour the storefront.
- [ ] **Step 4: Run the full suite and `tsc`.**
- [ ] **Step 5: Browser check** the sample store's public page and a Midnight-theme page before and after: same colours, same layout, visible focus rings, contact form still submits (delete only rows you created).
- [ ] **Step 6: Commit** `refactor: use shadcn controls in the storefront without changing its look`

---

# PR 2: Layout controls (starts after PR 1 is merged)

## Task 5: Layout model

**Files:**
- Modify: `src/types/store.ts`, `src/lib/storeContent.ts`
- Create: `src/lib/blockLayout.ts`
- Test: `src/lib/__tests__/storeContent.test.ts`, `src/lib/__tests__/blockLayout.test.ts`

**Interfaces:**
- Produces in `src/types/store.ts`:
  ```ts
  export type BlockSpan = 3 | 4 | 6 | 8 | 9 | 12;
  export interface BlockLayout {
    span: BlockSpan;
    minHeight: 'auto' | 'sm' | 'md' | 'lg';
    padding: 'default' | 'none' | 'compact' | 'spacious';
    background: string | null;
    corners: 'default' | 'square' | 'rounded';
  }
  ```
  and an optional `layout?: BlockLayout` on every `StoreComponent` variant.
- Produces in `src/lib/blockLayout.ts`: `DEFAULT_LAYOUT: BlockLayout`, `SPANS: readonly BlockSpan[]`, `layoutOf(c: StoreComponent): BlockLayout` (defaults merged), `isDefaultLayout(l: BlockLayout): boolean`, `readableTextOn(hex: string): '#ffffff' | '#0f172a'`, `nearestSpan(n: number): BlockSpan`.
- Produces in `storeContent.ts`: `normalizeComponent` keeps a valid `layout` and drops an invalid or all-default one; `validateContent` rejects an invalid layout.

- [ ] **Step 1: Write failing tests.**
  - `layoutOf` of a component without `layout` equals `DEFAULT_LAYOUT` (`span: 12`, `minHeight: 'auto'`, `padding: 'default'`, `background: null`, `corners: 'default'`).
  - `normalizeComponents` on a legacy payload returns components with no `layout` key at all (`'layout' in c` is false).
  - `normalizeComponents` keeps `{span: 6}` partial input as a full layout with defaults filled; drops `span: 5`, `minHeight: 'huge'`, `background: 'red'` back to the default for that field.
  - `validateContent` returns `ok: false` with an error naming the block for `span: 5`, `background: 'red'`, `minHeight: 'huge'`, `padding: 'x'`, `corners: 'x'`; accepts `background: '#1a2b3c'` and `null`.
  - `readableTextOn('#ffffff')` is `'#0f172a'`; `readableTextOn('#000000')` is `'#ffffff'`; for each preset primary colour the returned colour has contrast of at least 4.5:1 (compute with the WCAG formula in the test).
  - `nearestSpan(5)` is `4`, `nearestSpan(7)` is `6` (ties go to the smaller span), `nearestSpan(100)` is `12`, `nearestSpan(0)` is `3`.
  - A draft saved and normalized twice is unchanged (idempotent).
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement** the types, `blockLayout.ts` and the normalize/validate changes. A `layout` equal to `DEFAULT_LAYOUT` is stripped on normalize so re-saving a legacy block never adds one.
- [ ] **Step 4: Run the full suite and `tsc`.**
- [ ] **Step 5: Commit** `feat: add block layout model with validation`

## Task 6: Grid rendering

**Files:**
- Modify: `src/lib/blockLayout.ts`, `ComponentRenderer.tsx`, `StorefrontView.tsx`, `PreviewStorefront.tsx`, `Canvas.tsx`, `ProductGridBlock.tsx`, `ContactFormBlock.tsx`
- Test: `ComponentRenderer.test.tsx`, `StorefrontView.test.tsx`, `blockLayout.test.ts`

**Interfaces:**
- Consumes: Task 5 `layoutOf`, `readableTextOn`, `DEFAULT_LAYOUT`.
- Produces: `blockClasses(layout: BlockLayout): string` and `paddingClass(layout: BlockLayout, fallback: string): string` in `blockLayout.ts`, built from static lookup tables only. Block lists render inside `<div className="grid grid-cols-12 gap-4">`, and each block sits in a wrapper whose classes are `col-span-12` plus `md:col-span-N` for N < 12.

- [ ] **Step 1: Write failing tests.**
  - A legacy block's wrapper has class `col-span-12` and no `md:` span, no `min-h-`, no inline `background`.
  - `span: 6` gives `col-span-12 md:col-span-6`; each allowed span maps to a literal class (assert all six).
  - `minHeight: 'md'` adds the matching `min-h-` class; `padding: 'none'` removes the hero's `p-10`; `corners: 'square'` removes `rounded-lg`.
  - `background: '#ffffff'` sets inline `backgroundColor` and the text colour from `readableTextOn`.
  - The hero on `#f97316` (Sunset primary) uses `readableTextOn` text, and on a dark primary stays white.
  - A stored invalid layout (`span: 5` injected directly) renders as `col-span-12` without throwing.
  - Two `span: 6` blocks render in one grid container (assert siblings share a parent).
  - `StorefrontView` with a sidebar navigation still lays out as before.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.** `ComponentRenderer` wraps every block in the grid cell. Hero, text, product grid and contact form read `paddingClass`, `corners` and `background` through the shared helpers. Replace the `flex flex-col gap-4` block list in `StorefrontView`, `PreviewStorefront` and `Canvas` with the grid. The product grid and contact form keep their current padding when `padding` is `default`.
- [ ] **Step 4: Run the full suite and `tsc`.**
- [ ] **Step 5: Commit** `feat: render blocks on a 12-column grid with size and appearance settings`

## Task 7: Layout settings in the editor

**Files:**
- Modify: `BlockSettings.tsx`
- Test: `BlockSettings.test.tsx`

**Interfaces:**
- Consumes: Task 5 types and `layoutOf`, `isDefaultLayout`, `SPANS`; Task 1 `Tabs`, `Select`, `Input`, `Button`.
- Produces: `BlockSettings` keeps `{ component, pages, onChange }`. It now has two tabs, Content and Layout.

- [ ] **Step 1: Write failing tests.**
  - Layout tab shows Width (the six spans as readable labels such as `Half (6 of 12)`), Minimum height, Padding, Corners, and a Background colour field with a Clear button.
  - Choosing Width `Half` calls `onChange` with `layout.span === 6`.
  - Choosing everything back to defaults calls `onChange` with the `layout` key omitted.
  - An invalid background hex typed in shows an error and does not call `onChange`; a valid `#1a2b3c` does.
  - Reset layout restores defaults.
  - Switching tabs keeps the Content fields' values and does not remount them (typing focus survives, as in the existing test).
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement** the Layout tab. Keep the current Content form as the first tab, unchanged.
- [ ] **Step 4: Run the full suite and `tsc`.**
- [ ] **Step 5: Commit** `feat: add size and appearance settings to block editor`

## Task 8: Drag to place and resize

**Files:**
- Create: `src/components/builder/ResizeHandle.tsx`
- Modify: `Canvas.tsx`
- Test: `ResizeHandle.test.tsx`, `Canvas.test.tsx`

**Interfaces:**
- Consumes: Task 5 `nearestSpan`, `SPANS`; Task 6 grid.
- Produces: `ResizeHandle({ span, label, onResize })` where `onResize: (span: BlockSpan) => void`. It renders a focusable element with `role="slider"`, `aria-valuemin={3}`, `aria-valuemax={12}`, `aria-valuenow={span}`, `aria-valuetext` such as `6 of 12 columns`.

- [ ] **Step 1: Write failing tests.**
  - `ResizeHandle`: ArrowRight moves to the next allowed span, ArrowLeft to the previous, and neither goes past 3 or 12; Home and End jump to the ends; a pointer drag whose pixel delta maps to a new column count calls `onResize(nearestSpan(...))` once per distinct span, not on every move.
  - `Canvas`: reordering still works from the existing handle; dragging the resize handle changes only that block's `layout.span` and leaves the order alone; typing in a block's text field never starts a drag (carried over from the existing test).
  - `Canvas`: a failed save (the `saveError` banner showing) leaves the resized block at its new span on screen.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.** Switch the sortable strategy to `rectSortingStrategy`. The resize handle listens to pointer events itself, separate from dnd-kit's listeners, calls `stopPropagation` on pointerdown so it never starts a reorder, and converts pointer movement to columns using the grid container's measured width. Show the span while resizing. Add a `DragOverlay` so the dragged block keeps its size.
- [ ] **Step 4: Run the full suite and `tsc`.**
- [ ] **Step 5: Browser check** with headless Chromium (real pointer events): drag a block beside another and see them share a row; resize 12 to 6 to 4 by dragging; resize by keyboard; at a 375 px viewport they stack and the page does not scroll sideways; publish and open the public page to see the same layout. Look at the screenshots.
- [ ] **Step 6: Commit** `feat: place and resize blocks by dragging`

## Task 9: Drag from the palette, and reorder lists by dragging

**Files:**
- Create: `src/components/builder/SortableList.tsx`
- Modify: `ComponentPalette.tsx`, `Canvas.tsx`, `PageManager.tsx`, `NavigationEditor.tsx`
- Test: `ComponentPalette.test.tsx`, `Canvas.test.tsx`, `SortableList.test.tsx`, `NavigationEditor.test.tsx`, `PageManager.test.tsx`

**Interfaces:**
- Consumes: Task 8 canvas drag context.
- Produces: `SortableList<T extends { id: string }>({ items, onReorder, renderItem, label })` where `renderItem(item, handle: ReactNode) => ReactNode` and `onReorder(items: T[])`.

- [ ] **Step 1: Write failing tests.**
  - Palette: each item is draggable and keeps its Add button. Dropping the Hero item over the second block inserts a hero at index 1, selects it open for editing and calls `onChange` once; dropping on empty canvas appends; at `MAX_BLOCKS` a drop is refused with the existing limit message.
  - `SortableList`: dragging item 3 above item 1 calls `onReorder` with the new order; the handle has an accessible name `Drag to reorder <label>`; the keyboard sensor reorders with Space, Arrow, Space.
  - `NavigationEditor`: dragging a link reorders `navigation.links`; the move up and down buttons still work.
  - `PageManager`: dragging a page reorders `pages`; Home stays first and is not draggable; the active page stays selected.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.** Move `ComponentPalette` inside the canvas's `DndContext` and make its items `useDraggable` with `data: { kind: 'palette', type }`. In `handleDragEnd`, a `kind: 'palette'` active inserts via `createComponent` at the index of `over` (or appends) and respects `MAX_BLOCKS`. `SortableList` wraps `@dnd-kit/sortable` with a vertical strategy and a dedicated handle.
- [ ] **Step 4: Run the full suite and `tsc`.**
- [ ] **Step 5: Browser check** (real pointer and keyboard): drag Hero from the palette between two blocks; reorder three nav links and three pages by dragging; reload and confirm the order persisted; publish and confirm the public nav order. Look at the screenshots.
- [ ] **Step 6: Update `docs/tech-stack.md` and `docs/concept.md`** if either describes the builder interaction, then commit `feat: drag blocks in from the palette and reorder pages and links by dragging`

---

# PR 3: Default template (starts after PR 2 is merged)

## Task 10: Marketplace starter template

**Files:**
- Create: `src/lib/templates.ts`, `src/components/builder/TemplatePicker.tsx`
- Modify: `src/types/store.ts`, `src/lib/storeContent.ts`, `src/components/builder/ProductGridBlock.tsx`, `ComponentRenderer.tsx`, `BlockSettings.tsx`, `src/app/page.tsx`
- Test: `src/lib/__tests__/templates.test.ts`, `src/components/builder/__tests__/TemplatePicker.test.tsx`, additions to `storeContent.test.ts`, `BlockSettings.test.tsx`, `ProductGridBlock.test.tsx`

**Interfaces:**
- Consumes: Task 5 `BlockLayout`, `layoutOf`; `StoreDraft`; `validateContent`; `createComponent`.
- Produces in `src/types/store.ts`: `ProductGridProps.columns?: 2 | 3 | 4 | 5` (absent means today's column count).
- Produces in `src/lib/templates.ts`:
  ```ts
  export interface StoreTemplate { id: 'marketplace' | 'blank'; name: string; description: string; build: (newId: () => string) => StoreDraft }
  export const STORE_TEMPLATES: readonly StoreTemplate[];
  export const DEFAULT_TEMPLATE_ID: 'marketplace';
  ```
- Produces: `TemplatePicker({ onApply, disabled })` with `onApply: (draft: StoreDraft) => void`.

- [ ] **Step 1: Write failing tests.**
  - `templates.test.ts`: `DEFAULT_TEMPLATE_ID` is `'marketplace'`; `build(newId)` output passes `validateContent` (so it saves) and is unchanged by `normalizeDraft`; every block, page and link id is unique; Home has a banner hero first, one product grid with `columns: 4`, and three `TEXT_BLOCK`s each `layout.span === 4` (the Deals page has its own grid); there are exactly the pages Deals and Contact, and every navigation link resolves to a real page; navigation style is `navbar`; two calls with different id generators give different ids but equal structure; the `blank` template builds empty components, no pages, null navigation.
  - `ProductGridBlock.test.tsx`: `columns: 4` yields the 4-column class at `lg`, absent keeps the existing class list, each of 2–5 maps to a literal class.
  - `BlockSettings.test.tsx`: the product grid Content tab has a Columns select (2–5); choosing 4 calls `onChange` with `props.columns === 4`; the default option omits the key.
  - `storeContent.test.ts`: `columns: 6` is rejected by `validateContent` and ignored by `normalizeComponent`.
  - `TemplatePicker.test.tsx`: shows Marketplace preselected and marked Recommended, and Blank; Apply calls `onApply` once with the chosen template's built draft; the Marketplace description lists its sections.
  - Builder page behaviour (component test of the section that hosts the picker): a store with no Home blocks and no extra pages shows "Choose a starting point"; a store with content does not; "Start from template" on a store with content opens an `AlertDialog` and Cancel makes no `updateDraft` call; Confirm calls it once with the template's draft and the picker disappears.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
  - Add `columns` to `ProductGridProps`, `normalizeComponent`, `validateContent`, `ProductGridBlock` (literal class table) and the product grid Content tab.
  - Write `templates.ts` with the Marketplace draft described under Design and the Blank draft. Marketplace theme: `primaryColor` a warm amber, `backgroundColor` light grey, `textColor` dark slate, `fontFamily` `Inter`. Navigation brand text is the neutral placeholder `My Store`.
  - `TemplatePicker` is a shadcn `Card` with a keyboard-operable single choice (radio inputs) and an Apply `Button`.
  - In `src/app/page.tsx`, show the picker when the loaded draft has no Home blocks and no extra pages, and add a "Start from template" action that confirms before replacing a non-empty draft. Apply with a single `updateDraft({ components, theme, pages, navigation })` so it is one save.
- [ ] **Step 4: Run the full suite and `tsc`.**
- [ ] **Step 5: Browser check** with headless Chromium on a fresh test wallet (delete only rows you created): the empty store shows the picker with Marketplace preselected; Apply fills Home, Deals and Contact with the navigation bar; the editor opens each block; at 375 px the 4 + 4 + 4 blocks stack and nothing scrolls sideways; Preview then Publish, and the public page, `/deals` and `/contact` render; a store with content never shows the picker and "Start from template" asks first. Look at the screenshots.
- [ ] **Step 6: Commit** `feat: add Marketplace starter template`

---

## Self-Review

- **Spec coverage:** shadcn adoption (Tasks 1–4); richer sizing (5–7); drag-and-drop for placement, resize, palette and lists (8–9); the default starter template (10); the two parked review findings (Task 2); the hero contrast gap (Tasks 5–6).
- **Type consistency:** `BlockLayout`, `BlockSpan`, `layoutOf`, `nearestSpan`, `SPANS` and `readableTextOn` are defined in Task 5 and used with those names in Tasks 6–8. `ResizeHandle` and `SortableList` signatures are fixed in their own tasks.
- **Proportion:** ten tasks for three pull requests; PR 1 is mechanical, PR 2 carries the new behaviour and PR 3 is one task that uses it.
