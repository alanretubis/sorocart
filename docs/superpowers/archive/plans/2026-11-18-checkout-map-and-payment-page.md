# Checkout Map Pin and Payment Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let shoppers drop an optional delivery pin at checkout (stored with the order, shown to the owner), and redesign
checkout and the order/payment page into a livelier two-column layout with a progress bar, the store's colour, and the
payment UX fixes, including the double-payment warning.

**Architecture:** Three nullable/array columns on `Order` (`deliveryLat`, `deliveryLng`, `extraTxHashes`). Two map
components (`LocationPicker`, `LocationMap`) are the only code that imports Leaflet; they load it on demand and read the
tile URL from `NEXT_PUBLIC_MAP_TILE_URL`, so browser tests use a local fake tile server. The order page derives a
progress bar from `status` + `paymentStatus`; `PaymentPanel` keeps its data flow and gains the new states.

**Tech Stack:** Next.js 14 App Router, Prisma/Postgres (`prisma db push`, no migration history), Tailwind/Shadcn,
Leaflet 1.9.4 (+ `@types/leaflet` 1.9.x, dev), Jest, Playwright (desktop + mobile).

**Spec:** `docs/superpowers/archive/specs/2026-11-18-checkout-map-and-payment-page-design.md`

## Global Constraints

- Branch `feature/checkout-map-payment-page` from `origin/develop`; conventional commits; each commit ends with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Every commit runs the pre-commit gate (`npm run test:ui`, about 16 minutes; it builds and syncs `sorocart_test` only).
  Never bypass it. Builds and the `sorocart_test` sync are approved with this plan; **the development database
  `prisma db push` and the new dependency install need the owner's go-ahead** (asked once, before Task 1).
- Strict TypeScript, no `any`. Tailwind only. Testnet only. No secrets in Git.
- The typed address stays required; the pin is optional and only adds to it.
- Nothing is sent to OpenStreetMap unless the shopper opens the map (checkout) or a pinned order's map is shown.
- Map tiles are never stored by the service worker.
- Every visible change has a browser test, with axe in light and dark at desktop and mobile widths, and no horizontal
  overflow.
- Exact copy (from the spec):
  - `📍 Add a map pin (optional)`, hint `Helps the store find you.`, `✓ Pin added`, `Change`, `Remove`, `Use my location`
  - `Choose a location on the map again.` (400 for a bad location)
  - `Open in OpenStreetMap`, `Show map`, `Hide map`
  - `Amount to pay`, `Or scan with any Stellar wallet`, `Watching for your payment…`, `Check again`, `View transaction`
  - `Payment sent. Waiting for the network to confirm it…`
  - `It looks like you paid twice. Contact the store about a refund.`
  - `This order was cancelled. Your payment was received, so contact the store about a refund.`
  - progress steps `Placed`, `Pay`, `Fulfilled`, `Payment arranged by store`, and `Cancelled`
  - owner: `Paid more than once — refund due`

## Review Focus

1. A checkout that fails (validation or cart changed) after a pin was placed: the pin and the open/closed state survive and the retry sends it. → Task 4 test.
2. The shopper refuses or lacks geolocation: a short message, the pin is unchanged, the form still submits. → Task 4 test.
3. Boundary and junk locations (`{lat: 90, lng: -180}` accepted; `NaN`, strings, `{lat: 91}`, one field missing, an array) — accepted exactly or 400 with the spec copy, never a 500. → Task 1 test.
4. Re-POSTing the order's own `paidTxHash`, or a hash already recorded on another order, never shows the double-payment warning or records an extra. → Task 2 test.
5. A store with a very light or very dark primary colour: the progress bar, the payment card border and any text on the colour stay readable (axe passes). → Task 5 test with a yellow `#facc15` and a near-black `#111827` theme.

---

### Task 1: Store the pin with the order

**Files:**
- Modify: `prisma/schema.prisma` (`Order`), `src/lib/shopper/checkout.ts`, `src/app/api/shopper/checkout/route.ts`, `src/lib/ownerOrders.ts`
- Create: `src/lib/shopper/location.ts`
- Add: `docs/superpowers/archive/specs/2026-11-18-checkout-map-and-payment-page-design.md`, this plan
- Test: `src/lib/shopper/__tests__/location.test.ts`, `src/lib/shopper/__tests__/checkout.test.ts`, `src/lib/__tests__/ownerOrders.test.ts`, `src/app/api/shopper/__tests__/checkout-routes.test.ts`

**Interfaces:**
- Produces:
  - `export interface GeoPoint { lat: number; lng: number }` in `src/lib/shopper/location.ts`
  - `parseLocation(input: unknown): GeoPoint | null` — `undefined`/`null` → `null`; otherwise both finite numbers within range, rounded to 6 decimals, or throws `ApiError(400, 'Choose a location on the map again.')`
  - `placeOrder(accountId, storeId, contact: Contact, location: GeoPoint | null)`
  - `OrderView.location: GeoPoint | null`, `OwnerOrderView.location: GeoPoint | null`
  - Schema: `deliveryLat Decimal? @db.Decimal(9, 6)`, `deliveryLng Decimal? @db.Decimal(9, 6)`, `extraTxHashes String[] @default([])` (the last is used in Task 2; added now so the database changes once)

- [ ] **Step 1: Create the branch and add the spec and plan**
  `git switch -c feature/checkout-map-payment-page origin/develop` (the spec is already in the working tree).

- [ ] **Step 2: Write the failing tests**
  `location.test.ts`:
  ```ts
  test.each([[undefined], [null]])('no pin (%p) is null', (v) => expect(parseLocation(v)).toBeNull());
  test('a pin is kept, rounded to 6 decimals', () => expect(parseLocation({ lat: 10.31234567, lng: 123.8912344 })).toEqual({ lat: 10.312346, lng: 123.891234 }));
  test('the edges are valid', () => expect(parseLocation({ lat: 90, lng: -180 })).toEqual({ lat: 90, lng: -180 }));
  test.each([[{ lat: 91, lng: 0 }], [{ lat: 0, lng: 180.1 }], [{ lat: NaN, lng: 0 }], [{ lat: '1', lng: 2 }], [{ lat: 1 }], [[1, 2]], ['1,2'], [{ lat: Infinity, lng: 0 }]])(
    'junk %p is a 400', (v) => expect(() => parseLocation(v)).toThrow('Choose a location on the map again.'));
  ```
  `checkout.test.ts`: placing with `{ lat: 10.3, lng: 123.9 }` writes `deliveryLat`/`deliveryLng` (as Decimals) and `getOrderView` returns `location: { lat: 10.3, lng: 123.9 }`; placing with `null` writes neither and returns `location: null`; the `location` key is never spread into the order data.
  Route test: a body with `location: { lat: 91, lng: 0 }` is 400 `{ error: 'Choose a location on the map again.' }` and creates nothing; a valid one reaches `placeOrder` with the parsed point.
  Owner test: an order row with `deliveryLat`/`deliveryLng` gives `location` as numbers; one without gives `null`.

- [ ] **Step 3: Run them to see them fail**
  Run: `npx jest src/lib/shopper src/app/api/shopper src/lib/__tests__/ownerOrders.test.ts` — Expected: FAIL (module/fields missing).

- [ ] **Step 4: Implement**
  Schema fields as above, then `npx prisma generate`. `parseLocation` in `location.ts`. The route calls `parseLocation(body.location)` after `parseContact`. `placeOrder` writes `deliveryLat`/`deliveryLng` (`new Prisma.Decimal(...)`) only when a point is given. Both views convert Decimals with `Number(...)`; both or neither (a half-set row is `null`). Update the fake DB in `fakeShopperDb.ts` if it filters order fields.

- [ ] **Step 5: Run them to see them pass, then the unit suite**
  Run: `npx jest` — Expected: all pass. `npx tsc --noEmit` clean.

- [ ] **Step 6: Commit** (the gate syncs `sorocart_test` with the new columns)
  ```bash
  git add prisma/schema.prisma src/lib/shopper src/app/api/shopper src/lib/ownerOrders.ts src/lib/__tests__ docs/superpowers
  git commit -m "feat: store an optional delivery pin with the order"
  ```

### Task 2: Record a second payment and expose it

**Files:**
- Modify: `src/lib/stellar/verifyTransaction.ts`, `src/lib/shopper/orderPayment.ts`, `src/lib/ownerOrders.ts`
- Create: `src/lib/stellar/explorer.ts`
- Test: `src/lib/stellar/__tests__/verifyTransaction.test.ts`, `src/lib/shopper/__tests__/orderPayment.test.ts`, `src/lib/stellar/__tests__/explorer.test.ts`, owner-orders unit test

**Interfaces:**
- Consumes: `Order.extraTxHashes` (Task 1).
- Produces:
  - `settleOrderWithTransaction(orderId, storeId, txHash): Promise<'settled' | 'extra' | false>` (was `boolean`; update `confirmOrderPayment`, which ignores the result)
  - `MAX_EXTRA_PAYMENTS = 10`
  - `OrderPaymentView.extraTxHashes: string[]`, `OwnerOrderView.extraTxHashes: string[]`
  - `explorerTxUrl(network: 'testnet' | 'public', hash: string): string` → `https://stellar.expert/explorer/{network}/tx/{hash}`

- [ ] **Step 1: Write the failing tests** (`verifyTransaction.test.ts`, with the existing clock and mocks)
  - A PAID order with `paidTxHash: 'ab'.repeat(32)` and a matching Horizon payment under `HASH` → returns `'extra'`; `updateMany` called with `where: { id: 'o1', storeId: 'st', paymentStatus: 'PAID', NOT: { extraTxHashes: { has: HASH } } }` and `data: { extraTxHashes: { push: HASH } }`; `paidTxHash`, `paidAt`, `paidAmount` not in `data`.
  - A PAID order re-POSTing its own `paidTxHash` → `false`, no Horizon call, no update.
  - A hash that is another order's `paidTxHash`, or is in another order's `extraTxHashes` → `false`, no Horizon call (lookup `where: { OR: [{ paidTxHash: HASH }, { extraTxHashes: { has: HASH } }] }`).
  - A PAID order already holding 10 extras → `false`, no Horizon call.
  - A PAID order whose Horizon payment fails `paymentSettles` (short amount, wrong memo) → `false`.
  - The throttle applies to the PAID path too.
  - An UNPAID order still returns `'settled'` as before (adjust existing `true` expectations).
  `orderPayment.test.ts`: the view carries `extraTxHashes` from the row (`[]` by default).
  `explorer.test.ts`: `explorerTxUrl('testnet', 'ab'.repeat(32))` is `https://stellar.expert/explorer/testnet/tx/abab…`.
  Owner test: `extraTxHashes` passes through.

- [ ] **Step 2: Run them to see them fail** — `npx jest src/lib/stellar src/lib/shopper` — Expected: FAIL.

- [ ] **Step 3: Implement** — in `settleOrderWithTransaction`, select `paidTxHash` and `extraTxHashes`; branch on `paymentStatus`: UNPAID keeps today's path; PAID requires `txHash !== paidTxHash`, `extraTxHashes.length < MAX_EXTRA_PAYMENTS`, no other order holding the hash, then the same Horizon match, then the conditional push. Add `extraTxHashes: true` to `SELECT` in `orderPayment.ts` and to the owner query.

- [ ] **Step 4: Run them to see them pass** — `npx jest` then `npx tsc --noEmit` — Expected: all pass, clean.

- [ ] **Step 5: Commit** — `git commit -m "feat: record a second payment of a paid order so the shopper and store can see it"`

### Task 3: Map components, tile config and the fake tile server

**Files:**
- Modify: `package.json`, `package-lock.json` (add `leaflet@1.9.4`, dev `@types/leaflet@1.9.12`), `next.config.js`, `playwright.config.ts`, `.env.example`
- Create: `src/lib/map/mapConfig.ts`, `src/components/map/LocationPicker.tsx`, `src/components/map/LocationMap.tsx`, `tests/e2e/helpers/fakeTileServer.mjs`
- Test: `src/lib/map/__tests__/mapConfig.test.ts`, `src/components/map/__tests__/LocationPicker.test.tsx`, `src/components/map/__tests__/LocationMap.test.tsx`, `tests/e2e/map-tiles.spec.ts`

**Interfaces:**
- Consumes: `GeoPoint` (Task 1).
- Produces:
  - `mapTileUrl(): string` (`NEXT_PUBLIC_MAP_TILE_URL`, default `https://tile.openstreetmap.org/{z}/{x}/{y}.png`), `mapAttribution(): string` (`NEXT_PUBLIC_MAP_ATTRIBUTION`, default `© OpenStreetMap contributors`), `osmLink(p: GeoPoint): string` → `https://www.openstreetmap.org/?mlat={lat}&mlon={lng}#map=17/{lat}/{lng}`
  - `<LocationPicker value={GeoPoint | null} onChange={(p: GeoPoint | null) => void} />` — map container `role="application"` with `aria-label="Map: tap to place your delivery pin"`; `Use my location` button; on geolocation failure shows (`role="status"`) `Couldn't get your location. Tap the map instead.` and leaves the pin.
  - `<LocationMap point={GeoPoint} label={string} />` — read-only map (`aria-label={label}`) plus the `Open in OpenStreetMap` link (`target="_blank" rel="noopener noreferrer"`).

- [ ] **Step 1: Write the failing unit tests**
  `mapConfig.test.ts`: defaults; env overrides; `osmLink({ lat: 10.3, lng: 123.9 })` equals `https://www.openstreetmap.org/?mlat=10.3&mlon=123.9#map=17/10.3/123.9`.
  Component tests mock `leaflet` (`jest.mock('leaflet', …)` returning spies for `map`, `tileLayer`, `marker`, `divIcon`):
  - `LocationPicker`: a map click at `{lat: 1, lng: 2}` calls `onChange({ lat: 1, lng: 2 })`; a marker drag end calls `onChange` with the new point; `Use my location` with a mocked `navigator.geolocation` success calls `onChange` with the rounded coords; a refusal shows the copy above and does not call `onChange`; the tile layer is created with `mapTileUrl()` and `mapAttribution()`; with keyboard focus, an arrow key pan ending (`moveend` after `keydown`) moves an existing pin to the map centre, and Enter with no pin places one at the centre.
  - `LocationMap`: renders the link with `osmLink(point)`; the map is non-interactive (`dragging: false`, `scrollWheelZoom: false`, `keyboard: false`).

- [ ] **Step 2: Run them to see them fail** — `npx jest src/lib/map src/components/map` — Expected: FAIL.

- [ ] **Step 3: Implement**
  - Install: `npm install leaflet@1.9.4 && npm install -D @types/leaflet@1.9.12` (owner-approved before Task 1).
  - Components: `'use client'`; `import('leaflet')` inside `useEffect`; `import 'leaflet/dist/leaflet.css'` at the top of each component; the marker is an `L.divIcon` with an inline SVG pin (Leaflet's default PNG icons break under bundlers); clean up with `map.remove()` on unmount. Map height 220px (picker) / 160px (read-only), rounded, full width. Default picker view with no pin: `[12.8797, 121.774]` zoom 5 (builder's call per spec; record it in the plan's ledger).
  - `fakeTileServer.mjs` on port 3103: `GET /__health` → 200; `GET /{z}/{x}/{y}.png` → one 1×1 transparent PNG with `Access-Control-Allow-Origin: *`, and counts requests; `GET /__count` → `{ count }`; `POST /__reset`.
  - `playwright.config.ts`: add the fake tile web server; set `NEXT_PUBLIC_MAP_TILE_URL: 'http://localhost:3103/{z}/{x}/{y}.png'` in the app server env.
  - `next.config.js`: a second `NetworkOnly` runtime rule before `...defaultCaching`: `urlPattern: ({ url }) => /(^|\.)tile\.openstreetmap\.org$/.test(url.hostname) || url.port === '3103'` — self-contained, as the existing rule's comment requires.
  - `.env.example`: the two `NEXT_PUBLIC_MAP_*` variables, commented with their defaults.

- [ ] **Step 4: Run unit tests to pass** — `npx jest` and `npx tsc --noEmit` — Expected: pass, clean. (The tile-caching browser test needs a page with a map, so it is written in Task 4.)

- [ ] **Step 5: Commit** — `git commit -m "feat: add OpenStreetMap pin picker and map components"`

### Task 4: Checkout — two columns and the optional pin

**Files:**
- Modify: `src/components/storefront/CheckoutForm.tsx`
- Test: `src/components/storefront/__tests__/CheckoutForm.test.tsx`, `tests/e2e/shopper-checkout.spec.ts`, `tests/e2e/map-tiles.spec.ts` (new)

**Interfaces:**
- Consumes: `LocationPicker`, `GeoPoint`, the checkout API's `location` (Task 1).

- [ ] **Step 1: Write the failing tests**
  Unit (mock `LocationPicker` as a button that calls `onChange({ lat: 1, lng: 2 })`):
  - `📍 Add a map pin (optional)` and `Helps the store find you.` show; the picker is not rendered until the button is clicked.
  - After a pin: `✓ Pin added` with `Change` (reopens the picker) and `Remove` (clears the pin and closes the map).
  - Submitting sends `location: { lat: 1, lng: 2 }`; without a pin it sends `location: null`.
  - Review Focus 1: a 400 field error or a 409 cart-changed reply keeps the pin, and the retry sends it again.
  Browser (`shopper-checkout.spec.ts`):
  - A shopper adds a pin by tapping the map, places the order, and the confirmation's Delivery card shows the map and an `Open in OpenStreetMap` link whose `mlat`/`mlon` match the tapped spot to 3 decimals.
  - Review Focus 2: with geolocation permission denied, `Use my location` shows `Couldn't get your location. Tap the map instead.`, and the order can still be placed without a pin; with permission granted and `context.setGeolocation({ latitude: 10.3157, longitude: 123.8854 })`, the pin lands there.
  - A shopper who never opens the map makes zero tile requests (`/__count` stays 0).
  - Layout: at desktop width the summary card sits to the right of the form (its bounding box `x` greater than the form's right edge); at mobile width the summary comes above the form. The existing axe/overflow test covers the open map in light and dark.
  `map-tiles.spec.ts`: with service workers allowed, after opening the picker and loading tiles, no cache in `caches.keys()` holds a request for the tile host.

- [ ] **Step 2: Run unit tests to see them fail** — `npx jest src/components/storefront/__tests__/CheckoutForm.test.tsx` — Expected: FAIL.

- [ ] **Step 3: Implement** — two columns at `md` (`grid md:grid-cols-[1fr_minmax(0,22rem)]`, summary `order-first md:order-last`); a summary card listing lines and total; the pin block under the address field; `location` state sent with the order.

- [ ] **Step 4: Run unit tests to pass** — `npx jest` — Expected: pass.

- [ ] **Step 5: Commit** (the gate runs the browser tests) — `git commit -m "feat: optional delivery pin and a two-column checkout"`

### Task 5: Order page — progress bar, store colour, two columns

**Files:**
- Modify: `src/components/storefront/ShopperPage.tsx`, `src/components/storefront/OrderConfirmation.tsx`
- Create: `src/components/storefront/storeTheme.tsx` (context), `src/components/storefront/OrderProgress.tsx`, `src/lib/shopper/orderSteps.ts`
- Test: `src/lib/shopper/__tests__/orderSteps.test.ts`, `src/components/storefront/__tests__/OrderConfirmation.test.tsx`, `tests/e2e/order-page.spec.ts` (new)

**Interfaces:**
- Consumes: `OrderView.location` (Task 1), `LocationMap` (Task 3), `OrderPaymentView` (Task 2).
- Produces:
  - `StoreThemeContext` + `useStoreTheme(): StoreTheme | null` (provided by `ShopperPage`)
  - `type StepState = 'done' | 'current' | 'todo'`; `orderSteps(input: { status: 'PENDING' | 'FULFILLED' | 'CANCELLED'; paymentStatus: 'UNPAID' | 'PAID'; payable: boolean }): { cancelled: true } | { cancelled: false; steps: { label: 'Placed' | 'Pay' | 'Payment arranged by store' | 'Fulfilled'; state: StepState }[] }`
  - `OrderConfirmation` passes `onPayment(view: OrderPaymentView)` to `PaymentPanel` (Task 6 calls it) so the bar follows the payment.

- [ ] **Step 1: Write the failing tests** — `orderSteps.test.ts`, one case per spec row:
  ```ts
  const s = (status, paymentStatus, payable = true) => orderSteps({ status, paymentStatus, payable });
  expect(s('PENDING', 'UNPAID')).toEqual({ cancelled: false, steps: [{ label: 'Placed', state: 'done' }, { label: 'Pay', state: 'current' }, { label: 'Fulfilled', state: 'todo' }] });
  expect(s('PENDING', 'PAID').steps.map((x) => x.state)).toEqual(['done', 'done', 'current']);
  expect(s('FULFILLED', 'PAID').steps.map((x) => x.state)).toEqual(['done', 'done', 'done']);
  expect(s('FULFILLED', 'UNPAID').steps.map((x) => x.state)).toEqual(['done', 'todo', 'done']);
  expect(s('PENDING', 'UNPAID', false).steps[1]).toEqual({ label: 'Payment arranged by store', state: 'todo' });
  expect(s('CANCELLED', 'PAID')).toEqual({ cancelled: true });
  ```
  With `payable: false` and FULFILLED, the middle step stays `todo` and the bar's current step is none (all others done).
  Unit: `OrderConfirmation` renders `Order #N placed`, the progress list (`<ol aria-label="Order progress">`, current step `aria-current="step"`), a Delivery card with `LocationMap` only when `location` is set, the Items card with the total.
  Browser: desktop — the payment card is left of the Items card; mobile — payment card above Items; Review Focus 5 — axe passes (light and dark) for stores themed `#facc15` and `#111827`; no overflow.

- [ ] **Step 2: Run to see them fail** — `npx jest src/lib/shopper/__tests__/orderSteps.test.ts src/components/storefront` — Expected: FAIL.

- [ ] **Step 3: Implement** — context provided in `ShopperPage` around `custom`; `OrderProgress` draws done/current steps in `theme.primaryColor` with `readableTextOn(theme.primaryColor)` for text on it (fall back to slate-900 without a theme); layout `grid md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] gap-4`, payment left, summary right; mobile stacks payment first.

- [ ] **Step 4: Run to pass** — `npx jest` — Expected: pass.

- [ ] **Step 5: Commit** — `git commit -m "feat: order page with a progress bar, the store's colour and payment first"`

### Task 6: Payment card — new look and the UX fixes

**Files:**
- Modify: `src/components/storefront/PaymentPanel.tsx`, `tests/e2e/helpers/wallet.ts`
- Test: `src/components/storefront/__tests__/PaymentPanel.test.tsx`, `tests/e2e/stellar-freighter-pay.spec.ts`, `tests/e2e/stellar-payment.spec.ts`

**Interfaces:**
- Consumes: `OrderPaymentView.extraTxHashes`, `explorerTxUrl` (Task 2); `useStoreTheme`, `onPayment` (Task 5).
- Produces: `WalletOptions.beforeSign?: () => Promise<void>` (awaited in the Node binding before signing).

- [ ] **Step 1: Write the failing unit tests** (`PaymentPanel.test.tsx`, existing fetch/freighter mocks)
  - Unpaid: `Amount to pay` with `12.50 XLM`; `Pay with Freighter`; the QR with `Or scan with any Stellar wallet`; address and memo with Copy; the memo warning; `Watching for your payment…` beside an `aria-hidden` dot with `motion-safe:animate-pulse`.
  - Fix 1: after a Freighter payment returns (or a `timeout` error), the QR image, address and memo are gone and `Payment sent. Waiting for the network to confirm it…` shows.
  - Fix 2: after the 15-minute window (fake timers), `Check again` shows; clicking it loads once and polling restarts (another load 5 s later).
  - Fix 3: while `payWithFreighter` is pending, a poll returns PAID → the Paid view shows and the Freighter button is gone; when the pending call then resolves with a hash different from `txHash`, the panel POSTs it, and a response with `extraTxHashes: [hash]` shows (`role="alert"`) `It looks like you paid twice. Contact the store about a refund.` with a `View transaction` link to `explorerTxUrl('testnet', hash)`.
  - The warning shows from a loaded view with non-empty `extraTxHashes` (after a reload), one link per hash.
  - Fix 4: Paid shows `View transaction` linking to `explorerTxUrl('testnet', txHash)`; the raw hash text is gone.
  - Fix 5: `orderStatus="CANCELLED"` with a PAID view shows `This order was cancelled. Your payment was received, so contact the store about a refund.` and `View transaction`; CANCELLED unpaid keeps today's copy.
  - `onPayment` is called with every view loaded or returned by the POST.
  - Review Focus 4: a POST response whose `extraTxHashes` is empty (own hash re-sent) shows no warning.

- [ ] **Step 2: Run to see them fail** — `npx jest src/components/storefront/__tests__/PaymentPanel.test.tsx` — Expected: FAIL.

- [ ] **Step 3: Implement** — the card has a 4px top border in the store's primary colour; the amount is `text-3xl font-bold`; QR (`w-36 h-36` on mobile, 220px from `sm`) beside the details at `sm`; the explorer link opens in a new tab. Remove `gaveUp`'s reload copy in favour of `Check again`. Keep `inFlight`, the POST and polling as they are.

- [ ] **Step 4: Write the browser test for the double payment** — `stellar-freighter-pay.spec.ts`: `installWallet(page, key, { beforeSign })` where `beforeSign` waits until the test has called `fakeHorizon.addPayment` for the order (paid by "QR") and the page shows the Paid view; then signing proceeds, the fake Horizon accepts the second payment, and the page shows the double-payment warning with a working `View transaction` link; reloading keeps the warning. Also: a cancelled paid order (`stellar-payment.spec.ts`) shows the refund copy.

- [ ] **Step 5: Run unit tests to pass** — `npx jest` and `npx tsc --noEmit` — Expected: pass, clean.

- [ ] **Step 6: Commit** — `git commit -m "feat: livelier payment card, warn on a double payment, and fix the Freighter follow-ups"`

### Task 7: Owner Orders — map on request and extra payments

**Files:**
- Modify: `src/components/builder/OrdersPanel.tsx`
- Test: `src/components/builder/__tests__/OrdersPanel.test.tsx`, `tests/e2e/owner-orders.spec.ts`

**Interfaces:**
- Consumes: `OwnerOrderView.location`, `OwnerOrderView.extraTxHashes` (Tasks 1–2), `LocationMap`, `osmLink` (Task 3), `explorerTxUrl` (Task 2).

- [ ] **Step 1: Write the failing tests**
  Unit: an order with a pin shows `Open in OpenStreetMap` (href `osmLink(location)`) and `Show map` (`aria-expanded="false"`, `aria-controls` the map region); clicking shows `LocationMap` and the button reads `Hide map`; an order without a pin shows neither. An order with `extraTxHashes: [h]` shows `Paid more than once — refund due` and a `View transaction` link to `explorerTxUrl('testnet', h)`.
  Browser: a list with a pinned order makes zero tile requests until `Show map` is clicked; axe (light and dark, desktop and mobile) with a map open passes.

- [ ] **Step 2: Run to see them fail** — `npx jest src/components/builder/__tests__/OrdersPanel.test.tsx` — Expected: FAIL.

- [ ] **Step 3: Implement** — under the Address row; `LocationMap` lazily rendered per order.

- [ ] **Step 4: Run to pass** — `npx jest` — Expected: pass.

- [ ] **Step 5: Commit** — `git commit -m "feat: owners see the delivery pin on request and double payments"`

### Task 8: Docs

**Files:**
- Modify: `docs/shopper-cart-and-orders.md` (Checkout: the pin; Orders and privacy: the pin is personal data with the address's rules; Database: the three columns and the `prisma db push`), `docs/owner-orders.md` (pin, Show map, extra payments), `docs/stellar-payment.md` (page layout, the fixed gaps, the double-payment record, which remains only via Pay with Freighter: a QR double payment is not detected), `docs/testing.md` (the fake tile server on 3103; the Docker app needs `npm ci` or a rebuild for Leaflet), `docs/git-strategy.md` (roadmap line), the spec's status line (`built`).

- [ ] **Step 1: Edit the docs** as listed.
- [ ] **Step 2: Check** — `npx next lint --max-warnings 3` — Expected: exit 0.
- [ ] **Step 3: Commit** — `git commit -m "docs: checkout pin, payment page and double payments"`
