# Testing Guidelines for SoroCart Development

This document describes how to write and run tests for **every new feature** in the SoroCart codebase. It is referenced from the branching strategy and should be kept up‑to‑date.

---

## General Principles
- **Test‑driven development** is encouraged. Write the failing test first, then implement the feature to make it pass.
- Tests must run on the CI pipeline (GitHub Actions) and **must pass** before a PR can be merged.
- Use **Jest** as the test runner and **React Testing Library** for UI components.
- Keep tests fast; avoid real network calls. Mock external services (e.g., Stellar SDK, Prisma) when needed.

---

## Project Test Setup
Jest, React Testing Library and `@testing-library/jest-dom` / `user-event` are dev dependencies in `package.json`. Configuration lives in the repo root:

- `jest.config.js` uses `next/jest`, so SWC compiles TypeScript and JSX (`tsconfig.json` sets `jsx: preserve`, which is why `ts-jest` is not used). The default environment is `jsdom`, and `@/*` maps to `src/*`.
- `jest.setup.ts` imports `@testing-library/jest-dom` for matchers such as `toBeInTheDocument`.
- Tests are files named `*.test.ts` / `*.test.tsx` under `src/`, usually in a `__tests__` folder next to the code.
- API route tests run in Node instead of jsdom. Put this docblock at the very top of the file:
  ```ts
  /** @jest-environment node */
  ```

The app runs in Docker, so run tests there:
```bash
docker compose exec -T app npm run test:ci
docker compose exec -T app npx tsc --noEmit
```
After changing dependencies or the Prisma schema, rebuild with `docker compose up --build -d -V app` (`-V` refreshes the anonymous `node_modules` volume, which holds the generated Prisma client; never use `down -v`, which wipes the database).

### Lint

`npm run lint` runs `next lint --max-warnings 3` non-interactively (no prompt, because `.eslintrc.json` exists). The configuration extends `next/core-web-vitals` and `next/typescript` (which includes `@typescript-eslint/no-explicit-any` and `no-unused-vars`) from the exactly pinned `eslint@8.57.1` and `eslint-config-next@14.2.35`, matching the installed Next 14.2.35; ESLint 9 and Next 15 tooling are not used. Only `src/` is linted (Next's default directories). Baseline: 0 errors and three `@next/next/no-img-element` warnings (`ProductCard`, `ProductManager`, `StarterImagePicker`), which display owner-supplied image addresses that `next/image` could not optimize without configured hosts. The cap of 3 warnings makes any new warning fail the command; lower it when those are resolved. Do not add blanket `eslint-disable` comments. Run it on the host (`npm run lint`) or in Docker (`docker compose exec -T app npm run lint`).

CI (`.github/workflows/test.yml`) runs on pull requests to `develop` and `main`: the `test` job runs `npx tsc --noEmit`, `npm run lint`, `npm run test:ci` and `npm run test:hooks`; the `e2e` job runs the browser tests (see [UI check before every commit and in CI](#ui-check-before-every-commit-and-in-ci)).

### Running the app against an existing database
Use this when another checkout already runs Postgres on 5432. Copy the example, fill in the placeholders, then start only the app:
```bash
cp docker-compose.override.example.yml docker-compose.override.yml
docker compose up -d --no-deps app   # never plain `up`: it would start a second database and clash on 5432
```
`docker-compose.override.yml` is git-ignored and local only; Compose loads it automatically, so while it exists it silently changes every `docker compose up`. Delete it to return to the default setup.

### Owner's local Docker stack (`sorocart-local`)
On the owner's machine the project runs in Docker. Use this stack. Do not start the plain `docker-compose.yml` stack, and do not try to install dependencies on the host: the host `node_modules` is an empty, root-owned folder left behind by Compose.

- **Engine:** Docker Desktop, context `desktop-linux`. Start it with `systemctl --user start docker-desktop`. Starting Desktop makes `desktop-linux` the current context, and the owner's other projects run on the `default` engine. So prefix every SoroCart command with `DOCKER_CONTEXT=desktop-linux` and never change the global context.
- **Project and files:** `-p sorocart-local -f docker-compose.restore.local.yml`. The compose file is git-ignored and local only. It holds the database password: read the password from the container with `printenv POSTGRES_PASSWORD` and never copy it into docs or commits.
- **Data:** the `sorocart-local_postgres_data` volume, restored on 2026-12-02 from the checksum-verified `artifacts/backups/sorocart-20261124/postgres15-before-restore.tar.gz` (3 users, 3 stores, 12 products, 3 orders). Never run `docker compose down -v` or delete the volume; it is the only live copy.
- **Code in the container:** only `src/` is mounted, read-only, at `/app/src`. Everything else (`tests/`, `scripts/`, `prisma/`, `package.json`) is copied into the image when it is built. After changing such a file, copy it in (`docker compose ... cp <file> app:/app/<file>`) or rebuild. After a dependency or Prisma schema change, rebuild: `up -d --build app`. Each app start runs `prisma db push` against `sorocart`, so starting it is a schema change to the dev database.

```bash
export DOCKER_CONTEXT=desktop-linux
F="-p sorocart-local -f docker-compose.restore.local.yml"
docker compose $F up -d db && docker compose $F up -d --build app    # app on http://localhost:3000
docker compose $F exec -T app npx tsc --noEmit
docker compose $F exec -T app npm run lint
docker compose $F exec -T app npm run test:ci
```

**Isolated test database.** `sorocart_test` lives in the same `db` container. Create it and sync its schema from inside the stack, which you can do without psql on the host:
```bash
docker compose $F exec -T db psql -U postgres -d postgres -c 'CREATE DATABASE sorocart_test'   # once
PW=$(docker compose $F exec -T db printenv POSTGRES_PASSWORD | tr -d '\r')
URL="postgresql://postgres:${PW}@db:5432/sorocart_test?schema=public"
docker compose $F exec -T -e DATABASE_URL="$URL" app npx prisma db push --skip-generate
docker compose $F exec -T -e REFUND_DB_TEST_URL="$URL" app npx jest --runInBand src/lib/refunds/__tests__/concurrency.integration.test.ts
```

**Browser tests** run in a separate Playwright container (`Dockerfile.e2e`, `docker-compose.e2e.yml`), because the `app` image is Alpine, which Playwright's Chromium does not support. The checkout is mounted live, so do not edit source or tests during a run. The container runs as the host user (`UID`/`GID`, default 1000) and uses `sorocart_test` on the stack's `db`. Rebuild it after dependency or Prisma schema changes; `run --rm` discards the anonymous `node_modules` volume, so each run starts from the image. Keep the image tag in `Dockerfile.e2e` equal to the pinned `@playwright/test` version.
```bash
E="$F -f docker-compose.e2e.yml --profile e2e"
docker compose $E build e2e
docker compose $E run --rm e2e                                                   # the full `npm run test:ui`
docker compose $E run --rm e2e npx playwright test tests/e2e/refund-records.spec.ts   # selected specs
```
Run lint in the `app` container instead (it needs to write to the host's root-owned `.next`). The pre-commit hook runs the same full check in this container once the clone opts in (local git config, set on the owner's machine). It blocks the commit if Docker or the stack is down; start the stack and commit again, do not bypass it.
```bash
git config sorocart.uiCheckCompose "-p sorocart-local -f docker-compose.restore.local.yml -f docker-compose.e2e.yml --profile e2e"
git config sorocart.uiCheckDockerContext desktop-linux
```

---

## Example: Product merchandising

Coverage for `feature/product-merchandising` (category, featured, compare-at price, grid collections, sale display). Test files: `src/lib/__tests__/productInput.test.ts`, `productCollections.test.ts`, `src/app/api/store/__tests__/merchandising.test.ts`, `src/hooks/__tests__/useProducts.test.tsx`, the `ProductCard`, `ProductGridBlock`, `ProductGridSettings` and `ProductManager` component tests, and `tests/e2e/merchandising.spec.ts`.

### Passing example
A featured-only grid drops a product after a live product update, with no republish:
```ts
const star = await api.addProduct({ name: 'Star lamp', featured: true });
await api.addProduct({ name: 'Plain chair' });
await api.saveDraft({ components: ordered([grid({ source: 'featured' })]) });
await api.publish();
await page.goto(`/store/${publicKey}`);
await expect.poll(() => gridNames(page)).toEqual(['Star lamp']);

await api.patchProduct(star.id, { featured: false }); // product data is live
await page.reload();
await expect(page.getByText('No products in this collection.')).toBeVisible();
```

### Asserted rejection
A compare-at amount at or below the selling price cannot be saved, including a price-only edit above a stored compare-at amount. The test asserts the rejection and that the stored product is unchanged; it does not break the suite:
```ts
const mug = await api.addProduct({ name: 'Mug', priceAmount: 10, compareAtPrice: 15 });
for (const data of [{ compareAtPrice: 10 }, { compareAtPrice: 4 }, { priceAmount: 15 }, { priceAmount: 20 }]) {
  expect((await api.patchProduct(mug.id, data)).status()).toBe(400);
}
```

### Notes
- Price-pair edits lock the product row (`SELECT … FOR UPDATE`) inside the update transaction so concurrent edits cannot jointly produce an invalid pair. Serializable isolation was tried and rejected: it raised spurious conflicts between unrelated merchants.
- `GET /api/store/products` orders by creation time, so editing a product never moves it in the catalog.
- Price sorting across different asset codes compares the numbers only; there is no currency conversion.
- Browser tests that read client-rendered product lists must poll (`expect.poll`) rather than read once after navigation.

---

## Example: Testing the Drag-and-Drop Canvas
`Canvas` is a controlled component. The page owns the layout state (via a single `useStoreLayout()` call) and passes it down, so tests pass props directly and mock nothing.

### Passing Test
```tsx
// src/components/builder/__tests__/Canvas.test.tsx
import { render, screen } from '@testing-library/react';
import { Canvas } from '@/components/builder/Canvas';
import { THEME_PRESETS } from '@/lib/themePresets';
import { StoreComponent } from '@/types/store';

const components: StoreComponent[] = [
  { id: '1', type: 'HERO', props: { title: 'Test Store' }, position: 0 },
];

const renderCanvas = () =>
  render(
    <Canvas
      publicKey="GABC123"
      components={components}
      onChange={jest.fn()}
      theme={THEME_PRESETS[0].theme}
      pages={[]}
      isLoading={false}
      products={[]}
      productsLoading={false}
    />,
  );

test('renders hero component with title', () => {
  renderCanvas();
  expect(screen.getByText('Test Store')).toBeInTheDocument();
});
```
**Why it passes:** The `HERO` component's title is `Test Store`, and `ComponentRenderer` renders it inside an `h1`.

### Failing Test (shows a bug)
```tsx
test('renders hero component with title', () => {
  renderCanvas();
  expect(screen.getByText('Wrong Title')).toBeInTheDocument();
});
```
**Why it fails:** The canvas renders `Test Store`, not `Wrong Title`. The failing test highlights the mismatch, prompting a fix.

---

## Example: Testing the Theme Editor
`ThemeEditor` takes `theme`, `setTheme` and `saveTheme`. Its labels are not tied to inputs with `htmlFor`, so `getByLabelText` does not work; query the color inputs by selector. The first `input[type="color"]` is Primary Color.

### Passing Test
```tsx
// src/components/builder/__tests__/ThemeEditor.test.tsx
import { render, fireEvent } from '@testing-library/react';
import { ThemeEditor } from '@/components/builder/ThemeEditor';
import { THEME_PRESETS } from '@/lib/themePresets';

const theme = THEME_PRESETS[0].theme;

test('changing a color calls setTheme and saveTheme with the new theme', () => {
  const setTheme = jest.fn();
  const saveTheme = jest.fn();
  const { container } = render(<ThemeEditor theme={theme} setTheme={setTheme} saveTheme={saveTheme} />);
  const input = container.querySelector('input[type="color"]') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '#ff0000' } });
  expect(setTheme).toHaveBeenCalledWith({ ...theme, primaryColor: '#ff0000' });
  expect(saveTheme).toHaveBeenCalledWith({ ...theme, primaryColor: '#ff0000' });
});
```

### Failing Test (intentionally wrong expectation)
```tsx
test('does not save when a color is changed', () => {
  const saveTheme = jest.fn();
  const { container } = render(<ThemeEditor theme={theme} setTheme={jest.fn()} saveTheme={saveTheme} />);
  const input = container.querySelector('input[type="color"]') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '#ff0000' } });
  expect(saveTheme).not.toHaveBeenCalled(); // fails: every color change saves immediately
});
```
**Why it fails:** `updateTheme` always calls `saveTheme`. If the product decision changes (for example, debounced saving), this is the test to update.

---

## Example: Testing API Endpoints (Layout Persistence)
Route handlers take a standard `Request`, so build one with `new Request(url)`. Mock the Prisma client module, which exports `prisma`.

### Passing Test
```ts
/** @jest-environment node */
// src/app/api/store/layout/__tests__/route.test.ts
import { GET } from '@/app/api/store/layout/route';
import { prisma } from '@/lib/db/prisma';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    user: { upsert: jest.fn() },
    store: { upsert: jest.fn(), findFirst: jest.fn() },
  },
}));

test('GET returns empty layout for unknown user', async () => {
  (prisma.store.findFirst as jest.Mock).mockResolvedValue(null);
  const res = await GET(new Request('http://localhost/api/store/layout?publicKey=GABC'));
  expect(res.status).toBe(200);
  expect((await res.json()).layout).toEqual([]);
});
```

### Failing Test
A failing counterpart mocks `findFirst` to return a store with a layout but still asserts `layout` equals `[]`, so the test fails and surfaces the mismatch. Likewise, calling `GET` without a `publicKey` and expecting status `200` fails because the route returns `400`.

---

## How to Run the Full Test Suite
```bash
npm test                # runs Jest (watch mode when attached to a terminal)
npm run test:ci         # runs once, in band (used in CI)
```
Both scripts are defined in `package.json`.

---

## Checklist for Feature Branches
- [ ] Added/updated unit tests for new components or hooks.
- [ ] Added/updated integration tests for API routes.
- [ ] If the branch changes what a user sees: added/updated a browser test in `tests/e2e/`, and `npm run test:ui` passed before each commit (screenshots are never committed).
- [ ] All tests pass locally (`npm test`) and `npm run lint` reports no errors.
- [ ] CI pipeline runs the tests and reports success.
- [ ] Documented test cases (both passing and intentionally failing examples) in this file.

Following this guide ensures every new feature is well‑tested, reducing regressions and keeping the codebase reliable.

After dependency changes or a Prisma schema change, rebuild with `docker compose up --build -d -V app` because `node_modules` (which holds the generated Prisma client) is an anonymous volume: the container syncs the schema on start (`prisma db push --skip-generate`) but only generates the client when the image is built (never `docker compose down -v`; that would wipe the database). For local runs on the host, run `npx prisma generate` after a schema change.

---

## Browser tests (Playwright)
Jest (jsdom) cannot check layout, real pointer input or scrolling, so `tests/e2e/*.spec.ts` run the real app in Chromium. They run on the **host** (not in the `app` container), against a production build served on port 3100 and an isolated Postgres database.

```bash
npx playwright install chromium   # once per machine (CI uses `npx playwright install --with-deps chromium`)
docker compose up -d db        # only if you have no other Postgres on localhost:5432 (any container or install works)
scripts/test-db.sh             # creates sorocart_test if missing, then `prisma db push` into it
npm run test:e2e               # headless, `desktop` (1280x800) and `mobile` (375x667 touch) projects
npm run test:e2e:ui            # Playwright UI mode
```

- `scripts/test-db.sh` needs Postgres reachable on `localhost:5432` (any container or install). It uses `psql` if installed, otherwise `docker compose exec db psql`, and stops with "Could not reach Postgres" if neither works. It refuses to run unless the target database is exactly `sorocart_test`. Override the connection with `E2E_DATABASE_URL` (default `postgresql://postgres:postgres@localhost:5432/sorocart_test?schema=public`). `playwright.config.ts` enforces the same rule (`tests/e2e/helpers/test-db-url.ts`) and throws at load time for any other database name. The development database `sorocart` is never touched.
- Schema changes: the newsletter sign-up adds a `NewsletterSubscription` table (one row per store and lower-cased email). An existing database needs a one-time `npx prisma db push` to get it: `scripts/test-db.sh` does this for `sorocart_test`, and the Docker `app` container runs `prisma db push --skip-generate` on every start; run it by hand (with that database's `DATABASE_URL`) for any other database. The Prisma client must be regenerated too, or the new table's routes fail with 500 (and the Dashboard count shows 0): on the host run `npx prisma generate`; the `app` container generates its client only when the image is built, into the anonymous `node_modules` volume, so a restart is not enough and it must be rebuilt and recreated with `docker compose up --build -d -V app` (as after dependency changes; never `down -v`).
- Isolation from the dev app: Playwright builds into `.next-e2e` (`NEXT_DIST_DIR`) and serves on port 3100, so the dev server on port 3000 and its `.next` build keep running. A server already listening on 3100 is NOT reused by default, because it may have been built against another database. Set `E2E_REUSE_SERVER=1` to reuse one locally for faster reruns, only if you started it yourself against `sorocart_test`; CI always starts a fresh one.
- Artifacts (traces, failure screenshots) and review screenshots are saved under `test-results/` (reports in `playwright-report/`). They are git-ignored and **never committed**; there are no baseline images or pixel comparisons. Tests assert layout, computed styles and behaviour instead.

### Fixtures and helpers (`tests/e2e`)
- `import { test, expect } from './fixtures'` adds an `owner` fixture: `{ publicKey, page, api }`. `publicKey` is unique per test (`GTEST` + 51 random base32 characters). The page already has the wallet session seeded (the persisted `sorocart-auth-storage` entry is written before any navigation), so `/` opens connected. `api` (`helpers/store.ts`) wraps the real routes: `saveDraft`, `publish`, `addProduct`, `readPublic(slug?)`, `readDraft`. After the test, pass or fail, all of the owner's rows (including newsletter subscriptions, deleted before the store) are deleted through `helpers/db.ts` (`deleteOwner`, `ownerRowCount`; `subscriberCount` counts a store's newsletter rows), which only connects to a database that passes the `sorocart_test` guard.
- `helpers/layout.ts`: `rectOf`, `sameRow` (takes rects), `noHorizontalOverflow`, `computedStyle`, `dragWithMouse` (stepped mouse moves so dnd-kit's 5px activation distance is met; `beforeRelease` lets a test wait for the drop target to show before letting go), `contrastRatio`/`parseColor` (WCAG, computed `rgb()` colours).
- `helpers/blocks.ts`: block factories (`hero`, `textBlock`, `ordered`), locators for the builder canvas (`canvasGrid`, `canvasCell`, `canvasTitles`, `openBuilder`) and the public grid (`publicGrid`, `publicCell`), and `expectedSpanWidth` (the width a span should have in the measured grid).
- `helpers/builder.ts`: page and nav link factories (`storePage`, `pageLink`, `navbar`), locators for the builder's Pages and Navigation panels (`pagesPanel`, `pageChips`, `navigationPanel`, `navRows`, `navLabels`) and the storefront navigation (`storeNav`), and drag helpers for the sidebar lists (`scrollToCentre`, `inMiddleBand`, `isShifted`, which tells when a drop target has made way so a drag can release).
- Pointer drags keep their start and end points in the middle 60% of the viewport: dnd-kit auto-scrolls the window while the pointer is in the outer 20%, which moves the page under the pointer and drops on the wrong block.

### Accessibility, contrast and review screenshots
- `tests/e2e/products-page.spec.ts` covers the owner's products page: the link from the builder, loading by address, search and filters, the multi-line description, an axe scan in light and dark with the edit form open, layout and overflow, and the signed-out state.
- `tests/e2e/shopper-sign-in.spec.ts` and `shopper-caching.spec.ts` cover shopper sign-in: the full Google flow against a local fake Google server (`tests/e2e/helpers/fakeGoogleServer.mjs`, port 3101, started by `playwright.config.ts`; `fakeGoogle.setIdentity`/`setMode` take the test's `request`, and the fake keeps each test's choices in a cookie-keyed session so parallel tests never share them), staying signed in, sign-out, per-store accounts, denied consent, a slow Google, markup in names, accessibility and overflow, the hidden owner preview, and that shopper API responses are never served from a service-worker cache. See [shopper authentication](shopper-authentication.md).
- `tests/e2e/shopper-cart.spec.ts` and `shopper-checkout.spec.ts` cover the cart and checkout: guest and signed-in carts and the cross-device cart, stock limits, price/stock changes and deleted products after adding, checkout validation and the confirmation page, a real two-shopper race for the last unit against Postgres, order isolation between shoppers and stores, tampered request bodies, markup in contact details, accessibility in light and dark and phone-width overflow; `shopper-caching.spec.ts` also checks that cart, order and their pages are never served from a service-worker cache. See [shopper cart and orders](shopper-cart-and-orders.md).
- `tests/e2e/owner-orders.spec.ts` covers the owner's Orders page: orders placed by real shopper flows, newest first with contact details, Mark fulfilled, Cancel with confirmation and exactly-once stock return (including two cancels at once and a deleted product), other owners and shoppers being refused, tampered bodies, the shopper's confirmation reflecting the status, markup and long text at phone width, accessibility in light and dark, the toolbar count, the filter, the signed-out page and the service-worker cache. See [owner orders](owner-orders.md).
- `tests/e2e/stellar-payment.spec.ts` and `stellar-fake-horizon.spec.ts` cover Stellar payment: the owner's receiving address and warnings, the shopper's payment panel and SEP-7 link, matching XLM and USDC payments against a **fake Horizon** (`tests/e2e/helpers/fakeHorizonServer.mjs`, port 3102, started by `playwright.config.ts`; state is kept per receiving address because the app's server calls it without a test cookie, so each test uses its own fresh address), every non-matching case, a transaction not settling two orders, a cancelled order that is then paid, Horizon failing, access checks, accessibility in light and dark, phone-width overflow and the service-worker cache. See [Stellar payment](stellar-payment.md).
- `tests/e2e/order-page.spec.ts`, `map-tiles.spec.ts` and map cases in `shopper-checkout.spec.ts` and `owner-orders.spec.ts` cover the delivery pin and the order page against a **fake tile server** (`tests/e2e/helpers/fakeTileServer.mjs`, port 3103, one plain PNG for every tile; the e2e build points `NEXT_PUBLIC_MAP_TILE_URL` at it, so no test calls OpenStreetMap). Tile requests are counted per page with `page.on('request')`. They check that no tiles load until a map is opened, that tiles are never cached by the service worker, the saved pin, the progress bar, the two-column layout and accessibility with very light and very dark store colours. In the local Docker setup the app container keeps its own `node_modules`, so run `npm ci` there (or rebuild the image) to get Leaflet.
- `tests/e2e/a11y.spec.ts` runs an axe scan (`@axe-core/playwright`, tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) of the builder (empty, a Newsletter block on the canvas, a mixed-layout draft, a block's settings open, the template and delete-page dialogs), the published storefront for each theme preset in `src/lib/themePresets.ts` (each scan first checks the preset's colours are on the page), the Marketplace storefront and its header, a product results page, a hero with a background image (image requests mocked), a store with a gallery and a footer, one with a solid button, an outline button and dividers, one with a feature strip, FAQ and testimonials, one with each notice tone, and one with two Newsletter blocks (one on a dark block colour, scanned idle, with its error, with its success message and in the draft preview with sign-ups turned off; the sign-up request is answered by the test, so nothing is stored), each in light and dark, the footer's nested settings lists and the draft preview, and expects no violations. A failure lists one line per violation (rule id, impact, selectors and markup) and attaches the full axe output as `axe-violations.json`. The scanning helpers are in `helpers/axe.ts`.
- Known failures live in `KNOWN_EXCEPTIONS` in `tests/e2e/helpers/a11yExceptions.ts`, shared by every spec that runs axe. A spec that needs fewer exceptions filters the list by id (`template-collection.spec.ts` accepts only `A11Y-001` on a published template Home, so an empty product grid there would fail). Each has a stable id, the axe rule, the kinds of page it applies to (`builder`, `storefront`, `preview`), the reason and the suggested fix. A document-level rule (`meta-viewport`) is disabled on those pages; an element exception accepts only nodes that match its exact selector and text for that rule, so every other element is still checked for that rule on every page. The `stale exceptions` tests scan a page known to show each entry with only its rule and no filtering, and fail with the id to remove once the app is fixed. Add an entry only for a genuine app issue reported to the owner; never to make a scan pass.
- Current exceptions (to be filed by the owner; there is no issue tracker yet):
  - `A11Y-001` meta-viewport: `maximumScale: 1` in `src/app/layout.tsx` blocks pinch-zoom. Fix: remove `maximumScale`.
  - `A11Y-004` color-contrast: "No products available yet." (slate-500 on slate-100, 4.34:1). Fix: slate-600.
  - `A11Y-009` color-contrast: inactive block-settings tab (slate-500 on slate-100, 4.34:1). Fix: darker `--muted-foreground`.
  - `A11Y-010` color-contrast: empty-canvas drop hint (opacity-60, 4.04:1). Fix: no opacity, slate-600.
- The `contrast` describe in the same spec also measures computed colours (`contrastRatio`, at least 4.5:1) for each preset's hero title, subtitle and button, and for a block with a custom background.
- `tests/e2e/display-blocks.spec.ts` covers the eight display blocks (Button, Divider, Feature strip, FAQ, Testimonials, Notice banner, Image gallery and Footer): each is added from the library, edited, published and seen on the public page; FAQ answers open by keyboard and report their state; list limits and reordering; the notice banner's per-session dismissal; a gallery with a broken image (image requests mocked) showing its alt text and an unsafe gallery address refused by the server; the footer's links navigating and its Back to top button scrolling to the top; dismissing a banner with the keyboard moving focus to the next control, and with a pointer leaving the product search unfocused and the scroll position unchanged; and blocks that render nothing leaving no grid cell or row gap.
- `tests/e2e/rows.spec.ts` covers the two sideways-scrolling blocks. The product row: all products, then a picked selection in pick order; deleting a picked product; scrolling with the arrow buttons without the page scrolling sideways at 375 and 1280 px; See all; keyboard reach and arrow-key scrolling; and the arrows never covering the first or last card. The promo rail (image requests mocked): adding, editing and publishing it and each card link navigating; a card whose image fails keeping a readable heading; an unsafe card link or image refused by the server with the draft unchanged; scrolling at 375 px; and clicks on the first and last card reaching their links. Both blocks are also scanned by axe in light and dark in `a11y.spec.ts`.
- `tests/e2e/sidebar.spec.ts` also covers the library at scale at 1280 px: the left pane is the scroll container while the search field stays at its top, collapsing a group hides its Add buttons, searching expands matching groups and clearing restores the collapsed state, and Tab skips a collapsed group.
- `tests/e2e/builder-layout.spec.ts` covers the builder layout: at 1280 px the library floats over the canvas with no right pane, the Editing row holds Start from template, Store settings, Products, Preview and Publish and fits every screen, Store settings opens as a dialog with four tabs and returns focus on Escape, block settings open inline (typing keeps focus, Edit again closes, deleting or switching page closes them) and are not covered by the open library, library drags and resizing across 1280 px, and the phone project's inline settings with no horizontal overflow.
- `tests/e2e/newsletter.spec.ts` covers the Newsletter block against the real sign-up route: a visitor subscribing to a published store sees the success message and one row is stored; the same email again in another letter case or with spaces (in the browser and by API request) shows success and stores no second row, while the same email on another store is that store's own row; an invalid email shows the error and stores nothing; the draft preview shows the form disabled with its note and sends nothing; an unknown key and an unpublished store both get the same 404 and create no user, store or subscription rows; a body over 2048 bytes gets 413; the builder Dashboard's "Newsletter subscribers" tile shows 0, then the stored count after a reload; and an owner adding the block from the library (shown turned off on the canvas, without the preview note), editing its heading and button label, publishing, and a visitor subscribing (no horizontal overflow on the phone project). The block's axe scans, including the builder with the block on the canvas, are in `a11y.spec.ts`.
- `tests/e2e/template-collection.spec.ts` covers every store-type template (Marketplace, Retail, Clothing, Cosmetics and Sports): each is applied on an empty store through the picker with its sample products, published, and its public Home must show its hero and every bundled picture with no failed `/media/` request, no sideways scroll at 375 and 1280 px, and no axe violation in light and dark. It also checks that ticking "Add sample products" adds Retail's eight samples and that unticking adds none. A new template adds a row to its `TEMPLATES` table.
- `tests/e2e/template-samples.spec.ts` covers "Remove sample products" in Manage Products: it asks first (the dialog is axe-clean in light and dark and fits the screen), deletes only products whose names start with `Sample: ` (an owner's `Sampler kit` and `sample: lower-case mug` stay), moves focus to the Manage Products heading, then disappears; a reload shows the server agrees. The sample-adding rules (once only, never over existing products) are unit-tested in `src/app/__tests__/page.test.tsx`.
- Starter pictures: `public/media/<template>/*.svg` are original art drawn in code by `src/lib/starterMediaArt.ts` and written by `npm run media:generate` (needs Node 22.18 or newer, for its built-in TypeScript type stripping; `.gitattributes` keeps the files at LF line endings). `src/lib/__tests__/starterMedia.test.ts` is the drift test: it fails when a committed file differs from the generator output, and checks every file is safe SVG of at most 15 000 bytes. After changing the art or `MEDIA_ICONS`, run the generator and commit the files. `src/lib/__tests__/templates.test.ts` checks every sample name and promo card heading fits the icon on its picture (`productIcon`, `promoIcon`).
- `helpers/review-shots.ts`: `reviewShot(page, name)` saves a full-page PNG to `test-results/review/<project>-<name>.png` (Marketplace storefront and header, product results, a hero with an image, each preset's hero, the mixed-layout builder canvas, at both project widths). It asserts nothing; the images are for a person or agent to look at after a run and are never committed.

### Landing page and wallet header
- `tests/e2e/landing.spec.ts` checks visitor sections and the non-Blank template collection, desktop section anchors, keyboard skip navigation, missing Freighter errors and retry, stored-session hydration without inserting the landing page (including reload), keyboard wallet menu navigation, clipboard feedback and disconnect focus, blocked and corrupt storage recovery, and header geometry and horizontal overflow at 375 and 1280 px.
- `tests/e2e/a11y.spec.ts` scans the landing page in light and dark at both project widths and the open wallet menu. The landing scans use only the existing document-level viewport exception; no new exceptions were added.
- Review images are saved under `test-results/review/` for the landing page in both themes, the connected builder and the open wallet menu. They are ignored by Git.
- Hydration unit coverage includes undefined, thrown, rejected and thenable storage reads. Header tests cover its placeholder while the persisted session loads; page tests verify that initial hydration does not move focus and disconnect moves focus to main.

### Starter Image/Hero picker

- `StarterImagePicker.test.tsx`, `BlockSettings.test.tsx` and `starterMedia.test.ts` cover the 65 selectable bundled pictures, staged selection, filtering, cancellation, focus, failed thumbnails, instance/block isolation and property preservation. Existing SVG drift/size and safe-address tests remain in force.
- `tests/e2e/image-picker.spec.ts` covers real image loading, explicit save/reload/preview/publish, published isolation until republish, keyboard radios/filters/apply/cancel/Escape, closed-picker tab behavior, image failures, narrow-pane overflow at both configured widths. `a11y.spec.ts` scans the open Image and Hero pickers in light/dark, unfiltered and with a selected filtered card; no new exception is added.
- Passing regression example: choose Clothing product 1, then Use image; only `imageUrl` becomes `/media/clothing/product-1.svg`, while authored alt/caption/aspect and Hero alignment stay intact. Save persists it through reload; publishing makes it public.
- Failing regression example: choose another picture, then Cancel or Escape, and assert the draft changed. That expectation must fail: pending choices never mutate the block. Likewise a hidden or failed thumbnail must never enable Use image.
- `npm run test:ui` (including the `.next-e2e` Playwright build) passed on 2026-11-13 after the Sentinel revisions: TypeScript, 65 Jest suites / 1187 tests, isolated database schema check, and 386 browser tests passed with 36 expected skips across desktop and mobile. The hook and database guard tests also passed; no new accessibility exceptions were added.

### UI check before every commit and in CI
Rule: every feature branch that changes what a user sees adds or updates a browser test, and the UI check passes before each commit. Screenshots are never committed. In plans, a task's browser-check step is "the browser spec passes", not a manual look at the app.

- `npm run test:ui` is the UI check: `npx tsc --noEmit`, `npm run test:ci`, `scripts/test-db.sh` (Postgres must be reachable on `localhost:5432`; `docker compose up -d db` if you have none) and `npm run test:e2e`. Run it on the host, or in the [Playwright container](#owners-local-docker-stack-sorocart-local).
- Enable the pre-commit hook once per clone with `npm run prepare` (sets `git config core.hooksPath .githooks`; `npm install` also runs it). The setting is shared by all worktrees of the clone. The hook (`.githooks/pre-commit`) runs `scripts/ui-check.sh` from the root of the current checkout, so it works in linked worktrees.
- `scripts/ui-check.sh` runs `npm run test:ui` only when the staged changes (including deletions and moves) touch `src/` outside `__tests__` folders, `tests/e2e/` or `playwright.config.ts`; any other commit (docs, unit tests only) passes immediately. A failure blocks the commit.
- Emergency bypass: `SKIP_UI_CHECK=1 git commit ...` prints a warning and skips the check. Note the reason in the pull-request description; CI still runs the browser tests. Agents follow the same rule and do not bypass it.
- `npm run test:hooks` runs `tests/hooks/ui-check.test.sh` (the hook and the script in a throwaway git repository with a stubbed `npm`) and `tests/hooks/test-db.test.sh` (`scripts/test-db.sh` with stubbed `psql`, `docker` and `npx`).
- CI: the `e2e` job in `.github/workflows/test.yml` starts a Postgres 15 service container whose database is `sorocart_test`, sets `E2E_DATABASE_URL` to it, syncs the schema with `prisma db push` (the service container is used directly, so `scripts/test-db.sh` is not needed there), installs Chromium and runs `npm run test:e2e` on a fresh build. `playwright-report/` and `test-results/` (traces, failure and review screenshots) are uploaded as the `playwright-artifacts` artifact on every run, pass or fail, and kept for 14 days.

## Wallet ownership regression coverage

The wallet ownership branch adds real SEP-53 proof/expiry/replay tests, session/logout tests, route access-matrix tests and wallet lifecycle tests. Direct-handler validation fixtures run the real guard against mocked session rows; denial tests verify anonymous/foreign requests and unchanged data. Playwright fixtures use valid ephemeral keypairs and the real challenge endpoints rather than a localStorage-only synthetic session.

`tests/e2e/wallet-ownership.spec.ts` covers forged local state, real database replay, cross-owner denial, private previews, anonymous public forms, wallet signing rejection/retry, reload/logout and save expiry/reverification. The extension message bridge is the only wallet stub; the server verifies actual signatures. `NEXTAUTH_URL` is explicitly set to Playwright's origin by its server configuration.

Passing example: owner B cannot mutate owner A's product; the response is 404 and the stored name is unchanged. A forged localStorage address granting draft access is a failing regression that the suite must reject. Signature unit tests use a published public SEP-53 vector and runtime-generated keys, never committed private keys. For UI verification, obtain build and guarded `sorocart_test` schema authorization first, then run the unchanged full `npm run test:ui` gate.
