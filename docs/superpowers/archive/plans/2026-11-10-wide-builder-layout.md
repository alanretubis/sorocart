# Wide Builder Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the builder fill the browser width on wide screens, with a searchable component library on the left, the canvas in the middle and a settings panel on the right.

**Architecture:** A component registry (`componentLibrary.ts`) drives a searchable, grouped library. The block settings editors move into their own files. The canvas keeps the drag-and-drop context and renders the selected block's settings into a slot in the right pane (the same slot-and-portal approach already used for the palette). From the `xl` breakpoint the page lays out three panes; below it the arrangement stays as today (sidebar plus canvas, settings inline).

**Tech Stack:** Next.js 14, TypeScript (strict, no `any`), Tailwind, shadcn/Radix UI, dnd-kit, lucide-react, Jest + Testing Library, Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-11-10-builder-layout-and-components-design.md`, Part 1. Parts 2 to 4 have their own plans and depend on this one.

## Global Constraints

- Branch `feature/wide-builder-layout` from `develop`. Conventional commits (`feat:`, `refactor:`, `test:`, `docs:`). One commit per task, with the pre-commit `npm run test:ui` allowed to run (no bypass).
- Strict TypeScript, no `any`. Tailwind utility classes only, every class a literal. shadcn primitives from `src/components/ui`. Icons from `lucide-react`.
- Owner text is rendered only as React text. Existing stores must load, render and save exactly as before; no stored data changes in this plan.
- Wide layout starts at the `xl` breakpoint (1280 px). Below it the layout stays as it is after the collapsible-sidebar change: sidebar (store sections, then the library last) beside the canvas, and below `lg` everything stacks.
- Every user-visible change has a browser test in `tests/e2e/`. Screenshots are never committed.
- Docs never name any outside website or product used as a reference.

**Clarifications to the spec (approved with this plan):**
1. Below `xl` there is no right pane, so a selected block's settings stay inline under the block exactly as today. The spec's "inline panel goes away" applies from `xl` up.
2. At `xl` and above the left pane holds the library only; Publish, Pages, Navigation, Dashboard, Store Theme and Manage Products show in the right pane when no block is selected.
3. The left pane keeps the element id `builder-sidebar` and the toggle labels "Hide sidebar" / "Show sidebar" at every width, so its storage key and existing tests carry over. The right pane is `builder-settings` with "Hide settings panel" / "Show settings panel".

## Review Focus

- **Selection never points at nothing.** Deleting the selected block, switching page, undoing via a template, or a save that drops the block must clear the selection; the right pane then shows the store sections, never stale settings.
- **Keyboard and screen reader.** Edit opens the settings and moves focus into the panel; Escape or Close returns focus to that block's Edit button; a collapsed pane's contents cannot be tabbed to; the library search and every Add button work from the keyboard.
- **Typing keeps focus.** Typing in a settings field in the right pane keeps focus and cursor position while the draft autosaves, and the canvas updates at once (the panel must not remount on each keystroke).
- **Drag from the library while panes change.** Dragging a library item onto the canvas works at `xl` with the right pane showing either settings or store sections, and after the left pane has been collapsed and reopened.
- **Resizing across `xl` with a block selected.** The settings move between the inline panel and the right pane with the same block still selected and no lost edits.

---

### Task 1: The component registry and its search

**Files:**
- Create: `src/lib/componentLibrary.ts`
- Test: `src/lib/__tests__/componentLibrary.test.ts`

**Interfaces:**
- Produces: `export type LibraryGroup = 'banners' | 'products' | 'content' | 'media' | 'forms' | 'page'`; `export const LIBRARY_GROUPS: readonly { id: LibraryGroup; name: string }[]` in the order Banners and promos, Products, Content, Media, Forms, Page; `export interface LibraryEntry { type: ComponentType; name: string; label: string; description: string; group: LibraryGroup; keywords: readonly string[]; icon: LucideIcon }`; `export const LIBRARY: readonly LibraryEntry[]`; `export function filterLibrary(query: string): LibraryEntry[]`; `export function libraryEntry(type: ComponentType): LibraryEntry`.
- Entries now: HERO ("Hero", label "Add Hero", banners), PRODUCT_GRID ("Product Grid", products), TEXT_BLOCK ("Text Block", content), IMAGE ("Image", media), CONTACT_FORM ("Contact Form", forms). Names and labels equal today's palette strings so existing aria names are unchanged.

- [ ] **Step 1: Write the failing tests:** `LIBRARY has one entry per palette block with today's names and labels` (the five above, including `label: 'Add Hero'`); `every entry's group is in LIBRARY_GROUPS`; `filterLibrary('') returns every entry in order`; `filterLibrary matches name, description and keywords, ignoring case and surrounding spaces` (`' IMAGE '` finds Image; a keyword such as `photo` finds Image); `filterLibrary returns [] for no match`; `libraryEntry throws for a type with no entry` (guards a block added without a library entry).
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/componentLibrary.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the module. Keep entries as plain data; `filterLibrary` lower-cases and trims the query and tests `name + description + keywords` for inclusion.
- [ ] **Step 4: Run to see them pass.** Same command; then `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat: add a component registry for the library`.

### Task 2: The library UI (search, groups, icons)

**Files:**
- Modify: `src/components/builder/ComponentPalette.tsx`
- Test: `src/components/builder/__tests__/ComponentPalette.test.tsx`

**Interfaces:**
- Consumes: `LIBRARY`, `LIBRARY_GROUPS`, `filterLibrary`, `LibraryEntry` (Task 1).
- Produces: `ComponentPalette({ onAdd, atLimit, className })` keeps its props and its exports `isPaletteDrag`, `PaletteDragData`, and `PALETTE_ITEMS` (now derived: `LIBRARY.map(({ type, name, label }) => ({ type, name, label }))`), so `Canvas` and its names keep working. The card heading stays "Add Component".

- [ ] **Step 1: Write the failing tests:** `shows every component under its group heading, in group order, hiding empty groups`; `each item shows its icon, name and description, a drag grip named "Drag <name> onto the canvas" and a button named "Add <name>"` (unchanged names); `typing in the search field narrows the list and announces the count` (a `searchbox` named "Search components"; a `role="status"` line "1 component" / "No components match “zzz”."); `clearing the search restores the list`; `search is case-insensitive and ignores surrounding spaces`; `at the block limit every Add button is disabled and the limit message shows` (existing behaviour kept); `the search text is shown as text, not markup` (query `<b>x</b>` leaves no `b` element).
- [ ] **Step 2: Run to see them fail.** `npx jest src/components/builder/__tests__/ComponentPalette.test.tsx`. Expected: FAIL on the new tests; the existing ones still pass.
- [ ] **Step 3: Implement** the grouped list in `ComponentPalette`. The search field is a shadcn `Input` with a visible label and `type="search"`; filter with `filterLibrary`; render one `h4` per non-empty group. Search state is local to the component.
- [ ] **Step 4: Run to see them pass.** Same command, then `npx jest src/components/builder src/app` (the page test expects the palette heading last in the sidebar).
- [ ] **Step 5: Commit** `feat: make the component palette a searchable library`.

### Task 3: Split the settings editors into files (a move, not a change)

**Files:**
- Create: `src/components/builder/settings/fields.tsx` (exports `TextField`, `AddressField`, `Choice`, `fieldClass`, `labelClass`, plus the `ASPECT_LABELS`/span/padding label maps)
- Create: `src/components/builder/settings/LayoutSettings.tsx`, `HeroSettings.tsx`, `TextBlockSettings.tsx`, `ProductGridSettings.tsx`, `ContactFormSettings.tsx`, `ImageSettings.tsx`
- Modify: `src/components/builder/BlockSettings.tsx` (keeps the tabs and the `switch (component.type)`, delegating to the files above)
- Test: existing `src/components/builder/__tests__/BlockSettings.test.tsx` must pass unchanged; add `src/components/builder/__tests__/settingsFiles.test.tsx`

**Interfaces:**
- Produces: each `<Name>Settings({ component, pages, onChange })` takes the narrowed component type for its block (for example `Extract<StoreComponent, { type: 'HERO' }>`) and returns the Content-tab fields. `LayoutSettings({ component, onChange })` is the Layout tab. `BlockSettings`'s props are unchanged.

- [ ] **Step 1: Write the characterization tests** in `settingsFiles.test.tsx`: for each block type, rendering `BlockSettings` for a default block exposes the same field labels as before (Hero: Title, Subtitle, Button label, Background image address, Alignment; Text: Heading, Text; Product grid: Heading, Show search box, Columns; Contact: Heading, Intro; Image: Image address, Alt text, Caption, Aspect ratio), and each of the six files exports a function component. Run them against the current code first: they must pass before the move.
- [ ] **Step 2: Move the code.** Cut each editor out of `BlockSettings.tsx` into its file with no behaviour change; export shared fields from `fields.tsx`.
- [ ] **Step 3: Run everything that touches settings.** `npx jest src/components/builder` and `npx tsc --noEmit`. Expected: all pass, with `BlockSettings.test.tsx` unmodified.
- [ ] **Step 4: Commit** `refactor: split the block settings editors into files`.

### Task 4: Selection and a settings slot in the canvas

**Files:**
- Create: `src/components/builder/SettingsPanel.tsx`
- Modify: `src/components/builder/Canvas.tsx`
- Test: `src/components/builder/__tests__/Canvas.test.tsx`, new `src/components/builder/__tests__/SettingsPanel.test.tsx`

**Interfaces:**
- Produces (props on `Canvas`): `selectedId?: string | null` and `onSelect?: (id: string | null) => void` (controlled selection; without them the canvas keeps its own state as today), and `settingsSlot?: HTMLElement | null` (undefined: settings stay inline as today; an element: the selected block's settings render inside it through a portal, and nothing renders there while it is null). `SettingsPanel({ name, onClose, children })` renders a header with the block's name and a Close button above its children.
- Behaviour: the selected block's cell is visibly marked (a ring) and keeps `aria-expanded` on its Edit button. Selecting a block moves focus to the panel header (`tabIndex={-1}`); Escape inside the panel, or Close, clears the selection and returns focus to that block's Edit button. Clicking empty canvas area (not a block, handle or button) clears the selection. Removing the selected block clears it.

- [ ] **Step 1: Write the failing tests:** `with a settings slot, the selected block's settings render in the slot and not under the block`; `without a slot, they stay inline in [data-block-panel] as before`; `selecting another block switches the slot content`; `Close and Escape clear the selection and return focus to that block's Edit button`; `removing the selected block clears the selection and empties the slot`; `a controlled canvas reports selection through onSelect and follows selectedId`; `the selected block's cell is marked`; `clicking empty canvas clears the selection`; `typing in a settings field in the slot keeps focus after the draft updates` (Review Focus 3: rerender with the changed component and assert the same input element is still focused).
- [ ] **Step 2: Run to see them fail.** `npx jest src/components/builder/__tests__/Canvas.test.tsx src/components/builder/__tests__/SettingsPanel.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** controlled-or-internal selection in `Canvas` (internal state used when `selectedId` is undefined), the portal into `settingsSlot` using a stable element key so the panel does not remount while typing, and `SettingsPanel`.
- [ ] **Step 4: Run to see them pass.** Same command, then `npx jest src/components/builder`.
- [ ] **Step 5: Commit** `feat: let the canvas render block settings into a slot`.

### Task 5: Layout hooks

**Files:**
- Create: `src/hooks/useWideLayout.ts`, `src/hooks/useCollapsedPreference.ts`
- Modify: `src/hooks/useSidebarCollapsedPreference.ts` (becomes a thin wrapper over the generic hook, same exports and storage key `sorocart-sidebar-collapsed`)
- Test: `src/hooks/__tests__/useWideLayout.test.tsx`, `src/hooks/__tests__/useCollapsedPreference.test.tsx`; the existing `useSidebarCollapsedPreference.test.tsx` must pass unchanged

**Interfaces:**
- Produces: `useWideLayout(): boolean` (true when `window.matchMedia('(min-width: 1280px)')` matches; false on the server, on the first client render and when `matchMedia` is missing; updates on change events). `useCollapsedPreference(storageKey: string): [boolean, (value: boolean) => void]` with the same behaviour as the current sidebar hook (open by default, remembered, tolerant of blocked storage). New key for the right pane: `sorocart-settings-collapsed`.

- [ ] **Step 1: Write the failing tests:** `useWideLayout is false without matchMedia, true when the query matches, and follows a change event`; `useWideLayout removes its listener on unmount`; the generic hook mirrors the four existing sidebar-hook cases (starts open, remembers both ways, any value but "true" is open, survives throwing storage) for an arbitrary key.
- [ ] **Step 2: Run to see them fail.** `npx jest src/hooks`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the hooks and turn `useSidebarCollapsedPreference` into a wrapper.
- [ ] **Step 4: Run to see them pass.** `npx jest src/hooks`.
- [ ] **Step 5: Commit** `feat: add hooks for the wide builder layout`.

### Task 6: The three-pane page

**Files:**
- Modify: `src/app/page.tsx`
- Create: `src/components/builder/PaneToggle.tsx` (generalizes `SidebarToggle`: `{ collapsed, onToggle, controls, label: string }` where `label` is the noun, giving "Hide <label>" / "Show <label>"; `SidebarToggle` re-exports a wrapper with label "sidebar" so its tests pass unchanged)
- Test: `src/app/__tests__/page.test.tsx`, `src/components/builder/__tests__/PaneToggle.test.tsx`

**Interfaces:**
- Consumes: `useWideLayout`, `useCollapsedPreference` (Task 5); `Canvas`'s `selectedId`, `onSelect`, `settingsSlot` (Task 4); `ComponentPalette` (Task 2); `SettingsPanel`.
- Layout, `wide` true: the builder container is full width with a 24 px gutter (no `max-w-6xl`); a grid `xl:grid-cols-[18rem_minmax(0,1fr)_22rem]` where a collapsed pane gives its column up (the canvas grows). Left pane `#builder-sidebar` holds the library. Right pane `#builder-settings` holds the settings slot when a block is selected, otherwise the store sections. Both panes are sticky with their own scroll (left capped at 70% of the viewport height so drag grips stay out of the auto-scroll zone, as established; right at the viewport height minus the gutter). `wide` false: unchanged from today (store sections then library in `#builder-sidebar`, settings inline, `settingsSlot` undefined).
- Selection lives in the page: `selectedId` state, cleared when the active page changes or the selected id is not in the active page's components.

- [ ] **Step 1: Write the failing tests** (mock `matchMedia` for the wide cases; default jsdom is narrow): `narrow: the sidebar still ends with the library and settings render inline` (existing sidebar tests keep passing); `wide: the left pane holds only the library, and the right pane shows the store sections when nothing is selected`; `wide: selecting a block shows its settings in the right pane and hides the store sections; Close brings them back`; `wide: the right pane toggle hides it and the choice is remembered under its own key, independent of the left`; `selection clears when the page changes` and `when the selected block is deleted` (Review Focus 1); `resizing from wide to narrow with a block selected keeps it selected and moves its settings inline` (Review Focus 5).
- [ ] **Step 2: Run to see them fail.** `npx jest src/app/__tests__/page.test.tsx src/components/builder/__tests__/PaneToggle.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the page layout, building the store-sections JSX once and placing it in either the left (narrow) or the right pane (wide) so the same hook results feed both.
- [ ] **Step 4: Run to see them pass.** `npx jest src/app src/components/builder` and `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat: lay the builder out in three panes on wide screens`.

### Task 7: Browser tests, existing-spec updates and docs

**Files:**
- Create: `tests/e2e/builder-layout.spec.ts`
- Modify: `tests/e2e/sidebar.spec.ts`, `tests/e2e/dragging.spec.ts` (the "settings panel opens on its own row" test), and any other spec whose failure shows a locator tied to the old placement (run the full suite to find them)
- Modify: `docs/git-strategy.md` (add `feature/wide-builder-layout` under Phase 13), `docs/testing.md` (mention the layout spec)

- [ ] **Step 1: Write the failing browser tests** in `builder-layout.spec.ts` (desktop project, 1280 px, and `page.setViewportSize` for 1920×1080 where stated): `at 1920 px the builder uses the width: the canvas row spans at least 90% of the viewport and no pane is separated by empty margin` (compare the three panes' rects to the viewport); `the library is on the left and the store sections are on the right when nothing is selected`; `searching the library narrows it and Add inserts a block`; `selecting a block shows its settings in the right pane and the title edit updates the canvas at once and keeps focus` (Review Focus 3); `Escape closes the settings, focus returns to the Edit button, and the store sections return`; `deleting the selected block clears the right pane`; `a library drag onto the canvas works with settings open and after hiding and showing the left pane` (Review Focus 4; reuse `dragWithMouse`); `collapsing the right pane widens the canvas and its contents cannot be tabbed to`; `at 1024 px (below xl) settings open inline and the sidebar holds the library last`. Phone project: `settings open inline and nothing overflows horizontally`.
- [ ] **Step 2: Run to see them fail.** `npx playwright test builder-layout`. Expected: FAIL.
- [ ] **Step 3: Run the whole suite** (`npm run test:e2e`) and update only locators that depended on the old placement in the specs listed above (for example `[data-block-panel]` assertions apply below `xl`; at `xl` assert the right pane). Do not loosen assertions or add skips to make a test pass.
- [ ] **Step 4: Look at it.** Take review shots (`reviewShot`) at 1920×1080 with a block selected and with nothing selected, and at 1280 and 1024 px; open the PNGs and check for clipped text, overlapping panes and wasted margins. Never commit them.
- [ ] **Step 5: Update the docs**, then run `npm run test:ui` (the pre-commit check does this on commit).
- [ ] **Step 6: Commit** `feat: add browser tests and docs for the wide builder layout`.

---

## Out of scope

New components (Parts 2 to 4), a store-wide footer or notice bar, image uploads, and any change to the storefront's appearance.
