# Shopper cart and checkout

Implementation: `feature/cart-checkout` (slice 2 of 3). Design: [shopper sign-in, cart and orders](superpowers/archive/specs/2026-11-17-shopper-sign-in-cart-orders-design.md). Plan: [cart and checkout plan](superpowers/archive/plans/2026-11-17-cart-and-checkout.md). Sign-in is described in [shopper authentication](shopper-authentication.md). The owner's Orders list is slice 3; payment is a later phase.

## What shoppers can do

- Use **Skip to content** to reach the main shopping area from the first keyboard tab stop on a published storefront.
- Add products to a cart on a live store page ("Add to cart" on product cards), as a guest or signed in. In a store with a header or navbar navigation the shopper's controls sit at the right of its top bar: signed out, **Sign in with Google** and **Cart (n)**; signed in, **My orders**, an account button (initial and first name) that opens a small panel with "Signed in as …", My orders and **Sign out**, and Cart. Below 1024px wide the buttons show icons only (Sign in says just "Sign in") and My orders is only in the panel; on a phone they share the brand's row, above a full-width search. With a sidebar or no navigation they sit at the top of the page content, as before.
- View and edit the cart at `/store/{publicKey}/cart`, and check out at `/store/{publicKey}/checkout`, which needs Google sign-in and asks for name, email, phone and delivery address. Checkout shows the order summary beside the form (above it on a phone). Under the address, **📍 Add a map pin (optional)** ("Helps the store find you.") opens an OpenStreetMap map: tap or press Enter to drop the pin, drag it or tap again to move it, or **Use my location**. Then "✓ Pin added · Change · Remove". The typed address stays required. Opening the map moves keyboard focus into it (arrow keys pan, Enter drops the pin), and closing it returns focus to the pin controls.
- On a phone, the checkout summary keeps the total visible and **Show order items** expands the item list. If delivery details are missing or invalid, **Place order** moves keyboard focus to the first invalid field.
- See the order at `/store/{publicKey}/order/{number}`. The progress bar shows **Placed → Pay → Fulfilled** or **Cancelled**. The card says **Pay with Stellar** while payment is available and **Payment and refunds** after payment is received. Items and Delivery follow, and the delivery pin links to OpenStreetMap. On a wide screen the payment card is to the left of the other cards. See [Stellar payment](stellar-payment.md).
- Find every order in this store at `/store/{publicKey}/orders` (**My orders** in the header when signed in): newest first, each with its number, date, a short item summary (two lines, then "and N more"), total and where it stands: To pay, Payment arranged by store, Paid, being prepared, Fulfilled, Cancelled or Cancelled — refund due (plus "Paid twice — contact the store"). Filters: All, To pay, In progress, Completed, Cancelled, each with a count. An unpaid order offers **Pay now**, which opens its order page with the payment card; the others offer **View order**. At most the newest 100 are shown.
- Use a **discount code** at checkout. Under the lines in **Your order**, type the code (any letter case) and press **Apply** (or Enter). The summary then shows `Subtotal`, `Discount (CODE) −amount` with a **Remove** button, and the new `Total`; a screen reader is told "Discount (CODE) applied. Total: …". A code that does not apply says why and leaves the total alone: "That code isn't valid." (unknown or deactivated), "That code has expired.", "That code has been used up.", "You've already used that code.", "That code needs an order of at least {min} {asset}.", "That code is for orders in {asset}." or "That code can't be used on this order." (it would take off the whole total, or rounds to nothing). Place order sends the code and the server checks it again; if it no longer applies (used up meanwhile, expired, deactivated, the cart changed) no order is placed, the answer is a 409 `{ error, discount }` with the same message, and the form drops the code and shows the full total. The order page's Items card shows Subtotal, the discount and Total, and the payment card asks for the discounted total. See [discount codes](superpowers/archive/specs/2026-11-18-discount-codes-design.md).
- **Raise a problem with an order** from its order page and talk it through with the store (see [Order issues](#order-issues)). My orders marks orders with an issue, and checkout says "Problems with an order? You can raise them from your order page."
- **Recover from a failure in place.** A cart or order that fails to load says so and offers **Try again**. A failed cart refresh keeps the last cart visible with a warning that its items and total may be out of date. Checkout keeps the delivery details and pauses order placement until the cart refresh succeeds. The order API returns the same 404 for a missing order and an ended session. The page checks `GET /api/shopper/session` before showing "We couldn't find that order." If the session ended, the page and the header both switch to sign-in. Checkout tells the shopper their cart is saved and asks them to re-enter their details after signing in. The order page reminds them to send payment only once and reports three consecutive missed payment checks. Session expiry from the order's issue panel remains a follow-up.
- None of these controls appear in the builder canvas or the owner preview.

## Cart storage

- A **guest cart** is found by an opaque `sorocart-cart` cookie (HttpOnly, SameSite Lax, 30 days, `__Host-` prefix on HTTPS). Only the token's SHA-256 is stored. A cookie that matches no cart is ignored and a fresh cart gets a fresh token.
- A **signed-in shopper** has one cart per account. The next time the cart is read or changed with a guest cookie present, the guest cart merges into the account cart (quantities add and cap at stock; a second merge does nothing) and the cookie is cleared. Because the cart is on the server, it follows the shopper to another device after Google sign-in.
- A shopper signed in to another store counts as a guest here.
- Limits: 1–99 per line, never above stock when adding; at most 50 lines; one asset (`priceAssetCode`) per cart. Lowering a quantity is always allowed, so a shopper can step down to what is left. Carts untouched for 30 days are removed by bounded cleanup on cart writes.

## Prices and money

The server prices every cart from current product rows. Anything price-like in a request body is ignored. Each product's float price is converted once (rounded half up to 7 decimal places, Stellar's precision) to an exact decimal, and lines and totals are summed as decimals. Order and line amounts are `Decimal(20,7)`; amounts reach the browser as strings with at least two decimals. Moving `Product.priceAmount` itself from float to decimal is a separate follow-up migration that needs the owner's approval.

The cart view flags problems: a product no longer available (`missing`), `out-of-stock`, `insufficient-stock` and `mixed-assets`. Checkout is withheld while any exists.

## Checkout

`POST /api/shopper/checkout` needs a shopper session for that store. Only `store`, `name`, `email`, `phone`, `address` and an optional `location` (`{ lat, lng }`, or absent/null for no pin) are read. A location must be two finite numbers, latitude −90 to 90 and longitude −180 to 180; anything else is a 400 "Choose a location on the map again." It is kept to six decimals (about 10 cm). Limits: name 1–100, email valid and at most 254, phone 7–20 characters of digits, spaces and `+-()`, address 5–500. Error messages name the field and never repeat what was typed.

It runs in one database transaction: re-price the cart; refuse an empty cart (400), mixed assets or any flagged line (409 with the issues); for each line subtract stock with a conditional update (`inventory >= quantity`), so two shoppers racing for the last unit cannot both succeed; take the next number for the store (`Store.orderCounter`, so numbers run 1, 2, 3 per store); create the `Order` (status `PENDING`) and `OrderItem` snapshots (name, unit price, asset, quantity); delete the cart. Any failure rolls everything back.

### Checking a discount code

`POST /api/shopper/discount` with `{ store, code }` needs a shopper session for that store and the exact app origin. It prices the shopper's current cart and answers `{ code, subtotal, discount, total, assetCode }` (the code in its stored upper-case form) or a 400 `{ error }` with one of the messages above (an empty code or cart, or a cart that cannot be priced, is a 400 too). Signed out, or signed in to another store, is a 401. It only checks: it takes no use of the code and changes nothing, so the real claim happens in the checkout transaction (the code's row is updated first, which locks it, so two checkouts cannot both take the last use). A use is a placed order that is not cancelled; the owner cancelling an order gives its use back. Like every `/api/shopper/*` response it is `private, no-store` and network-only in the service worker, so it is never cached.

## Orders and privacy

- Order status is `PENDING`, `FULFILLED` or `CANCELLED`; orders are created `PENDING`, and the owner moves them to `FULFILLED` or `CANCELLED`. Pending orders hold their stock until the owner cancels them (which returns it) or fulfils them.
- `GET /api/shopper/orders/{number}` returns an order only to the account that placed it, on the store it was placed on. Another shopper's order, another store's order and an unknown number all return 404.
- Name, email, phone, address and the delivery pin appear only in that response and the confirmation page (the pin as a map and a link to openstreetmap.org), and never in URLs, logs or published snapshots. The pin is personal data with exactly the address's rules. They are shown to the store's signed-in owner on the Orders page (see [owner orders](owner-orders.md)).
- `GET /api/shopper/orders?store={publicKey}` lists only the signed-in account's orders in that store (`{ orders, truncated }`, newest 100). Signed out, or a session for another store, is a 401. It records payments that have arrived first (the same throttled check as the order page), and still answers if that check fails.
- All `/api/shopper/*` responses are `private, no-store` and network-only in the service worker; the cart, checkout, order and order-list pages are too. Map tiles are network-only as well, so no picture of where a shopper lives is kept offline.
- Maps load only when shown: at checkout only after **Add a map pin**, so a shopper who never opens it sends nothing to OpenStreetMap. Leaflet and the tile server live behind two components (`src/components/map`) and `src/lib/map/mapConfig.ts` (`NEXT_PUBLIC_MAP_TILE_URL`, `NEXT_PUBLIC_MAP_ATTRIBUTION`); switching providers later changes only those. The service worker's tile rule is built from the same `NEXT_PUBLIC_MAP_TILE_URL` at build time, so another provider's tiles are never cached either.
- The page addresses `cart`, `checkout`, `order` and `orders` are reserved slugs: a new page cannot take them, and a stored page with one of those slugs fails validation until renamed.

## Order issues

Phase 16 (`feature/order-issues` with `feature/owner-issue-inbox`). Design: [order issues](superpowers/specs/2026-11-19-order-issues-design.md). The owner's side is in [owner orders](owner-orders.md#order-issues).

- **On the order page**, after the Items and Delivery cards, **Problem with this order?** offers **Report a problem**: choose **What went wrong?** (Didn't arrive, Wrong or damaged item, Payment problem, Refund, Something else), write a **Message** and **Send**. The section then reads **Problem: {Reason} · {Status}** with the conversation oldest first (the shopper is "You", the store "Store", each with a date and time), a message box with **Send**, and **Withdraw issue** (asks "Withdraw this issue?" with **Keep issue** / **Withdraw issue**). Statuses: Open, Marked resolved, Resolved, Closed, unconfirmed, Withdrawn.
- When the store marks it resolved, the shopper sees "The store marked this resolved: {Outcome}" (Refunded, Replaced or re-sent, Explained, no change, Other) with **That fixed it** (closes it as Resolved) and **Not fixed** (reopens it). Writing a message meanwhile does not answer: it stays Marked resolved, the store sees it as new, and the choice shows again. Proposals, answers and withdrawals appear in the conversation as short lines ("You said this fixed it", "Reopened: not fixed", "You withdrew this issue", "Closed automatically after 7 days").
- A closed issue is read-only. Within the window the shopper can raise a new one on the same order; the older ones stay below it as **Earlier problem: …**.
- **Markers, no notifications:** "New reply from the store" on the order page; on My orders a row shows **Issue open**, **Issue · new reply** or **Issue · awaiting your answer** (nothing once closed); in every store, whether the shopper's controls sit in the header or at the top of the page, **My orders** gets a red dot and is read as "My orders (new reply)" while a store reply is unread or a resolution is waiting. An open order page and the header check again every 30 seconds while the page is visible, and when the window regains focus.

Rules (`src/lib/issues/rules.ts`, `src/lib/issues/store.ts`):

- **Window:** an issue can be raised while the order is Pending, or until 15 days after it was fulfilled or cancelled (`Order.statusChangedAt`, set with the status; orders changed before it existed use `updatedAt`). Outside it the page says "Problems with this order can no longer be raised here." An issue already open is never cut off.
- **One open issue per order:** opening locks the order row first, then checks, so two tabs opening at once give one issue and one 409 "This order already has an open issue."
- **Messages:** plain text, trimmed, 1–1,000 characters ("Write a message.", "Keep your message under 1,000 characters."), always shown as text and wrapped, never as markup.
- **Limit:** at most 30 messages (opening counts; the event lines do not) per shopper account per store in any 24 hours; over it, 429 "You've sent a lot of messages today. Please try again tomorrow." The owner is not limited.
- **Auto-close:** a resolution left unanswered closes as **Closed, unconfirmed** 7 days after the later of the proposal and the shopper's last message. It is saved only when a person views it (the order page, My orders, the owner's card or list); the 30-second checks and the counts compute it without saving.
- **Unread:** the shopper's text, confirm, reopen and withdraw are new for the owner; the store's text and proposal are new for the shopper; the automatic close is new for neither. Viewing the order page marks it read for the shopper.
- **Stale answers:** an action on an issue that has meanwhile changed (closed, reopened, auto-closed) is a 409 "This issue has changed. Reload to see the latest." and writes nothing; the page shows where it now stands.

| Route | Purpose |
|---|---|
| `GET /api/shopper/orders/{number}/issue?store=` | the order's issues, newest first, with `canOpen`; marks them read and saves a due auto-close (`&poll=1` still marks them read but does not save the auto-close) |
| `POST /api/shopper/orders/{number}/issue` | `{ store, reason, body }` → 201 with the thread |
| `POST /api/shopper/orders/{number}/issue/messages` | `{ store, body }` |
| `POST /api/shopper/orders/{number}/issue/answer` | `{ store, answer: "confirm" \| "reopen" \| "withdraw" }` |
| `GET /api/shopper/issues?store=` | `{ alert }` for the header dot |

They follow the order routes: published store, a shopper session for that store, the account's own order (another account's or store's order, or no session, is a 404 that says nothing about it), the exact app origin for writes. Only the fields listed are read. Issues are private to the shopper who placed the order and that store's owner; every response is `private, no-store` and network-only in the service worker.

## Database

The discount codes feature adds the `DiscountCode` model and, on `Order`, the nullable `subtotal`, `discountCodeId` (set null if a code is ever removed), `discountCode` (the text) and `discountAmount`; an order without them was placed at full price. It is additive. Apply it to the browser-test database with `bash scripts/test-db.sh` (isolated `sorocart_test` only). The local Docker app picks it up with `docker compose -p sorocart up -d --build -V --no-deps app`: the container runs `prisma db push --skip-generate` on start and `-V` renews its volumes so the Prisma client is regenerated. Never run `docker compose down -v`, which deletes the database volume.

Order issues add the `OrderIssue` and `OrderIssueMessage` models, the `IssueReason`, `IssueStatus`, `IssueCloseReason`, `IssueOutcome`, `IssueAuthor` and `IssueEvent` enums, and the nullable `Order.statusChangedAt`. It is additive (no backfill; issues are removed with their order). Apply it the same way: `bash scripts/test-db.sh` for `sorocart_test`, and `docker compose -p sorocart up -d --build -V --no-deps app` for the local app database (never `down -v`).

The slice adds `Cart`, `CartItem`, `Order`, `OrderItem`, the `OrderStatus` enum and `Store.orderCounter`. The delivery pin adds `Order.deliveryLat` and `Order.deliveryLng` (`Decimal(9,6)`, both set or both null). Apply them with an explicitly authorized `prisma db push` per target database (the test database is synced by `scripts/test-db.sh`). Do not push to the development or production database without the owner's approval.

## Tests

Unit tests cover money and pricing, cart storage and merge, checkout and order views, the routes, the cart hook, the product card, the pages and the sign-in control. Discount codes are covered in `discount-codes.spec.ts` (see [owner orders](owner-orders.md)). Order issues are covered in `src/lib/issues/__tests__`, the issue route and component tests, and `order-issues.spec.ts` (see [owner orders](owner-orders.md#tests)). Browser tests (`shopper-cart.spec.ts`, `shopper-checkout.spec.ts`, `shopper-order-history.spec.ts`, plus cases in `shopper-caching.spec.ts`) use the fake Google server and cover guest and signed-in carts, the cross-device cart, stock limits, price and stock changes and deleted products after adding, checkout and its validation, a real two-shopper race for the last unit against Postgres, order isolation between shoppers and stores, tampered request bodies, markup in contact details, accessibility in light and dark, overflow at phone width and service-worker caching.

## Verified refund records

Private order payment details and My orders now include verified refund summaries when available. The order shows each returned transfer's amount, asset, ledger time and Stellar Testnet explorer link. Partial refunds show the remaining amount. A refunded duplicate is labeled separately from a refunded purchase payment; fully returned payments no longer carry an outstanding refund warning. Recording a refund never changes order fulfilment or issue status.

An issue resolution labeled `Refunded` is a store claim, displayed as **Refund reported by store**. It does not itself establish that money moved. Read the order's refund records for verified transfers. Refunds appear on the next order/payment/history read; this increment adds no email, push notification or background refund watcher. See [owner refund behavior and scope](owner-orders.md#verified-refund-records).

The additive `OrderRefund` relation preserves financial audit evidence and restricts order deletion while records exist. This does not authorize deletion or a target schema rollout. The isolated browser-test cleanup explicitly deletes only its own disposable test-owner records before deleting those orders.

## Known gaps

- Orders in XLM or USDC are paid on the Stellar Testnet (see [Stellar payment](stellar-payment.md)); other payment methods are not built yet. "Pending" still means placed, whether or not it is paid.
- Personal data deletion and a privacy notice are still to do (they now cover the pin too), and no shared rate limiter protects cart and checkout writes.
- No address search on the map, and the pin does not fill in the typed address. OpenStreetMap's tile servers are for light use; heavier use needs another tile provider (set `NEXT_PUBLIC_MAP_TILE_URL`).
- Owners see and manage orders on the Orders page; see [owner orders](owner-orders.md).
