# Landing Page and Wallet Navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Give first-time visitors an attractive landing page that shows what the platform offers, and move the wallet control into a site header that is present before and after connecting.

**Architecture:** Three new presentational components under `src/components/site/` (`WalletButton`, `SiteHeader`, `LandingPage`) take their data as props; `src/app/page.tsx` keeps the single `useStellarWallet` instance and passes one `WalletState` object to the header and the landing call to action. A small hook waits for the stored session to load so a connected visitor never sees the landing page flash.

**Tech Stack:** Next.js 14, TypeScript (strict, no `any`), Tailwind, shadcn/Radix UI, heroicons and lucide-react, Zustand (existing auth store), Jest + Testing Library, Playwright + axe.

**Spec:** `docs/superpowers/archive/specs/2026-11-12-landing-and-wallet-nav-design.md`.

## Global Constraints

- Branch `feature/landing-wallet-nav`, stacked on `feature/store-type-templates` (unmerged earlier work). Conventional commits. One commit per task; the pre-commit `npm run test:ui` runs, no `SKIP_UI_CHECK`.
- Strict TypeScript, no `any`. Tailwind literals. shadcn primitives where one exists. No new dependencies (a disclosure menu is built from a button and a list; Radix dropdown is not installed).
- The wallet connection logic (`useStellarWallet`, `authStore`) is not changed in behaviour; the stored session key `sorocart-auth-storage` and its shape stay.
- The header is static, not sticky. Public store pages are untouched.
- Copy is plain and descriptive: no claims about fees, speed, uptime or prices; no outside website or product names except the wallet (Freighter, linking to `https://www.freighter.app/`) and the Stellar network.
- Landmarks: one `<header>` (banner), one `<main id="main">`, one `<footer>`; one `<h1>` on the page; a "Skip to content" link is the first focusable element. Images are decorative (`alt=""`).
- Every user-visible change has a browser test; screenshots are never committed; `npm run test:ui` passes before every commit.

## Review Focus

- **No flash for connected visitors.** With a stored session, the landing page never renders, not even for one frame; before the session is read neither the landing page nor the builder shows.
- **Wallet errors and double clicks.** Freighter missing, denied or erroring shows the message next to the call to action and in the header's alert area, re-enables the button, and a second click while connecting opens no second prompt (button disabled, `aria-busy`).
- **Menu keyboard behaviour.** The connected chip opens a menu with `aria-expanded`; Escape closes it and returns focus to the chip; Tab out or an outside click closes it; Copy address reports success or failure without throwing when the clipboard is unavailable.
- **Small screens and long content.** At 375 px the header (brand, wallet control, dark toggle) fits on one row without sideways scroll; a 56-character address is shortened; the template cards and steps stack.
- **Builder unaffected.** At 1280 px the three-pane builder, its sticky library and settings panes and the pinned Publish panel keep working under the new header; disconnecting from the header returns to the landing page and loses nothing that was already saved.

---

### Task 1: Wallet button and site header

**Files:**
- Create: `src/components/site/WalletButton.tsx`, `src/components/site/SiteHeader.tsx`, `src/lib/shortAddress.ts`
- Test: `src/lib/__tests__/shortAddress.test.ts`, `src/components/site/__tests__/WalletButton.test.tsx`, `src/components/site/__tests__/SiteHeader.test.tsx`

**Interfaces:**
- Produces: `shortAddress(key: string, edge?: number): string` (default edge 6; returns the key unchanged when it is at most `2 * edge + 3` characters, otherwise `first…last` with a real ellipsis character). `interface WalletState { isConnected: boolean; publicKey: string | null; isLoading: boolean; error: string | null; onConnect: () => void; onDisconnect: () => void }` exported from `WalletButton.tsx`. `WalletButton(props: { wallet: WalletState })`. `SiteHeader(props: { wallet: WalletState; darkMode: boolean; onToggleDarkMode: () => void })`.
- `WalletButton` disconnected: a button "Connect wallet" (shows "Connecting..." and is `disabled` with `aria-busy="true"` while `isLoading`), and below/next to it a `role="alert"` with `wallet.error` when set. Connected: a chip button with the short address and a chevron, `aria-haspopup="menu"`, `aria-expanded`; the menu (`role="menu"`) has two `role="menuitem"` buttons, "Copy address" (writes `publicKey` to the clipboard; announces "Address copied" or "Could not copy" in a `role="status"`; never throws when `navigator.clipboard` is missing) and "Disconnect" (calls `onDisconnect`, closes the menu). Escape closes and returns focus to the chip; an outside pointer-down or focus leaving the menu closes it; ArrowDown/ArrowUp move between items.
- `SiteHeader` renders a "Skip to content" link (`href="#main"`, visually hidden until focused) first, then `<header>` with the brand link "SoroCart" (to `/`), a `<nav aria-label="Primary">` with anchors "How it works" (`#how-it-works`), "Templates" (`#templates`) and "Features" (`#features`) only when `!wallet.isConnected` (hidden below `md`, since the page is one scroll), the dark-mode toggle (a button with `aria-label="Toggle dark mode"` and `aria-pressed={darkMode}`, sun/moon icons as the page uses today) and the `WalletButton`.

- [x] **Step 1: Write the failing tests:** `shortAddress`: returns short keys unchanged; shortens a 56-character key to `GABCDE…UVWXYZ` for edge 6; honours a custom edge; never returns something longer than the input. `WalletButton`: disconnected shows "Connect wallet" and calls `onConnect` once on click; while loading it is disabled, reads "Connecting..." and has `aria-busy`; an error appears in a `role="alert"`; connected shows the short address, not the full key, in the chip; click opens the menu (`aria-expanded` true, two menuitems); Escape closes and refocuses the chip; clicking outside closes; "Disconnect" calls `onDisconnect` and closes; "Copy address" writes the full key to a mocked `navigator.clipboard.writeText` and announces "Address copied"; a rejected or missing clipboard announces "Could not copy" and does not throw; ArrowDown moves focus to the next item. `SiteHeader`: the skip link is the first tab stop and targets `#main`; one banner landmark and a "Primary" navigation; the three anchors show when disconnected and are absent when connected; the dark toggle calls `onToggleDarkMode` and reflects `aria-pressed`; the brand link is present.
- [x] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/shortAddress.test.ts src/components/site`. Expected: FAIL (modules missing).
- [x] **Step 3: Implement** the three files. Disclosure menu built from `button` + `ul`, no new dependency; ids from `useId`.
- [x] **Step 4: Run to see them pass.** Same command; then `npx tsc --noEmit`. (These components are not rendered by the app until Task 3, so this task adds no browser test; Task 4 covers the visible result.)
- [x] **Step 5: Commit** `feat: add the site header and wallet button`.

### Task 2: Landing page

**Files:**
- Create: `src/components/site/LandingPage.tsx`
- Test: `src/components/site/__tests__/LandingPage.test.tsx`

**Interfaces:**
- Consumes: `WalletState` (Task 1); `STORE_TEMPLATES` from `src/lib/templates.ts` (`id`, `name`, `description`, `thumbnail`); the wallet-state shape only, no hooks.
- Produces: `LandingPage(props: { wallet: WalletState })`. Sections in order, each a `<section>` with a heading and the anchor id noted:
  1. Hero (no id): the page's only `<h1>`, "Build your own online store in minutes" (the exact words are the owner's to change; keep it a plain promise with no numbers), a one-sentence subline ("Pick a ready-made template, arrange blocks by dragging them, and accept payments in Stellar assets. Your wallet is your login."), the primary button "Connect wallet" (calls `wallet.onConnect`; disabled with `aria-busy` while `wallet.isLoading`), the wallet error in a `role="alert"` when present, and a secondary link "See how it works" to `#how-it-works`. A decorative illustration built with CSS/SVG (no external images).
  2. `id="how-it-works"` "How it works": three numbered steps as an ordered list: "Connect your wallet", "Choose a template and make it yours", "Publish and share your store".
  3. `id="templates"` "Start from a template": one card per template in `STORE_TEMPLATES` except Blank (name, description, decorative thumbnail `<img alt="" loading="lazy">` when `thumbnail` is set), as a list, responsive grid; no per-card action (the cards are informational).
  4. `id="features"` "Everything you need": a grid of six feature cards (title + one sentence): drag-and-drop builder; ready-made templates and sample products; installable on your phone (the app is a PWA); payments in Stellar assets; sign in with your wallet, no passwords; a contact form and newsletter sign-up. Icons from heroicons, `aria-hidden`.
  5. Wallet help ("New to wallets?"): text that a Freighter wallet extension is needed to connect, a link "Get the Freighter extension" to `https://www.freighter.app/` (`target="_blank" rel="noopener noreferrer"`, with an sr-only "(opens in a new tab)").
  6. Closing call to action: heading "Ready to open your store?" and a second "Connect wallet" button wired like the first.
  The root element carries `data-landing` (used by Task 4's flash test). Sections use heading levels h2 for sections, h3 for card titles.

- [x] **Step 1: Write the failing tests:** renders exactly one `h1` and the section headings in order with the anchor ids; both "Connect wallet" buttons call `onConnect`; both are disabled with `aria-busy` while loading; an error shows in a `role="alert"` (once per call-to-action area is fine, but never duplicated inside one button group); the template list contains every template in `STORE_TEMPLATES` except Blank and shows its name and description (derived from `STORE_TEMPLATES` in the test, so the test follows the collection) and thumbnails have `alt=""`; the three steps are an ordered list of three items; the Freighter link has the exact `href`, `rel` and an accessible hint that it opens in a new tab; no element in the page contains the words "free", "cheap", "fast" or "guarantee" (a guard for the no-promises rule, over `container.textContent` with word boundaries); the root has `data-landing`.
- [x] **Step 2: Run to see them fail.** `npx jest src/components/site/__tests__/LandingPage.test.tsx`. Expected: FAIL.
- [x] **Step 3: Implement** `LandingPage`. Dark-mode classes on every surface; layout max width about `max-w-6xl`; the hero stacks on phones. All class strings are literals.
- [x] **Step 4: Run to see them pass.** Same command; then `npx tsc --noEmit`. (Not rendered by the app until Task 3; Task 4 covers it in the browser.)
- [x] **Step 5: Commit** `feat: add the landing page`.

### Task 3: Wire the header and landing page into the app

**Files:**
- Create: `src/hooks/useAuthHydrated.ts`
- Modify: `src/app/page.tsx`
- Test: `src/hooks/__tests__/useAuthHydrated.test.tsx`, `src/app/__tests__/page.test.tsx`

**Interfaces:**
- Consumes: `SiteHeader`, `LandingPage`, `WalletState` (Tasks 1-2); `useAuthStore.persist` (zustand persist API: `hasHydrated()`, `onFinishHydration`, `rehydrate()`).
- Produces: `useAuthHydrated(): boolean` — false on the first render, true once the persisted session has been read (it calls `useAuthStore.persist.rehydrate()` itself and returns true immediately if `hasHydrated()`); `page.tsx` stops calling `rehydrate()` directly.
- `page.tsx` changes: build one `wallet: WalletState` from `useAuthStore` and `useStellarWallet` (`onConnect: connectFreighter`, `onDisconnect: handleDisconnect`); render `<SiteHeader wallet darkMode onToggleDarkMode />` above everything; while `!hydrated` render only the header and an empty `<main id="main" tabIndex={-1} aria-busy="true">` (no landing, no builder); when hydrated and disconnected render `<main id="main"><LandingPage wallet /></main>`; when connected render the existing builder inside `<main id="main" tabIndex={-1}>`; remove the old in-body "SoroCart Builder" header and dark-mode button, the big "SoroCart" `h1` and tagline, the Connect/"Connected:" block and the "Please connect your wallet" hint. The builder keeps its own `h2`s ("Editing: ..."); the builder page has no `h1` of its own now, so give the builder column a visually hidden `<h1>` "SoroCart builder". Keep the page wrapper's background and padding behaviour for the wide layout (do not add a sticky header; do not change `wide` class logic). The footer: a small `<footer>` under the landing page only ("SoroCart: a store builder on the Stellar network.").

- [x] **Step 1: Write the failing tests:** hook: `returns false first, then true after the persisted state is read`; `returns true immediately when the store has already hydrated`; `rehydrate is called once`. Page: `before hydration neither the landing page nor the builder renders` (mock the hook false); `disconnected and hydrated shows the landing page and the header's Connect wallet`; `clicking either Connect wallet calls connectFreighter once`; `connected shows the builder and the short address in the header, with no landing content (query by data-landing)`; `Disconnect from the header menu calls handleDisconnect`; `the builder has exactly one h1 (visually hidden) and the landing page exactly one`; update the existing page tests that referenced the old title, button or hint, honestly (same behaviours, new queries).
- [x] **Step 2: Run to see them fail.** `npx jest src/hooks/__tests__/useAuthHydrated.test.tsx src/app/__tests__/page.test.tsx --runInBand`. Expected: FAIL.
- [x] **Step 3: Implement** the hook and the page changes.
- [x] **Step 4: Run to see them pass.** Same command; `npx tsc --noEmit`; then `npx playwright test smoke builder-layout a11y sidebar` and fix test queries that targeted the old landing markup honestly (smoke's `getByRole('heading', { name: /SoroCart/ })` still has to find a heading: the landing `h1` or the hidden builder `h1`).
- [x] **Step 5: Commit** `feat: show the landing page and move the wallet control into the header`.

### Task 4: Browser tests, accessibility, review shots and docs

**Files:**
- Create: `tests/e2e/landing.spec.ts`
- Modify: `tests/e2e/a11y.spec.ts` (landing scans), `docs/git-strategy.md` (Phase 14 list: `feature/landing-wallet-nav` done), `docs/testing.md` (spec list)

**Interfaces:**
- Consumes: the `owner` fixture and the auth storage injection in `tests/e2e/fixtures.ts` (stored session `{ state: { publicKey, isConnected: true }, version: 0 }` under `sorocart-auth-storage`), `noHorizontalOverflow` from `tests/e2e/helpers/layout.ts`, the shared axe helpers, `reviewShot` from `tests/e2e/helpers/review-shots.ts`.

- [x] **Step 1: Write the failing tests** (`landing.spec.ts`, both projects unless noted): `a visitor sees the hero, how it works, templates, features and wallet help, with one h1 and a Connect wallet button in the header and in the hero`; `the template section lists every template except Blank by name`; `header links scroll to their sections and the target heading is visible`; `Skip to content moves focus to main`; `Connect wallet with no wallet extension shows an error in an alert and the button works again` (the extension is absent in the test browser: if the API call waits longer than a few seconds, stub it with `page.addInitScript` so the call fails fast, and say so in a comment); `a stored session never renders the landing page` (an init script with a `MutationObserver` records whether any element with `[data-landing]` ever appeared; after the builder heading is visible the record must be false); `the header shows the shortened address when connected, the menu opens, Escape closes it and returns focus, and Disconnect returns to the landing page`; `Copy address` with a stubbed clipboard shows "Address copied"; `no sideways page scroll at 375 and 1280 px for the landing page and for the connected builder`; `the header fits on one row at 375 px` (all header children inside the viewport and the brand, wallet control and dark toggle on the same vertical band). `a11y.spec.ts`: the landing page in light and dark at 375 and 1280 px with the shared exception helper and no new exceptions; the open wallet menu scanned once.
- [x] **Step 2: Run to see them fail.** `npx playwright test landing a11y`. Expected: FAIL only where the new behaviour is missing; fix anything that is a real defect in Tasks 1-3 by reporting it (do not weaken the tests).
- [x] **Step 3: Look at it.** Take review shots (`reviewShot`, gitignored) of the landing page at 1280 and 375 px in light and dark, the header with the menu open, and the connected builder at 1280 px with the header above it; OPEN the PNGs, report what you see (hero hierarchy, spacing, contrast, thumbnails, header crowding, builder panes under the header) and fix visible problems; delete throwaway specs; never commit screenshots.
- [x] **Step 4: Run everything.** `npx tsc --noEmit && npm run test:ci && npm run test:e2e`. Expected: all pass.
- [x] **Step 5: Update the docs**, then commit `feat: cover the landing page and wallet header with browser tests, and document them`.

---

## Out of scope

Other wallets, changing the connection flow, a multi-page marketing site, analytics, a sticky header, public store headers, and the shared shadow and animation work (`feature/rich-ui-polish`).

## Continuation review (2026-11-12)

Tasks 1–3 were already committed at `7249f0d`. The continuation preserves the unfinished hydration/header regression tests and fixes the issues they expose: unavailable or corrupt storage could leave a blank shell, and the visitor wallet controls appeared before the stored session had loaded. A header placeholder now reserves room while hydration completes. The browser regression additionally exposed that Zustand omits the persistence API entirely when storage is blocked at store creation; the hook now handles that case too.

Task 4 adds `landing.spec.ts` and the landing/menu accessibility scans. The initial no-flash observer needed to store its result on `window`, because an init script runs before `document.documentElement` exists; it still observes all inserted nodes, including removed landing nodes.

Visual review: opened the desktop and phone landing images in light and dark, the open wallet menus and the desktop builder. The hero has a clear heading and primary action, sections have consistent spacing, all five template thumbnails render, text remains readable in dark mode, and the phone header fits one row. The desktop builder keeps its three columns under the full-width header, with Publish in the right column. Screenshots remain ignored.

Validation: the required pre-commit `npm run test:ui` passed with TypeScript clean, 64 unit suites / 1,167 tests passed, and 363 browser tests passed / 31 skipped. `npm run test:hooks` also passed. Implementation, browser coverage and docs were committed as `f3cfe2c` (`feat: verify landing and wallet navigation and harden hydration`). No screenshots were committed. Earlier test-first steps are represented by the existing commits and the failing regression tests, rather than re-running missing-module failures against implemented components.
