# Shopper sign-in, server cart and orders: design

Status: approved by the owner on 2026-11-17. Nothing is built yet. Roadmap home: Phase 8 in [git-strategy.md](../../../git-strategy.md). Payment is a separate later design (see "Stellar payment design" in the same file).

## Intent

A shopper can sign in on a store, add products to a cart that follows them across devices, and place an order with their contact and delivery details. The store owner sees orders in a simple list in the builder and can mark them fulfilled or cancelled. This is the base that later payment methods (Stellar USDC, then manual GCash/Maya/PayPal QR, a gateway, an on-ramp) attach to.

## Decisions the owner made

- The owner sees orders as a **simple list in the builder** with **Mark fulfilled**.
- The cart is **stored on the server** (Option C below), so it must follow a **signed-in shopper** across devices.
- Shopper sign-in is **Google only** to start. Email magic link is wanted next; more social buttons later.
- Checkout collects **name, email, phone and delivery address**.

## Goals

- Google sign-in for shoppers, scoped to one store at a time.
- Server-side cart; a guest cart is kept in a cookie and merges into the account on sign-in.
- Checkout creates an order from the cart. Prices come from the server, never from the browser. Stock is checked and subtracted in one database transaction, so the last item can never be sold twice.
- Owner **Orders** page (`/orders`, linked from the builder toolbar as "Orders (n)") with statuses Pending, Fulfilled, Cancelled. Cancelling a pending order returns its stock.
- Shopper contact details are visible only to that store's signed-in owner.

## Non-goals

- **Payment.** Orders are created without collecting money. "Pending" means placed, not paid. A "Paid" status and payment matching come with the Stellar payment phase.
- Fiat/multi-currency pricing, discount codes, shipping rates and tax, partial fulfilment, refunds, order emails.
- Email magic link and other social providers (next slices; the account model must not block them).
- Shopper account deletion and personal-data erasure tooling, and a shared rate limiter. Both are real gaps to schedule before public launch (see Risks).

## Anti-goals

- Never trust a price, total or stock figure sent by the browser.
- Never expose one shopper's or store's personal data to another store, a public page, a URL, a log or a cached response.
- Never commit Google client secrets.
- No test-only authentication bypass in production code (consistent with `docs/wallet-authentication.md`).

## Constraints

- Testnet and minimal expense: Google OAuth sign-in has no per-login cost and sends no email. No new paid service.
- Builds, schema changes to any shared database, merges and pushes still need the owner's specific authorization (`AGENTS.md`). Local test databases only.
- A change to what a user sees adds or updates a browser test; `npm run test:ui` passes before every commit.
- Keep the offline cache minimal. New private routes must be network-only in the service worker, like the existing auth and draft routes.
- Store handles and subdomains (Phase 15) are planned, so sign-in cannot depend on per-store origins.

## Approaches considered

- **A. Browser cart, server-priced orders, stock taken at checkout.** Simplest, no shopper identity needed. Rejected because the owner wants a cart that follows the shopper across devices.
- **B. Stock taken only on payment or fulfilment.** Simpler for owners but lets two shoppers order the last item. Rejected.
- **C. Server-side cart tied to a signed-in shopper. Chosen by the owner.** Needs shopper identity (hence Google sign-in) and server storage with cleanup. A guest cart in a cookie covers browsing before sign-in.

Sign-in method: wallet sign-in rejected for shoppers (excludes shoppers without a Stellar wallet, who are the target of GCash/Maya); email magic link deferred (needs an email sender); Google chosen first (free, no mail).

## Design

### Slices and branches

1. `feature/shopper-sign-in`: Google sign-in, shopper session, per-store shopper accounts.
2. `feature/cart-checkout`: guest and account carts, checkout, order creation with stock handling, shopper confirmation page.
3. `feature/owner-orders`: owner Orders page, status changes, builder toolbar link.

Each ships and is tested on its own. Slice 2 depends on 1, slice 3 on 2.

### Data model (additions)

- `ShopperAccount`: `id`, `storeId`, `googleSub`, `email`, `name`, timestamps. Unique on `(storeId, googleSub)` and `(storeId, email)`. One account per email per store, so a later email sign-in with the same address lands in the same account.
- `ShopperSession`: same shape as `WalletSession` (SHA-256 hash of an opaque token, expiry, `accountId`). Cookie is HttpOnly, SameSite Lax (needed so the OAuth return works), `Secure` on HTTPS.
- `OAuthState`: short-lived record (state, PKCE verifier, nonce, `storeId`, return path, expiry, browser-binding hash) consumed once, like `WalletChallenge`.
- `Cart`: `id`, `storeId`, optional `accountId`, optional guest token hash, `updatedAt`. `CartItem`: `cartId`, `productId`, `quantity`; unique on `(cartId, productId)`.
- `Order`: `id`, `storeId`, `accountId`, per-store sequential `number`, `status` (PENDING, FULFILLED, CANCELLED), `assetCode`, `total`, shopper `name`, `email`, `phone`, `address`, timestamps.
- `OrderItem`: `orderId`, nullable `productId` (set null if the product is later deleted), copied `name`, `unitPrice`, `assetCode`, `quantity`. The copy keeps old orders correct after product edits.
- Amounts: `Product.priceAmount` and `compareAtPrice` are currently floating-point (`Float`), which cannot hold many decimal amounts exactly. Orders therefore use exact decimals: order totals and line prices are `Decimal(20,7)` (Stellar has 7 decimal places). When the server prices a cart it converts each product's float price once, rounding to 7 places, then sums in decimals, never in floats. The order copies that unit price, so later product edits never change it. Amounts reach the browser as strings. Moving `Product.priceAmount` itself to `Decimal` is a separate follow-up migration on existing data and needs the owner's explicit approval; it is not part of this phase.

### Shopper sign-in (Google)

- Authorization-code flow with PKCE, `state` and `nonce`. The shopper clicks "Sign in with Google" in the cart or checkout (not on every page).
- One fixed SoroCart callback address (`/api/shopper/auth/google/callback`). Google only redirects to pre-registered addresses, so per-store handles and subdomains cannot be callbacks. The store and a return path are carried in `OAuthState`; the return path must be a relative `/store/{publicKey}...` path and is validated against that rule.
- The server exchanges the code at Google's token endpoint over TLS and validates the ID token claims (issuer, audience, expiry, nonce, verified email). Because the token comes straight from the token endpoint over TLS, signature verification can be skipped per OpenID Connect Core 3.1.3.7, so no new dependency is needed. (Builder's call; revisit if a library is preferred.)
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` come from environment files only. Provider endpoint URLs are configurable for tests and honoured only when the app runs on a loopback address (the browser tests run a production build, so NODE_ENV cannot be the test).
- Owner sessions and shopper sessions are separate cookies and tables. A shopper session never grants owner access.

### Cart and checkout

- Guest: an opaque cookie token keys a `Cart`; stored hashed. Signed in: the cart belongs to the account. On sign-in the guest cart merges into the account cart (quantities add, capped at stock).
- Adding to cart, changing quantity and removing are POSTs checked for exact origin and fetch metadata, with bounded bodies, like the existing store writes.
- The cart view re-reads product price and stock each time and shows changes ("price changed", "only 2 left") before checkout.
- Checkout requires sign-in. The form is prefilled from the account (name, email) and validated server-side: name, email, phone, address, with length limits. One asset per order: a cart mixing assets is rejected with a clear message.
- Placing the order runs in one transaction: re-price from products, reject if any item exceeds stock, subtract stock with a conditional update (`inventory >= quantity`), create `Order` and `OrderItem` rows, empty the cart. Two shoppers racing for the last item: one succeeds, the other gets a clear out-of-stock message.
- Shopper sees a confirmation page for the order they placed. A full "my orders" history is not in this phase.
- Storefront UI: "Add to cart" on product cards on public pages only (the builder canvas keeps non-interactive previews), a cart link with a count in the store header, `/store/{publicKey}/cart` and `/store/{publicKey}/checkout`.

### Owner Orders

- `/orders` is owner-only, in the style of the Products page. Newest first; number, date, items, total, status, shopper details. **Mark fulfilled** and **Cancel**. Cancelling a pending order returns stock in the same transaction as the status change. Fulfilled and cancelled orders cannot be changed back (builder may relax this).
- API routes verify store ownership with the existing wallet session and return 404 for foreign orders, like products.

### Privacy and caching

- Shopper name, email, phone and address are readable only through owner-authenticated order routes and the placing shopper's own confirmation. They are never logged, never in URLs, never in public pages or published snapshots.
- All shopper/cart/order API responses send `Cache-Control: private, no-store`. New private pages and routes get network-only rules in the service worker, in the same spirit as the existing auth and draft rules.
- Carts untouched for 30 days are removed by bounded opportunistic cleanup on cart writes (same style as challenge cleanup). Orders are kept.

### Testing

- Unit tests for cart merge, price and stock validation, status transitions, return-path validation, claim validation.
- API tests including cross-store and cross-owner access attempts, concurrent last-item checkout, tampered price and quantity bodies.
- Browser tests per slice with a **local fake Google OpenID server** started by the test setup and wired through the configurable endpoint URLs. No production bypass route. Includes accessibility checks on cart, checkout, confirmation and Orders pages and both desktop and mobile projects.
- Database changes use `scripts/test-db.sh` and local databases only; any other database needs explicit authorization.

## Risks and follow-ups to schedule

- Storing shopper personal data creates obligations (access, deletion, retention). Account deletion and erasure tooling, plus a privacy notice for stores, should land before public launch.
- No shared rate limiter exists yet; sign-in start, cart writes and checkout are abuse targets.
- Unpaid pending orders hold stock until cancelled; automatic expiry arrives with payment.
- Google OAuth app setup and any consent-screen or verification requirements must be checked against Google's current rules before launch. Whether sign-in works for the external testers needed in development is also unverified.
- Phase 3's Soroban escrow checkout still overlaps this phase. This design keeps the order model independent of how payment is collected, so escrow can attach later.

## Left to the builder

Exact table and column names, indexes, error wording, the rounding rule detail (round half up to 7 places unless a reason is found), how the fake Google server is run, UI layout of cart and checkout, and whether to relax the status-transition rule. Each should be noted in the plan.
