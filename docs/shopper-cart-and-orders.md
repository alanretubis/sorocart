# Shopper cart and checkout

Implementation: `feature/cart-checkout` (slice 2 of 3). Design: [shopper sign-in, cart and orders](superpowers/specs/2026-11-17-shopper-sign-in-cart-orders-design.md). Plan: [cart and checkout plan](superpowers/plans/2026-11-17-cart-and-checkout.md). Sign-in is described in [shopper authentication](shopper-authentication.md). The owner's Orders list is slice 3; payment is a later phase.

## What shoppers can do

- Add products to a cart on a live store page ("Add to cart" on product cards), as a guest or signed in. In a store with a header or navbar navigation the shopper's controls sit at the right of its top bar: signed out, **Sign in with Google** and **Cart (n)**; signed in, **My orders**, an account button (initial and first name) that opens a small panel with "Signed in as …", My orders and **Sign out**, and Cart. Below 1024px wide the buttons show icons only (Sign in says just "Sign in") and My orders is only in the panel; on a phone they share the brand's row, above a full-width search. With a sidebar or no navigation they sit at the top of the page content, as before.
- View and edit the cart at `/store/{publicKey}/cart`, and check out at `/store/{publicKey}/checkout`, which needs Google sign-in and asks for name, email, phone and delivery address. Checkout shows the order summary beside the form (above it on a phone). Under the address, **📍 Add a map pin (optional)** ("Helps the store find you.") opens an OpenStreetMap map: tap or press Enter to drop the pin, drag it or tap again to move it, or **Use my location**. Then "✓ Pin added · Change · Remove". The typed address stays required. Opening the map moves keyboard focus into it (arrow keys pan, Enter drops the pin), and closing it returns focus to the pin controls.
- See the order at `/store/{publicKey}/order/{number}`: "Order #N placed", a **Placed → Pay → Fulfilled** progress bar in the store's colour (or "Cancelled"), the payment card first (see [Stellar payment](stellar-payment.md)), and Items and Delivery cards (the Delivery card shows the pin on a still map with **Open in OpenStreetMap**). On a wide screen payment is on the left and the cards on the right.
- Find every order in this store at `/store/{publicKey}/orders` (**My orders** in the header when signed in): newest first, each with its number, date, a short item summary (two lines, then "and N more"), total and where it stands: To pay, Payment arranged by store, Paid, being prepared, Fulfilled, Cancelled or Cancelled — refund due (plus "Paid twice — contact the store"). Filters: All, To pay, In progress, Completed, Cancelled, each with a count. An unpaid order offers **Pay now**, which opens its order page with the payment card; the others offer **View order**. At most the newest 100 are shown.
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

## Orders and privacy

- Order status is `PENDING`, `FULFILLED` or `CANCELLED`; orders are created `PENDING`, and the owner moves them to `FULFILLED` or `CANCELLED`. Pending orders hold their stock until the owner cancels them (which returns it) or fulfils them.
- `GET /api/shopper/orders/{number}` returns an order only to the account that placed it, on the store it was placed on. Another shopper's order, another store's order and an unknown number all return 404.
- Name, email, phone, address and the delivery pin appear only in that response and the confirmation page (the pin as a map and a link to openstreetmap.org), and never in URLs, logs or published snapshots. The pin is personal data with exactly the address's rules. They are shown to the store's signed-in owner on the Orders page (see [owner orders](owner-orders.md)).
- `GET /api/shopper/orders?store={publicKey}` lists only the signed-in account's orders in that store (`{ orders, truncated }`, newest 100). Signed out, or a session for another store, is a 401. It records payments that have arrived first (the same throttled check as the order page), and still answers if that check fails.
- All `/api/shopper/*` responses are `private, no-store` and network-only in the service worker; the cart, checkout, order and order-list pages are too. Map tiles are network-only as well, so no picture of where a shopper lives is kept offline.
- Maps load only when shown: at checkout only after **Add a map pin**, so a shopper who never opens it sends nothing to OpenStreetMap. Leaflet and the tile server live behind two components (`src/components/map`) and `src/lib/map/mapConfig.ts` (`NEXT_PUBLIC_MAP_TILE_URL`, `NEXT_PUBLIC_MAP_ATTRIBUTION`); switching providers later changes only those. The service worker's tile rule is built from the same `NEXT_PUBLIC_MAP_TILE_URL` at build time, so another provider's tiles are never cached either.
- The page addresses `cart`, `checkout`, `order` and `orders` are reserved slugs: a new page cannot take them, and a stored page with one of those slugs fails validation until renamed.

## Database

The slice adds `Cart`, `CartItem`, `Order`, `OrderItem`, the `OrderStatus` enum and `Store.orderCounter`. The delivery pin adds `Order.deliveryLat` and `Order.deliveryLng` (`Decimal(9,6)`, both set or both null). Apply them with an explicitly authorized `prisma db push` per target database (the test database is synced by `scripts/test-db.sh`). Do not push to the development or production database without the owner's approval.

## Tests

Unit tests cover money and pricing, cart storage and merge, checkout and order views, the routes, the cart hook, the product card, the pages and the sign-in control. Browser tests (`shopper-cart.spec.ts`, `shopper-checkout.spec.ts`, `shopper-order-history.spec.ts`, plus cases in `shopper-caching.spec.ts`) use the fake Google server and cover guest and signed-in carts, the cross-device cart, stock limits, price and stock changes and deleted products after adding, checkout and its validation, a real two-shopper race for the last unit against Postgres, order isolation between shoppers and stores, tampered request bodies, markup in contact details, accessibility in light and dark, overflow at phone width and service-worker caching.

## Known gaps

- Orders in XLM or USDC are paid on the Stellar Testnet (see [Stellar payment](stellar-payment.md)); other payment methods are not built yet. "Pending" still means placed, whether or not it is paid.
- Personal data deletion and a privacy notice are still to do (they now cover the pin too), and no shared rate limiter protects cart and checkout writes.
- No address search on the map, and the pin does not fill in the typed address. OpenStreetMap's tile servers are for light use; heavier use needs another tile provider (set `NEXT_PUBLIC_MAP_TILE_URL`).
- Owners see and manage orders on the Orders page; see [owner orders](owner-orders.md).
