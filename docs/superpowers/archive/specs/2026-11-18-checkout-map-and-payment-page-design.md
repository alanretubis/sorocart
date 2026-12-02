# Checkout map pin and a livelier payment page — design

Status: approved and built (2026-11-18), on `feature/checkout-map-payment-page`. The builder check is done; the owner chose to warn on a second payment
and to show both "cancelled" and "payment received" for a cancelled paid order.

## Intent

Two things, asked for together by the owner:

1. **A map at checkout.** The shopper can drop a pin on a map so the store knows exactly where to deliver. The pin is
   stored with the order and the store owner uses it.
2. **Less empty, less dull payment pages.** Checkout and the order page (where the shopper pays) are a single white
   card with a lot of empty space, and paying sits at the very bottom, under the delivery details.

Success: a shopper can see at a glance what to pay and how, the store can find the delivery spot, and the pages look
like a finished shop rather than a form.

## Goals

- An optional, opt-in map pin at checkout, saved with the order.
- The owner sees the pin on their Orders page and can open it in a map for directions.
- The order page puts payment first in a two-column layout, with a progress bar and the store's colour.
- Checkout uses the same two-column look.
- Fix four UX gaps left from the Freighter slice (listed below).

## Non-goals

- The cart page.
- Searching for an address on the map or filling the typed address from the pin (no geocoding).
- Changing any payment rule, the order flow, or what the payment API returns beyond what is listed here.

## Anti-goals (a failure even if it works)

- The map loads, or anything is sent to OpenStreetMap, for a shopper who never opens it.
- Browser tests depend on the real OpenStreetMap servers.
- The pin replaces the typed address. The typed address stays required; the pin only adds to it.
- Switching to Google Maps later would mean touching more than the two map components and `.env`.

## Constraints

- Testnet by default; no secrets in Git (AGENTS.md).
- Strict TypeScript, Tailwind, Shadcn UI; responsive and PWA-friendly. Map tiles are not added to the offline cache.
- Every visible change gets a browser test, including axe in light and dark, at desktop and mobile widths
  (`docs/testing.md`).
- OpenStreetMap tile policy: show "© OpenStreetMap contributors", keep use light. Fine for Testnet.
- One database migration: two nullable columns and one array column (default empty) on `Order`. Existing orders keep
  `null` (no pin) and no extra payments.

## Approaches considered

1. **Leaflet with OpenStreetMap tiles, behind two components (chosen).** Leaflet is small, widely used, and loaded
   only when needed. The tile URL comes from `.env`, so tests point it at a local stand-in. Switching to Google later
   means rewriting the two components and adding a key.
2. **MapLibre GL.** Smoother vector maps, but several times larger and needs a separate vector tile source, since
   OpenStreetMap does not serve free vector tiles. Too much for one pin.
3. **Google Maps now.** Needs a billing-enabled key, and the owner asked for OpenStreetMap for now. Approach 1 keeps
   this open.

## What was decided

### Data

- `Order` gains `deliveryLat Decimal? @db.Decimal(9, 6)` and `deliveryLng Decimal? @db.Decimal(9, 6)` (about 10 cm
  precision). Both set or both null.
- The checkout API accepts an optional `location: { lat: number; lng: number }`. Rejected with 400
  `Choose a location on the map again.` if not two finite numbers, lat outside −90..90, or lng outside −180..180.
  Absent or `null` means no pin. Rounded to 6 decimals on save.
- The shopper's `OrderView` and the owner's order view gain `location: { lat: number; lng: number } | null`.
- Privacy: the pin is personal data like the address. Same access rules (only the placing shopper and the store's
  owner), same `private, no-store` caching. `docs/shopper-cart-and-orders.md` "Orders and privacy" says so.

### Map components (the only code that knows about Leaflet)

- `LocationPicker` (checkout): props `value: {lat, lng} | null`, `onChange(value | null)`. Interactive map; tapping
  places or moves the pin; the pin can be dragged; a "Use my location" button asks the browser for the position
  (failure or refusal shows a short message, no pin change); keyboard users can move the pin with the arrow keys
  (my call: Leaflet supports keyboard panning; the pin follows the map centre when moved by keyboard). Default view
  when there is no pin: the whole country/world at a low zoom — exact default left to the builder.
- `LocationMap` (order page and owner): read-only small map of one pin, plus an "Open in OpenStreetMap" link
  (`https://www.openstreetmap.org/?mlat=…&mlon=…#map=17/…/…`, new tab).
- Both load Leaflet with a dynamic `import()` only when rendered; Leaflet's CSS is imported by the component.
- `NEXT_PUBLIC_MAP_TILE_URL` (default `https://tile.openstreetmap.org/{z}/{x}/{y}.png`) and
  `NEXT_PUBLIC_MAP_ATTRIBUTION`. The e2e server sets the tile URL to a local fake that serves one blank PNG.

### Checkout page

- Two columns from the `md` breakpoint: the form on the left, an order summary card on the right (items, total).
  On a phone the summary comes first, then the form (my call: the shopper sees what they are buying first).
- Under the required address box: a "📍 Add a map pin (optional)" button with the hint "Helps the store find you."
  Clicking it opens `LocationPicker` in place. Once a pin is placed: "✓ Pin added · Change · Remove". Remove clears it
  and closes the map.
- The pin is sent with the order. Cart-changed and validation errors keep the pin.

### Order page (where the shopper pays)

- Title "Order #N placed", then a progress bar: **Placed → Pay → Fulfilled** (my call: "Fulfilled" matches the
  owner's status name rather than "Delivered", which could be untrue). The current step is highlighted in the store's
  primary colour. Steps are derived from both `status` and `paymentStatus`:
  - pending, unpaid: Placed done, Pay current;
  - pending, paid: Placed and Pay done, Fulfilled current;
  - fulfilled, paid: all done;
  - fulfilled, unpaid (the owner may fulfil without payment): Placed and Fulfilled done, Pay not done (my call);
  - not payable online (`payable: false`): the middle step reads "Payment arranged by store" and is never marked done
    by the page (my call);
  - cancelled (paid or not): the bar is replaced by "Cancelled".
- Two columns from `md`: **payment on the left**, summary on the right. On a phone: payment first, then summary.
- Payment card: a top border in the store's primary colour; "Amount to pay" with the amount large; "Pay with
  Freighter"; the QR code beside "Or scan with any Stellar wallet" with the address and memo and their Copy buttons;
  the memo warning; a pulsing dot with "Watching for your payment…". The pulse respects `prefers-reduced-motion`.
- Summary column: an Items card (lines and total) and a Delivery card (name, phone, email, address, and
  `LocationMap` when there is a pin).
- The store's primary colour is used only where its contrast passes (it is never the background of body text; a
  readable text colour is picked with the existing `readableTextOn`).
- Paid: a green confirmation with "View transaction" linking to
  `https://stellar.expert/explorer/{testnet|public}/tx/{hash}` (new tab), instead of the raw hash.

### UX fixes from the Freighter slice

1. After a Freighter payment was sent (or may have been), the QR code, address and memo hide; the card shows
   "Payment sent. Waiting for the network to confirm it…".
2. When checking stops after 15 minutes, a "Check again" button restarts it (instead of "Reload this page").
3. **A second payment after Paid (owner's decision: warn).** While Freighter is open, polling may find the order Paid
   (for example the shopper also paid by QR). The panel switches to Paid at once, and the Freighter button is gone. The
   wallet popup cannot be closed from the page, so if the shopper still approves it and Freighter returns a hash that
   differs from the order's `txHash`, the page:
   - shows, under the Paid confirmation, a warning (`role="alert"`): "It looks like you paid twice. Contact the store
     about a refund." with a "View transaction" link to that second payment;
   - POSTs the hash as usual. The server checks it on Horizon exactly like a first payment (to the store's address,
     this order's memo, the full amount, successful). If it matches and the order is already PAID with another hash, it
     is recorded in a new `Order.extraTxHashes String[]` (no duplicates, at most 10). It never changes `paidTxHash`,
     `paidAt` or `paidAmount`. The POST response's view gains `extraTxHashes: string[]`.
   - The warning is driven by `extraTxHashes` being non-empty, so it also shows after a reload.
   - Only a second payment reported through Pay with Freighter is recorded. A second payment sent by scanning the QR
     code is never recorded as a second payment (after the order is Paid, or just before a Freighter payment that
     settles it first): the background check only looks for payments of unpaid orders.
     That stays a known gap.
   - The owner's Orders page shows, on that order, "Paid more than once — refund due" with a link per extra
     transaction.
4. Paid shows the explorer link above.
5. **Cancelled after it was paid (owner's decision: show both).** The card shows "This order was cancelled. Your
   payment was received, so contact the store about a refund." with the "View transaction" link. The progress bar
   shows "Cancelled".

The "button reappears after a reload while a timed-out payment may still land" gap stays as is (it needs server
state; out of scope).

### Owner Orders page

- An order with a pin shows, under its address, an "Open in OpenStreetMap" link and a "Show map" button. The map
  (`LocationMap`) loads only when the owner clicks "Show map" (my call: the page lists up to 200 orders, and loading
  a map for each would be slow and break OpenStreetMap's light-use rule). "Hide map" closes it.

### Offline cache

- Map tiles are never cached by the service worker: a `NetworkOnly` runtime rule for the tile host in
  `next.config.js` (next-pwa would otherwise cache cross-origin images). A browser test checks that a tile request is
  not stored.

## Left to the builder

- Exact spacing, colours of neutral surfaces, icons, and the default map view.
- How the fake tile server is started (a small helper beside the fake Horizon server is expected).
- Component and file names beyond `LocationPicker` and `LocationMap`.

## Docs to update

`docs/shopper-cart-and-orders.md` (checkout pin, privacy), `docs/owner-orders.md` (pin on orders),
`docs/stellar-payment.md` (page layout, the fixed gaps), `docs/git-strategy.md` (roadmap entry), `.env.example`
(the two map variables).
