# Store Customization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let store owners edit what every block says, add extra pages, and add a navbar or sidebar that links to those pages, all through the existing draft, preview and publish flow.

**Architecture:** Block settings live in each block's `props`, now typed per block. `Store.layout` stays the Home page, so existing stores keep working with no data migration; two new draft columns and two new published columns hold extra pages and navigation. One pure module (`src/lib/storeContent.ts`) owns defaults, validation and link rules, and both the API and the UI use it.

**Tech Stack:** Next.js 14 App Router, Prisma/PostgreSQL, `@dnd-kit` (existing), Tailwind, Jest and React Testing Library (added in Task 1).

**Spec:** This document's Design section, Phase 10 of `docs/git-strategy.md`, and `AGENTS.md`.

## Design

**Editing blocks.** Each block on the canvas gets an Edit button that opens its settings form directly beneath it. Changes show immediately and auto-save to the draft.

| Block | Settings |
|---|---|
| Hero | Title, subtitle, button label, button link, alignment (left or center) |
| Text | Heading, content (line breaks preserved) |
| Product grid | Heading, show search (on or off) |
| Contact form | Heading, intro text |

**Pages.** Home always exists and can't be deleted. Owners can add, rename and delete other pages, and each has its own blocks. Addresses are `/store/{publicKey}/{slug}`, and previews are `/store/{publicKey}/preview/{slug}`. A slug is generated once from the title and doesn't change on rename, so shared links keep working. `preview` is reserved.

**Navigation.** Navigation belongs to the whole store rather than being a block, so it appears on every page. An owner chooses a navbar or a sidebar (or none), sets the brand text, and adds, reorders and removes links. A link points to one of the store's pages or to an outside `http`, `https` or `mailto` address. On small screens the sidebar stacks above the content.

**Publishing.** Pages, navigation and block settings are all part of the draft. Shoppers see none of it until Publish copies it. Products and contact submissions stay outside draft and publish, as they are today.

**Not in this phase:** rich text or HTML editing, image upload, new block types, nested menus, editable slugs, editing directly on the rendered preview, per-page SEO, and auth.

## Global Constraints

- Strict TypeScript, with no new `any` (`AGENTS.md`). This phase removes the existing `props: any` and the `any` in `Canvas.defaultPropsFor` and `ThemeEditor.updateTheme`.
- Tailwind only, no raw CSS (`AGENTS.md`). Inline `style` only for runtime theme values.
- Every task follows `docs/testing.md`: write the failing test first, then run `docker compose exec -T app npm run test:ci`. Expected: all pass.
- Also run `docker compose exec -T app npx tsc --noEmit` before each commit. Expected: exit 0.
- Schema changes use `npx prisma db push`, then `docker compose restart app`. No `prisma/migrations`.
- Owner text is rendered only as React text. Never use `dangerouslySetInnerHTML`.
- No new auth. New write paths share the blocker recorded in `docs/git-strategy.md`.
- Don't name reference sites in code, docs or commit messages.
- All builder edits go through `updateDraft`. Don't add a second copy of draft state.

## Review Focus

- A store saved before this phase opens in the builder and renders for shoppers exactly as before: no invented text, no navigation, no rejected save (Task 2 and Task 4 tests).
- A `javascript:` or `data:` link is rejected by the API, and is not rendered as a link even if already stored (Task 2 and Task 3 tests).
- Fast typing followed immediately by Publish includes the last characters typed, and a burst of edits doesn't build a backlog of requests (Task 4 tests).
- A new page, renamed link or nav change stays invisible to shoppers until Publish, and a later unpublished edit doesn't change the live site (Task 3 tests and Task 7 browser check).
- Deleting a page removes every link to it, and its old address shows a "page not found" message with a link home after publishing, rather than a blank page (Task 2 and Task 6 tests).

---

## Task 1: Test setup

`docs/testing.md` says Jest is already installed, but it isn't, and no CI exists.

**Files:**
- Modify: `package.json`, `package-lock.json`, `docs/testing.md`
- Create: `jest.config.js`, `jest.setup.ts`, `.github/workflows/test.yml`, `src/lib/__tests__/smoke.test.ts`

**Interfaces:**
- Produces: `npm test` and `npm run test:ci` (`jest --runInBand`). Used by every later task.

- [ ] **Step 1: Install dev dependencies**

Add `jest`, `jest-environment-jsdom`, `@types/jest`, `@testing-library/react`, `@testing-library/jest-dom` and `@testing-library/user-event`. Add the two scripts. Rebuild with `docker compose up --build -d` so the container has them.

- [ ] **Step 2: Configure Jest**

Use `next/jest` (`createJestConfig`), because `tsconfig.json` sets `jsx: preserve` and `ts-jest` would need a separate config. Default to `jsdom`; route tests opt into Node with a `@jest-environment node` docblock. Map `@/*` to `src/*`.

- [ ] **Step 3: Add a smoke test and run it**

`smoke.test.ts` asserts `expect(1 + 1).toBe(2)`. Run the Global Constraints test command. Expected: 1 passed.

- [ ] **Step 4: Add CI**

`.github/workflows/test.yml` runs on pull requests to `develop` and `main`: `npm ci`, `npx prisma generate`, `npx tsc --noEmit`, `npm run test:ci`, on Node 22.

- [ ] **Step 5: Correct `docs/testing.md`**

Replace the "already includes" claim and the `ts-jest` config with what now exists. Update the stale `Canvas`, `ThemeEditor` and API examples to the current props, using a plain `new Request(url)` for route tests in place of `node-mocks-http`.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json jest.config.js jest.setup.ts .github/workflows/test.yml src/lib/__tests__/smoke.test.ts docs/testing.md
git commit -m "chore: add Jest, React Testing Library and CI"
```

## Task 2: Content model and rules

**Files:**
- Modify: `src/types/store.ts`
- Create: `src/lib/storeContent.ts`, `src/lib/__tests__/storeContent.test.ts`

**Interfaces:**
- Produces, in `src/types/store.ts`:

```ts
export type LinkTarget = { kind: 'page'; pageId: string } | { kind: 'url'; href: string };
export interface HeroProps { title: string; subtitle: string; buttonLabel: string; buttonLink: LinkTarget | null; align: 'left' | 'center' }
export interface TextBlockProps { heading: string; content: string }
export interface ProductGridProps { heading: string; showSearch: boolean }
export interface ContactFormProps { heading: string; intro: string }
export type StoreComponent =
  | { id: string; position: number; type: 'HERO'; props: HeroProps }
  | { id: string; position: number; type: 'TEXT_BLOCK'; props: TextBlockProps }
  | { id: string; position: number; type: 'PRODUCT_GRID'; props: ProductGridProps }
  | { id: string; position: number; type: 'CONTACT_FORM'; props: ContactFormProps };
export interface StorePage { id: string; title: string; slug: string; components: StoreComponent[] }
export interface NavLink { id: string; label: string; target: LinkTarget }
export interface StoreNavigation { style: 'navbar' | 'sidebar'; brand: string; links: NavLink[] }
export interface StoreDraft { components: StoreComponent[]; theme: StoreTheme; pages: StorePage[]; navigation: StoreNavigation | null }
```

- Produces, in `src/lib/storeContent.ts`:
  - `HOME_PAGE_ID = 'home'`
  - `createComponent(type: ComponentType, id: string, position: number): StoreComponent`
  - `normalizeComponents(raw: unknown): StoreComponent[]`: fills missing props, drops unknown block types
  - `normalizePages(raw: unknown): StorePage[]`
  - `normalizeNavigation(raw: unknown): StoreNavigation | null`
  - `safeHref(href: string): string | null`
  - `slugify(title: string, taken: string[]): string`
  - `resolveLink(target: LinkTarget, pages: StorePage[], basePath: string): { href: string; external: boolean } | null`
  - `removePage(draft: StoreDraft, pageId: string): StoreDraft`
  - `validateContent(input: { layout: unknown; pages?: unknown; navigation?: unknown }): { ok: true; layout: StoreComponent[]; pages?: StorePage[]; navigation?: StoreNavigation | null } | { ok: false; error: string }`

Limits: 20 pages, 100 blocks per page, 12 links. Export the limits so the UI can stop owners reaching them; the block palette disables its Add buttons at the limit. Lengths: labels and brand 40, titles and headings 120, subtitle and intro 240, content 5000. When `pages` or `navigation` is absent from the input, it stays absent in the result.

- [ ] **Step 1: Write the failing tests**

```ts
test('legacy hero keeps its title and gains empty settings', () => {
  expect(normalizeComponents([{ id: 'h', type: 'HERO', props: { title: 'Mine' }, position: 0 }])[0].props)
    .toEqual({ title: 'Mine', subtitle: '', buttonLabel: '', buttonLink: null, align: 'center' });
});
test('safeHref allows only web and mail links', () => {
  expect(safeHref(' https://a.example/x ')).toBe('https://a.example/x');
  expect(safeHref('mailto:a@b.example')).toBe('mailto:a@b.example');
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', '/x', 'a.example']) expect(safeHref(bad)).toBeNull();
});
test('slugify is unique, reserves preview and survives non-latin titles', () => {
  expect(slugify('About Us!', [])).toBe('about-us');
  expect(slugify('About Us', ['about-us'])).toBe('about-us-2');
  expect(slugify('Preview', [])).toBe('preview-2');
  expect(slugify('关于', [])).toBe('page');
});
test('resolveLink hides links to missing pages and unsafe URLs', () => {
  const pages = [{ id: 'p1', title: 'About', slug: 'about', components: [] }];
  expect(resolveLink({ kind: 'page', pageId: 'p1' }, pages, '/store/K')).toEqual({ href: '/store/K/about', external: false });
  expect(resolveLink({ kind: 'page', pageId: HOME_PAGE_ID }, pages, '/store/K')).toEqual({ href: '/store/K', external: false });
  expect(resolveLink({ kind: 'page', pageId: 'gone' }, pages, '/store/K')).toBeNull();
  expect(resolveLink({ kind: 'url', href: 'javascript:alert(1)' }, pages, '/store/K')).toBeNull();
});
test('removePage removes the page plus nav links and hero buttons pointing at it', () => { /* assert on all three places, including a hero on another page */ });
test('validateContent rejects unsafe links, over-limit content and duplicate slugs', () => { /* one expect per rule, asserting ok: false */ });
test('validateContent accepts a legacy layout with no pages or navigation', () => { /* result has no pages or navigation keys */ });
```

- [ ] **Step 2: Run the tests and confirm they fail** on the missing module.

- [ ] **Step 3: Implement `src/types/store.ts` and `src/lib/storeContent.ts`.** Remove `StoreLayout` if `grep` shows it's unused.

- [ ] **Step 4: Run tests and `tsc`.** `tsc` will flag the block props in `Canvas` and `ComponentRenderer`. Add the minimum narrowing to compile; Task 5 replaces that code.

- [ ] **Step 5: Commit**

```bash
git add src/types/store.ts src/lib/storeContent.ts src/lib/__tests__/storeContent.test.ts src/components/builder/Canvas.tsx src/components/builder/ComponentRenderer.tsx
git commit -m "feat: add typed block settings, pages and navigation model"
```

## Task 3: Schema and API

**Files:**
- Modify: `prisma/schema.prisma`, `src/app/api/store/layout/route.ts`, `src/app/api/store/published/route.ts`
- Test: `src/app/api/store/__tests__/layout.test.ts`, `src/app/api/store/__tests__/published.test.ts`

**Interfaces:**
- Consumes: `validateContent` (Task 2).
- Produces:
  - `GET /api/store/layout` → `{ layout, theme, pages, navigation }`
  - `POST /api/store/layout` accepts optional `pages` and `navigation`, and returns `400 { error }` when invalid
  - `GET /api/store/published` → `{ layout, theme, pages, navigation, publishedAt }`
  - `POST /api/store/published` also copies pages and navigation

- [ ] **Step 1: Write the failing tests** (Prisma mocked with `jest.mock('@/lib/db/prisma')`)

- `POST layout rejects a javascript: nav link with 400 and writes nothing`
- `POST layout without pages or navigation leaves those columns out of the update`
- `POST layout with a legacy hero payload still returns 200`
- `POST published copies layout, theme, pages and navigation in one update`
- `POST published with an empty home layout still returns 400 "Add at least one block before publishing."`
- `GET published returns pages [] and navigation null for a store published before this phase`
- `GET published returns the snapshot, not newer draft pages`

- [ ] **Step 2: Run the tests and confirm they fail.**

- [ ] **Step 3: Add the columns to `Store`**

```prisma
pages               Json  @default("[]")
navigation          Json?
publishedPages      Json?
publishedNavigation Json?
```

Run `docker compose exec app npx prisma db push`, then `docker compose restart app`.

- [ ] **Step 4: Update both routes.** Use `Prisma.DbNull` when storing a null navigation. The empty-publish guard still checks only the Home layout.

- [ ] **Step 5: Run tests and `tsc`, then commit**

```bash
git add prisma/schema.prisma src/app/api/store
git commit -m "feat: store and publish pages and navigation"
```

## Task 4: One draft, with coalesced saves

Today a save is queued for every change, so typing would build a long backlog that Publish has to wait through. Also, `saveStore(components, theme)` makes every caller pass both values, which invites stale data.

**Files:**
- Modify: `src/hooks/useStoreLayout.ts`, `src/hooks/usePublishedStore.ts`, `src/app/page.tsx`, `src/components/builder/Canvas.tsx`, `src/components/builder/ThemeEditor.tsx`, `src/app/store/[publicKey]/preview/page.tsx`
- Test: `src/hooks/__tests__/useStoreLayout.test.tsx`, `src/components/builder/__tests__/ThemeEditor.test.tsx`

**Interfaces:**
- Consumes: `normalizeComponents`, `normalizePages`, `normalizeNavigation`, `StoreDraft` (Task 2); the Task 3 responses.
- Produces:
  - `useStoreLayout(publicKey)` returns `{ components, theme, pages, navigation, updateDraft: (patch: Partial<StoreDraft>) => void, flushSaves, refreshDraft, isLoading, loadError, retryLoad, saveError: string | null }`. `setComponents`, `setTheme` and `saveStore` are removed. `saveError` holds the server's message for the latest failed save and clears on the next success; the builder shows it with a Try again button that calls `flushSaves`.
  - `usePublishedStore(publicKey)` also returns `pages` and `navigation`.
  - `Canvas` props: `{ publicKey, components, onChange: (components: StoreComponent[]) => void, theme, pages, isLoading, products, productsLoading }`.
  - `ThemeEditor` props: `{ theme, onChange: (theme: StoreTheme) => void }`.

- [ ] **Step 1: Write the failing hook tests** (`renderHook`, mocked `fetch`, controllable promises)

- `three updates during an in-flight save send exactly one more POST, containing the latest values`
- `flushSaves resolves only after the newest edit has been accepted`
- `flushSaves right after an update includes that update`
- `a failed save followed by flushSaves retries the latest draft once`
- `updateDraft sends nothing after a failed load`
- `changing publicKey lets the previous wallet's pending save finish under its own key, without touching the new draft`
- `reconnecting the same wallet loads the draft only after its previous saves finish`
- `a rejected save exposes the server's message in saveError, and the next success clears it`
- `a patch to theme keeps a components change made just before it`
- `a legacy layout loads with normalized props, the save doesn't change the title, and the POST body passes the real validateContent`

- [ ] **Step 2: Run the tests and confirm they fail.**

- [ ] **Step 3: Rewrite the hook's save path**

Hold the latest draft in a ref so patches never merge into stale values. Allow one POST in flight and one pending payload; a new edit replaces the pending payload. `flushSaves` keeps its contract from `docs/superpowers/archive/plans/2026-11-04-store-publish-preview.md`, including the single retry and the load gate. `refreshDraft` compares the whole draft. Keep the existing `loadedKey`/`failedKey` logic and the comments explaining it.

- [ ] **Step 4: Update the callers.** `page.tsx` passes `updateDraft` through. The `ThemeEditor` test asserts `onChange` fires with the full new theme. Keep behavior otherwise unchanged: home blocks only until Task 6.

- [ ] **Step 5: Run tests and `tsc`, then commit**

```bash
git add src/hooks src/app/page.tsx src/components/builder/Canvas.tsx src/components/builder/ThemeEditor.tsx src/components/builder/__tests__ "src/app/store/[publicKey]/preview/page.tsx"
git commit -m "refactor: route draft edits through updateDraft with coalesced saves"
```

## Task 5: Block settings

**Files:**
- Create: `src/components/builder/BlockSettings.tsx`, `src/components/builder/LinkPicker.tsx`, `src/components/builder/__tests__/BlockSettings.test.tsx`, `src/components/builder/__tests__/ComponentRenderer.test.tsx`
- Modify: `src/components/builder/ComponentRenderer.tsx`, `src/components/builder/ProductGridBlock.tsx`, `src/components/builder/ContactFormBlock.tsx`, `src/components/builder/Canvas.tsx`, `src/components/storefront/StorefrontView.tsx`

**Interfaces:**
- Consumes: `createComponent`, `resolveLink`, `safeHref` (Task 2); `Canvas.onChange` (Task 4).
- Produces:
  - `BlockSettings({ component, pages, onChange: (component: StoreComponent) => void })`
  - `LinkPicker({ value: LinkTarget | null, pages, onChange: (target: LinkTarget | null) => void })`: choose none, one of the store's pages (including Home), or an outside address. Shows `Enter a full address starting with https:// or mailto:` when `safeHref` rejects the text, and doesn't call `onChange` with the unsafe value.
  - `ComponentRenderer` gains `pages: StorePage[]` and `basePath: string`.
  - `StorefrontView` gains `pages` and `basePath`, and adds nothing else in this task. Pass `basePath` as `/store/{publicKey}` or `/store/{publicKey}/preview`.
  - `ProductGridBlock` gains `heading: string` and `showSearch: boolean`; `ContactFormBlock` gains `heading: string` and `intro: string`.

- [ ] **Step 1: Write the failing tests**

- `hero renders title, subtitle and a button link to the resolved address`
- `hero with an empty title renders no invented text` (likewise for text blocks: remove the `Welcome to my Store` and `Custom Text Block` fallbacks)
- `hero hides its button when the label is empty or the link doesn't resolve`
- `hero with a stored javascript: link renders no anchor with that href`
- `an outside hero button opens in a new tab with rel="noopener noreferrer"`
- `text block preserves line breaks via whitespace-pre-wrap`
- `product grid hides search when showSearch is false, and shows its heading`
- `contact form shows the configured heading and intro`
- `BlockSettings typing in Hero title calls onChange with only that field changed`
- `LinkPicker rejects javascript: and doesn't call onChange`
- `every BlockSettings field has an associated label` (`getByLabelText`)

- [ ] **Step 2: Run the tests and confirm they fail.**

- [ ] **Step 3: Implement.** The hero button uses fixed `bg-white text-slate-900`, because it sits on the owner's primary color. Use `next/link` for internal links. In `Canvas.SortableItem`, add an `Edit` button with `aria-expanded`, and render `BlockSettings` beneath the block. Keep drag listeners on the handle only. Only one block is open at a time. New blocks start open. `createComponent` supplies defaults: Hero title `New Hero Title`, Text content `Edit this text...`, Product grid `showSearch: true`, Contact form heading `Contact Us`.

- [ ] **Step 4: Run tests and `tsc`, then commit**

```bash
git add src/components/builder src/components/storefront/StorefrontView.tsx "src/app/store/[publicKey]"
git commit -m "feat: add editable settings for every block"
```

## Task 6: Pages

**Files:**
- Create: `src/components/builder/PageManager.tsx`, `src/components/storefront/PublishedStorefront.tsx`, `src/components/storefront/PreviewStorefront.tsx`, `src/app/store/[publicKey]/[slug]/page.tsx`, `src/app/store/[publicKey]/preview/[slug]/page.tsx`, plus tests in `src/components/builder/__tests__/PageManager.test.tsx` and `src/components/storefront/__tests__/StorefrontView.test.tsx`
- Modify: `src/app/page.tsx`, `src/components/storefront/StorefrontView.tsx`, `src/app/store/[publicKey]/page.tsx`, `src/app/store/[publicKey]/preview/page.tsx`, `src/components/builder/PublishPanel.tsx`

**Interfaces:**
- Consumes: `slugify`, `removePage`, `HOME_PAGE_ID` (Task 2); `updateDraft` (Task 4).
- Produces:
  - `PageManager({ draft, activePageId, onSelect: (id: string) => void, onChange: (patch: Partial<StoreDraft>) => void }: { draft: StoreDraft; activePageId: string; onSelect: (id: string) => void; onChange: (patch: Partial<StoreDraft>) => void })`
  - `PublishPanel` gains an optional `previewSlug?: string`, used to build its Preview link.
  - `PublishedStorefront({ publicKey, slug }: { publicKey: string; slug?: string })`
  - `PreviewStorefront({ publicKey, slug }: { publicKey: string; slug?: string })`
  - `StorefrontView` gains `pageNotFound: boolean`. Its `components` prop always means the blocks of the current page.

Move the bodies of the two existing route files into these components, so each route is one line of rendering. Keep the existing loading, error, banner, refetch and feedback behavior unchanged.

- [ ] **Step 1: Write the failing tests**

- `adding a page calls onChange with a generated slug and selects it`
- `adding a page titled like an existing one gets a unique slug`
- `renaming a page keeps its slug`
- `Home has no rename or delete control`
- `deleting asks for confirmation first; cancel changes nothing`
- `deleting uses removePage and returns selection to Home`
- `an unknown slug shows "We couldn't find that page." with a link to basePath`
- `an empty extra page shows "This page doesn't have any content yet."`
- `an unpublished store still shows "This store hasn't been set up yet."`

- [ ] **Step 2: Run the tests and confirm they fail.**

- [ ] **Step 3: Implement.** `page.tsx` holds `activePageId` in local state and passes the active page's blocks to `Canvas`, writing changes back to `components` for Home or into `pages` for others. Show the active page's name above the canvas. `PublishPanel`'s Preview link previews the active page.

- [ ] **Step 4: Run tests and `tsc`, then commit**

```bash
git add src/app src/components/builder src/components/storefront
git commit -m "feat: add multiple pages to a store"
```

## Task 7: Navbar and sidebar

**Files:**
- Create: `src/components/storefront/StoreNavigation.tsx`, `src/components/builder/NavigationEditor.tsx`, plus tests in `src/components/storefront/__tests__/StoreNavigation.test.tsx` and `src/components/builder/__tests__/NavigationEditor.test.tsx`
- Modify: `src/components/storefront/StorefrontView.tsx`, `src/components/storefront/PublishedStorefront.tsx`, `src/components/storefront/PreviewStorefront.tsx`, `src/app/page.tsx`

**Interfaces:**
- Consumes: `resolveLink` (Task 2), `LinkPicker` (Task 5), `pages` and `navigation` from the hooks (Task 4).
- Produces:
  - `StoreNavigation({ navigation, pages, basePath, activeSlug, theme })`
  - `NavigationEditor({ navigation, pages, onChange: (navigation: StoreNavigation | null) => void })`
  - `StorefrontView` gains `navigation: StoreNavigation | null` and `activeSlug: string | null`.

- [ ] **Step 1: Write the failing tests**

- `renders a nav landmark labelled "Store navigation" with the brand and links`
- `the current page's link has aria-current="page"`
- `a link to a missing page isn't rendered`
- `a stored javascript: link isn't rendered`
- `an outside link opens in a new tab with rel="noopener noreferrer"`
- `preview links stay under /preview`
- `no navigation and no brand renders nothing`
- `navbar and sidebar styles render different layouts` (assert on the `data-style` attribute)
- `editor: add, edit, move up, move down and remove a link each call onChange with the expected list`
- `editor: choosing None calls onChange(null)`
- `editor: Add link is disabled at the 12-link limit`

- [ ] **Step 2: Run the tests and confirm they fail.**

- [ ] **Step 3: Implement.** Use `theme.backgroundColor` and `theme.textColor`, with `theme.primaryColor` for the border and active underline, so every preset stays readable. Links wrap rather than overflow. The sidebar is `w-56` from the `md` breakpoint and stacks above content below it. Place `NavigationEditor` and `PageManager` in the builder's left column after `PublishPanel`. Reordering uses Move up and Move down buttons, which also work by keyboard.

- [ ] **Step 4: Browser check with a real headless browser**

Seed wallet state in localStorage (persist key in `src/store/authStore.ts`) with a dedicated test key. Confirm, reporting actual results:
1. Edit a hero title; the canvas updates, and the public page doesn't change until Publish.
2. Type quickly and click Publish at once; the snapshot has the full text.
3. Add an About page and a navbar link; preview shows them, the public page doesn't. Publish; the link works on the public page.
4. Switch to sidebar at desktop and mobile widths, with no horizontal scroll.
5. Delete About and publish; the link is gone and the old address shows the not-found message.
6. `GDEMOSTORE...` sample store's public page renders as before.

Delete only rows you created. Don't run `docker compose down -v`. Don't commit test scripts.

- [ ] **Step 5: Run tests and `tsc`, then commit**

```bash
git add src/app/page.tsx src/components/storefront src/components/builder
git commit -m "feat: add configurable navbar and sidebar navigation"
```
