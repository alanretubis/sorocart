# SoroCart roadmap (phase detail)

The status summary agents read is in [git-strategy.md](git-strategy.md#roadmap-status). This file holds the full scope, notes and decisions for each phase; open only the phase you are working on.

## Current delivery order

1. **Finish partly built features.** Verify the PWA and offline storefront on the release target. Test picture uploads against the real Cloudflare R2 service. Finish order issue follow-ups and the Gaian sandbox checks. Track provider-dependent Gaian work against the [sandbox prerequisites](gaian-sandbox.md).
2. **Tenant billing, subscriptions, and account management.** Reuse the merged merchant billing and platform admin features, then complete the tenant-facing workflows in the order set out in [Phase 17](#phase-17-platform-admin-and-merchant-billing-priority-in-progress).

Storefront subdomains and custom domains are on hold until a production domain is available. Storefronts are served at `/s/{handle}`, and old `/store/{publicKey}` links redirect there. [Domain plan](#phase-15-store-handles-short-links-and-subdomains-partly-built)

## Phases

Phase numbers identify the original roadmap. Use the current delivery order above for scheduling.

### Phase 1: Infrastructure & Foundation
- `feature/docker-scaffold`: Base Docker Compose setup, Next.js init, and PostgreSQL connection.
- `feature/pwa-shell`: Manifest, Service Worker, and basic installable app structure.
- `feature/stellar-auth`: Wallet connection (Freighter/Albedo) and public key authentication.

### Phase 2: The Store Builder (The Editor)
- `feature/dnd-canvas`: The core drag-and-drop engine and component placement logic.
- `feature/layout-persistence`: Saving and loading store JSON configurations to PostgreSQL.
- `feature/theme-engine`: Real-time CSS variable updates for store branding.

### Phase 3: Blockchain Commerce (Soroban)
- `contract/escrow-logic`: Rust implementation of the payment locking and release system.
- `contract/loyalty-tokens`: Logic for custom asset issuance and loyalty minting.
- `feature/checkout-flow`: Frontend integration with the Escrow contract.

### Phase 4: Networking & Routing

Subdomain routing and custom-domain work are on hold. The design and prerequisites are tracked in [Phase 15](#phase-15-store-handles-short-links-and-subdomains-partly-built).

### Phase 5: Optimization & PWA
- `feature/offline-cache`: IndexedDB implementation for store snapshots.
- `feature/mobile-ux-polish`: Mobile-first UI adjustments and PWA performance tuning.
- `feature/collapsible-sidebar`: The component palette lives in the builder's left sidebar. The desktop sidebar starts open and remembers the owner's preference. On phones, **Blocks** opens the library on demand.

### Phase 6: Public Storefront & Shopping MVP
- `feature/public-storefront`: `/store/{publicKey}` route rendering a store's published snapshot read-only for shoppers. Gates every feature below — no public shopping surface exists yet.
- `feature/store-publish-preview`: Draft/publish split. Builder edits are saved to a draft (auto-save is off by default; the owner can switch it on, or press Save changes), `/store/{publicKey}` shows only the explicitly published snapshot, and `/store/{publicKey}/preview` shows the draft with a Publish action.
- `feature/product-search-filter`: Client-side search/filter over the storefront's product grid.
- `feature/low-stock-indicator`: Inventory threshold field plus a visual low-stock badge in the Product Manager.
- `feature/theme-presets`: One-click starter theme presets in the Theme Editor, as an alternative to configuring colors from scratch.
- `feature/builder-dashboard`: Basic counts dashboard (products, contact submissions) in the builder.

**Deployment blocker introduced by this phase:** `feature/public-storefront` makes storefront links shareable by design — but every `/api/store/*` write endpoint (`layout` POST, `published` POST, `products` POST/PATCH/DELETE, `contact` POST) still trusts a bare `publicKey` or record id with no ownership check, the same trust model these endpoints had before this phase. Before this phase, an attacker needed to discover those ids themselves; a shared storefront link now hands over the `publicKey` and every product id directly. `/store/{publicKey}/preview` also shows the unpublished draft and a working Publish button to anyone with the link, and `POST /api/store/published` accepts any caller who knows the `publicKey`, so anyone can push the current draft live. **Do not publicly deploy or encourage merchants to share `/store/{publicKey}` links until `/api/store/*` writes require proof of wallet ownership** (e.g. a signed-challenge or session scheme tied to the connected Freighter wallet). Testnet/internal use is unaffected.

### Phase 7: Catalog Depth
- `feature/product-variants`: Size/color/etc. variants, extending the `Product` model with a variant relation.
- `feature/variant-picker`: Variant selector on storefront product cards (depends on `product-variants`).
- `feature/product-reviews`: Customer ratings and reviews on products.
- `feature/bulk-product-editing`: Bulk price/stock updates across multiple products at once in the Product Manager.

### Phase 8: Transactions
- `feature/shopper-sign-in` (built, in review): Google sign-in for shoppers, scoped per store (first slice; see `docs/shopper-authentication.md`; design: `docs/superpowers/archive/specs/2026-11-17-shopper-sign-in-cart-orders-design.md`).
- `feature/cart-checkout` (built, in review): Server-side cart tied to the signed-in shopper, checkout and new `Order`/`OrderItem` models (depends on `shopper-sign-in`; see `docs/shopper-cart-and-orders.md`).
- `feature/owner-orders` (built, in review): Owner Orders list in the builder with Mark fulfilled and Cancel (depends on `cart-checkout`; see `docs/owner-orders.md`).
- `feature/stellar-payment` (slice 1 built, in review): Stellar payment at checkout for XLM and USDC on Testnet, detected by checking the network when an order is looked at (QR code and copyable address and memo; see `docs/stellar-payment.md`). `feature/stellar-freighter-pay` (slice 2 built) adds the Pay with Freighter button. `feature/checkout-map-payment-page` (built, in review) adds an optional delivery map pin at checkout (OpenStreetMap), a two-column checkout and order page with a progress bar in the store's colour, and the double-payment warning (see `docs/superpowers/archive/specs/2026-11-18-checkout-map-and-payment-page-design.md`). Design below and in `docs/superpowers/archive/specs/2026-11-17-stellar-payment-design.md`.
- `feature/shopper-order-history` (built, in review): A **My orders** page for signed-in shoppers, with status labels, filters and Pay now for unpaid orders (see `docs/shopper-cart-and-orders.md`; design: `docs/superpowers/archive/specs/2026-11-18-shopper-order-history-design.md`).
- `feature/discount-codes` (built, in review): Discount codes: owners create percent or fixed codes on a **Discounts** page (expiry, uses cap, once per shopper, minimum order) and shoppers apply one at checkout (depends on `cart-checkout`; see `docs/shopper-cart-and-orders.md` and `docs/owner-orders.md`; design: `docs/superpowers/archive/specs/2026-11-18-discount-codes-design.md`).

#### Stellar payment design (proposed, not built)

Stellar cannot receive fiat directly, so "fiat" here means a fiat-pegged asset (USDC) priced from a fiat amount. Testnet first, per the project rules.

- **Pricing:** products are priced in a fiat amount (USD to start; more currencies are a later decision). The accepted asset is USDC, with XLM optional. The amount to pay is computed when the order is created and stored on it.
- **Receiving address:** the owner sets it in a payment settings tab (default: the wallet they sign in with). The store never holds funds: payment goes straight to the owner.
- **Two ways to pay at checkout:**
  - A wallet button using Freighter (desktop).
  - A QR code carrying a SEP-7 `web+stellar:pay` link (destination, asset, amount, memo) for any SEP-7 wallet on mobile. Whether Varial supports SEP-7 is unverified; check before promising it.
- **Matching a payment to an order:** every order gets a unique memo. The server watches the store's address on Horizon and marks the order paid when a payment with that memo, asset and amount arrives. An order that is not paid before an expiry time is cancelled.
- **Order status:** `Order` carries a status (pending, paid, expired) and the payment method. The status is the same whichever method confirmed it, so later methods reuse it.
- **Costs:** no custody and no fees beyond the network fee. Shoppers need USDC already.
- **Checks to run before building:** the Phase 8 / Phase 3 reconciliation below, the SEP-7 wallet support above, and wallet ownership (payment settings and order status changes are owner-only writes, so they use the existing wallet session; see `docs/wallet-authentication.md`).

Later methods build on the same `Order` and "paid" status (not scheduled):

- `feature/payment-manual-qr`: the owner uploads a GCash, Maya or PayPal.me QR or link. The shopper pays and enters the reference number, and the owner marks the order paid. No fees and no integration, but it relies on trust.
- `feature/payment-gateway`: a Philippines-focused gateway (for example PayMongo or Xendit, coverage and fees to verify) for GCash, Maya and cards, with automatic confirmation by webhook. Each owner brings their own gateway account and keys, stored encrypted, so SoroCart never handles buyer funds. SoroCart holding the merchant account is rejected: it would make SoroCart a payment handler with compliance burden.
- `feature/payment-onramp`: a SEP-24 anchor flow so a shopper with only a bank or card can buy the asset, then pay as above. Needs a partner anchor.

Note: this phase's cart/checkout work overlaps with Phase 3's `feature/checkout-flow` and escrow contracts. Phase 3 scopes a Soroban-escrow-based checkout; this phase scopes a simpler cart-and-pay flow. Reconcile the two before starting Phase 8 — they may turn out to be the same work, or Phase 8 may become the frontend half of Phase 3's `checkout-flow`.

### Phase 9: AI-Assisted Tools (optional)
- `feature/ai-product-copy`: LLM-assisted drafting of product descriptions/titles. Requires a separate decision on LLM provider and API cost before scoping — not just a feature choice like the others on this list.

### Phase 10: Store Customization
- `feature/store-customization`: Owner-configurable storefronts. Editable settings for every block (text, headings, buttons and links, alignment), multiple pages per store (`/store/{publicKey}/{slug}`), and a configurable navbar or sidebar linking to those pages or to outside addresses. All of it goes through the existing draft, preview and publish flow. Plan: `docs/superpowers/archive/plans/2026-11-04-store-customization.md`.

Note: numbered after Phase 9 but independent of Phases 7–9, so it can be built first. It adds pages and links to the same unauthenticated `/api/store/*` write endpoints, so the Phase 6 deployment blocker still applies.

### Phase 11: UI Framework, Layout Controls and Templates
- `feature/shadcn-ui`: Adopt shadcn/ui (Radix primitives on Tailwind) for the builder's forms, dialogs, alerts and toasts, and for the storefront's controls without changing the storefront's look. No data changes.
- `feature/layout-controls`: Per-block size and appearance (width on a 12-column grid, minimum height, padding, background, corners) and drag-and-drop to place, resize and insert blocks and to reorder pages and navigation links. Depends on `feature/shadcn-ui`. Plan: `docs/superpowers/archive/plans/2026-11-04-ui-framework-and-layout-controls.md`.
- `feature/default-template`: Starter templates (a Marketplace layout as the default, and Blank), offered when a store is empty and through a confirmed "Start from template" action. Depends on `feature/layout-controls`.
- The editor bar switches pages and shows save, preview and publish controls. Secondary actions live in **Store**. The left navigator switches between the drag-and-drop block library and the page outline. Select a block on the canvas or in the outline to edit its content and layout in the wide-screen inspector or the inline panel on smaller screens.

Note: depends on Phase 10 (`feature/store-customization`). Layout settings live inside the existing block JSON, so there is no schema change. The Phase 6 deployment blocker still applies.

### Phase 12: Browser UI Testing (done)
- `feature/browser-ui-tests` (done): Real-browser tests (Playwright on Chromium) that check what a shopper or owner actually sees: layout geometry, interactions with real pointer and keyboard input and accessibility scans, against an isolated test database. Screenshots are review artifacts and are never committed. UI checking runs before every commit and in CI. Plan: `docs/superpowers/archive/plans/2026-11-05-browser-ui-testing.md`.

Note: implemented and merged before Phase 13, so the marketplace components are built with browser tests from the start (see `docs/testing.md`).

### Phase 13: Marketplace Components (in progress)
- `feature/image-support` (done): Image addresses on the hero and a standalone Image block.
- `feature/product-merchandising` (implemented; full UI gate and independent QA pending): Product `category`, `featured` and `compareAtPrice` (additive schema); an edit action in the Product Manager; a text "Sale" badge with accessible Was/Now amounts on the shared product card; and product grid source (all, featured or one category), sort and limit. Product changes stay live; grid settings follow draft and publish. Plans: `docs/superpowers/plans/2026-11-16-release-and-merchandising.md` and `docs/superpowers/plans/2026-11-15-product-merchandising.md`. Target-database rollout of the new columns is a separate, authorized step.
- `feature/products-page`: Product management moves out of the cramped builder side column onto its own `/products` page (owner-only, reached from a compact "Manage Products" card). The page adds search over name, description and category, filters for category, stock, featured and on-sale, a result count, and a multi-line Description field with a character count. Also fixes the contrast issues recorded as `A11Y-007` and `A11Y-008` and the low/out-of-stock label colours, so those exceptions are removed.
- `feature/builder-toolbar`: Removes the builder's right pane. Preview and Publish (with the publish status) move into the Editing row beside Start from template, with a Products link and a Store settings dialog (Pages, Navigation, Theme, Dashboard tabs). Page switching stays one click away in a row above the canvas, and block settings always open inline under their block. The left library keeps floating at xl, and inline settings start to its right so nothing is covered.
- `feature/store-header` (done): A header navigation style with product search and a product results page with sorting; the Marketplace template now uses it. Deferred to later branches: the department strip and "All" menu (they need product categories), filters and the "newest" sort, and the notice banner.
- `feature/promo-cards`: Promo cards (2×2 tile cards and link cards).
- Store-level footer, optional Hero slides, and catalog controls (done) are merged with `feature/storefront-completion` (PR #88). A per-page Footer block already exists from `feature/display-blocks`.
- `feature/display-blocks` (done): Eight blocks that need no new data: Button, Divider, Feature strip, FAQ, Testimonials, Notice banner, Image gallery and Footer, with a shared list editor for their settings.
- `feature/promo-rail-and-product-row` (done): A promo card rail and a product row, both scrolling sideways.
- `feature/wide-builder-layout` (done): The builder fills the width with a searchable component library on the left and a settings panel on the right.
- `feature/marketplace-template-v2`: Rebuild the default template from the new components. (Done: the Marketplace template was rebuilt on the new blocks by `feature/store-type-templates`.)
- `feature/newsletter-signup` (done): A Newsletter block that stores visitor sign-ups per store, with the subscriber count on the builder Dashboard.

Note: `feature/image-support`, `feature/store-header`, `feature/wide-builder-layout`, `feature/display-blocks`, `feature/promo-rail-and-product-row` and `feature/newsletter-signup` are implemented; `feature/product-merchandising` is implemented and awaiting verification and review; `feature/promo-cards` is a proposal; `feature/marketplace-template-v2` is done (the Marketplace template was rebuilt on the new blocks by `feature/store-type-templates`). Depends on Phase 11. Review and plan: `docs/superpowers/plans/2026-11-05-marketplace-components-recommendation.md`.

### Phase 14: Richer UI, Templates and Store Identity (partly built)
- `feature/media-library-image-picker` (implemented; required UI verification passed; ready for independent QA): The limited Image/Hero inline picker uses the existing 65 bundled hero, promo and product pictures. Plan: `docs/superpowers/plans/2026-11-12-starter-image-picker.md`. Uploads, product/gallery/promo/identity pickers and automatic images for new blocks remain pending.
- `feature/landing-wallet-nav` (done): A visitor landing page with template previews and a shared site header for wallet connection, address copying and disconnecting. Stored sessions load before visitor controls appear; blocked or corrupt storage falls back to the landing page. Plan: `docs/superpowers/archive/plans/2026-11-12-landing-and-wallet-nav.md`.
- `feature/rich-ui-polish`: A shared set of visual tokens for the storefront and the builder: an elevation scale (shadows), hover, focus and press effects on cards, buttons and links (lift, soft shadow, gentle scale), image zoom on product cards and a soft reveal as blocks scroll into view. An "Effects" choice in Store Theme (None, Subtle, Lively) lets the owner tone it down. Every effect respects `prefers-reduced-motion` and keeps text contrast.
- `feature/store-identity`: Store name, logo, tagline, favicon and a share image per store, shown in the header navigation, the browser tab title, the published page's metadata and the web app manifest. The logo starts as an image address; uploads follow when file storage lands.
- `feature/media-library` (uploads done as `feature/r2-uploads`, PR #95): Owner-managed uploads beside every image address field, stored in Cloudflare R2. Starter images and image addresses still work. See [uploads](uploads.md). Switching between storage providers remains a [proposal](deployment.md#provider-selection-and-switching).
- `feature/store-type-templates` (built): Templates for specific kinds of store (for example fashion, electronics, food and grocery, home and living, beauty, digital goods and art), each a ready-to-edit store with its own theme, pages, blocks, copy and sample products, plus a template picker with previews and categories.

Note: `feature/store-type-templates` and the limited Image/Hero picker are built. Picture uploads are merged (PR #95); `feature/rich-ui-polish` remains pending. Store Identity is merged (PR #88) and uses existing theme JSON. Depends on Phase 13 (the new blocks and the wide builder). Original scope and decisions: `docs/superpowers/plans/2026-11-11-richer-ui-templates-and-identity-proposal.md`.

Progress: `feature/store-type-templates` delivers the template collection (Retail, Clothing, Cosmetics, Sports, the rebuilt Marketplace and Blank) in a picker with category chips, a first set of bundled starter pictures (original SVG art generated by `npm run media:generate`) and optional sample products that can be removed again. The Image/Hero starter picker uses that artwork. The Store Identity editor is merged with the shared footer and Hero slides (PR #88). Design: `docs/superpowers/archive/specs/2026-11-11-store-type-templates-design.md`.

### Owner accounts (before project 2)

Status: merged into `develop` (PR #92). Not released.

An owner can sign in with Google or an emailed code and build stores without a wallet. The wallet is needed to publish: it is linked to the account on the first publish, one wallet per account. Existing wallet owners keep signing in with their wallet. Platform admins become accounts that sign in with an emailed code only. The release drops wallet sessions (every owner signs in once more) and needs the admins added again by email. Design: [owner accounts](superpowers/specs/2026-12-14-owner-accounts-design.md). Steps: [owner accounts rollout](deployment.md#owner-accounts-rollout). Required subscriptions (project 2) followed as [account plans](deployment.md#account-plans-rollout) (PR #93).

### Phase 15: Store Handles, Short Links and Subdomains (partly built)

The subdomain and custom-domain steps are on hold until a production domain is available and normal release requirements are met.

Progress: `feature/multi-store-handles` (Release A, merged in PR #89) delivers the handle, handle redirects and `/s/{handle}` below, and lets one wallet own several stores: owner and platform-admin APIs name the store they act on, and `/store/{publicKey}` links redirect to the owner's first store. Store creation is capped by `MAX_STORES_PER_OWNER` (default 1). Store limits and plans followed in project 2 (PR #93); the account page and cross-store billing view are project 3. Release B (handle required) follows after deploy. Rollout: [deployment](deployment.md#multi-store-rollout-store-handles). Design: [multi-store handles](superpowers/specs/2026-12-13-multi-store-handles-design.md).

Before Release A a store's address was `/store/{publicKey}`: a 56-character Stellar address that was long to share, published the owner's wallet address in every link and was not a name. A subdomain alone does not fix that (`GABC…` would not fit a 63-character DNS label either), so the unique store handle comes first and everything else is a way of showing it. Build in this order; each step is useful on its own and costs nothing extra to run until the last.

- `feature/store-handle`: A unique, owner-chosen handle per store (additive `Store.handle`, nullable at first so existing stores keep working). Rules: lowercase `a-z`, `0-9` and `-` only (no Unicode, which avoids look-alike names), 3 to 63 characters, no leading or trailing hyphen, unique ignoring case. A reserved list (at least `www`, `api`, `admin`, `app`, `mail`, `static`, `store`, `s`, plus the brand name) is refused. Claiming and changing it is an owner-only, session-checked write like the other `/api/store/*` writes, with a clear "taken" or "reserved" message. Part of `feature/store-identity` (Phase 14), which can share the Store settings screen.
- `feature/handle-redirects`: Renaming a handle must not break shared links. Keep the old handle reserved for its previous owner and redirect it to the current one (permanent redirect), and rate-limit renames. Until this lands, the first handle choice is final.
- `feature/short-store-links`: Serve the public storefront at `/s/{handle}` (and its pages and results page under it). The `/store/{publicKey}` address keeps working, so no existing link breaks, but the builder, Preview and Publish panels show the handle address once one is set, and the wallet address stops appearing in links the owner is encouraged to share. No DNS or certificate work, so this is free to run on a single host and single certificate.
- `feature/subdomain-routing` (the Phase 4 item, now a routing layer over the handle): Next.js middleware maps `{handle}.{root-domain}` to the same storefront. It serves only public storefront routes. The builder and every owner API stay on the main domain. Local development uses `*.localhost`, which needs no setup in current browsers.
- `feature/custom-domain-api` (Phase 4, unchanged and last): a store's own domain by CNAME. Only start it when someone needs it.

**Security rules to settle before the subdomain step**
- **Cookies:** the wallet session cookie stays host-only. Never set `Domain=.{root-domain}`, which would let every store subdomain read an owner's session. Subdomains must not receive or set it.
- **Origin checks:** the write routes accept only the configured app origin (`NEXTAUTH_URL`), and the contact and newsletter sign-ups use the same check, so storefront forms on a subdomain would get 403s. Add an explicit, narrow allowance for shopper-facing writes from a verified store origin (the host must match an existing handle). Owner writes get no such allowance.
- **Squatting and impersonation:** handles are first come, first served, so someone can register a brand they do not own. Before launch, decide the reservation list, a way to report and reclaim a handle, and keep a manual review step; automated moderation is not needed at this size.
- **Per-origin storage:** each subdomain is its own origin for the service worker, cache and local storage. Check that the offline cache and the private-API exclusions still hold per origin, and keep the offline cache minimal.

**Hosting online only: certificates at minimal cost.** The only unavoidable recurring cost for the subdomain step is the domain name itself; the options below add no certificate fee.
- **`/s/{handle}`:** one ordinary certificate for the root domain. Free (Let's Encrypt or the host's own). Do this first and stop here if subdomains are not needed yet.
- **Wildcard subdomains, simplest:** put the domain's DNS on a free DNS and proxy service that supplies a free wildcard certificate for the root and its first-level subdomains. Nothing to renew, but it ties DNS to that provider and covers only one subdomain level (`{handle}.example.com`, not `a.b.example.com`).
- **Wildcard subdomains, self-managed:** a free Let's Encrypt wildcard certificate is issued with the DNS-01 challenge, which needs a DNS provider with an API so renewal can be automated (about every 60 days). One certificate covers every handle, so there is no per-store issuing and no rate-limit exposure per new store.
- **Per-store certificates on demand** (for example Caddy's on-demand TLS) issue a certificate the first time a hostname is requested. Free, but Let's Encrypt rate-limits new certificates per registered domain (about 50 a week at the time of writing; check the current limits), and the server must verify that the hostname is a real handle before issuing, or anyone could force issuance. Prefer this only for custom domains, not handles.
- **Not worth the cost now:** paid wildcard certificates, and per-store custom-domain services, until custom domains have real demand.
- Everything above assumes the app runs behind a reverse proxy that terminates TLS and forwards the original `Host` header. See `docs/infrastructure.md` for the domain model.

Note: depends on Phase 14's `feature/store-identity` for the settings screen; the handle itself needs only an additive schema change and the existing owner-session writes. It does not remove the Phase 6 requirement that owner writes are session-checked, and the wallet-address URL remains public by design (it is a public key, not a secret). Schema rollout needs the same authorized, backed-up process as other schema changes.

### Phase 16: Order Issues and Appeals (partly built)

Today a shopper with a problem on an order has no way to raise it in SoroCart: there is no contact from the order page, the owner can only mark an order fulfilled or cancel it, and refunds are out of scope (`docs/owner-orders.md`). Orders already reach states that need one, such as "Paid twice — contact the store" and "Cancelled but paid. Refund the shopper." This phase lets a signed-in shopper appeal an issue on their own order and the owner answer and resolve it, all inside the store. Build in this order; each step is useful on its own.

- `feature/order-issues` and `feature/owner-issue-inbox` (built, in review; designed together: `docs/superpowers/specs/2026-11-19-order-issues-design.md`): A shopper opens an issue on their own order (reasons: Didn't arrive, Wrong or damaged item, Payment problem, Refund, Something else) any time until 15 days after it is fulfilled or cancelled, and the shopper and the store hold a conversation on it. The owner proposes a resolution with an outcome; the shopper confirms or reopens it, and an unanswered proposal closes itself after 7 days as unconfirmed. Statuses: Open, Proposed, Closed (confirmed, unconfirmed or withdrawn). Private to the shopper and the owner, with new-reply markers on both sides (no notifications). Orders gains an Issues filter and the toolbar an Issues count. Additive schema.
- `feature/issue-refund-record` (merged in PR #65; Testnet acceptance passed 2026-12-03): Owners record independently sent partial/full Testnet refunds against specific original payments. The server verifies ledger evidence; immutable records, per-payment balances and transaction links appear to owner and shopper, separately from issue outcomes and fulfilment. SoroCart never sends funds itself. Plan and execution gates: `docs/superpowers/plans/2026-11-23-issue-refund-record.md`.
- `feature/issue-notifications` (later): tell the other side when an issue is opened or answered. Needs an email or notification channel the app does not have yet; until then both sides see updates when they next open the order.

**To settle before designing**
- **Who decides:** the store resolves its own issues. SoroCart acting as the judge between shopper and store is out of scope, for the same reason SoroCart does not hold funds (see the payment notes in Phase 8). If an outside appeal is ever wanted, it belongs with Phase 3's escrow, where held funds could be released or returned on an outcome.
- **Time limits:** how long after an order (or after fulfilment) an issue can be opened, and whether a resolved issue can be reopened.
- **Evidence:** photos would help (a damaged item) but the app cannot store uploads yet; text only at first, or an upload store decided first.
- **Abuse:** limit how many issues an account can open, and keep messages plain text with length limits.

Progress: the first bullet is built (see `docs/shopper-cart-and-orders.md#order-issues` and `docs/owner-orders.md#order-issues`); the questions above were settled in its design (the store decides, a 15-day window after fulfilment or cancellation, text only, one open issue per order and 30 messages a day). `feature/issue-refund-record` is merged. Issue notifications remain pending.

Note: depends on Phase 8 (shopper sign-in, orders, My orders, owner Orders). Schema rollout needs the same authorized process as other schema changes.

### Phase 17: Platform Admin and Merchant Billing (priority, in progress)

Schedule the remaining work in this phase after the partly built features in the [current delivery order](#current-delivery-order).

The platform admin dashboard, billing policy modes, plans, merchant opt-in, subscription invoices, manual payment reconciliation, commission ledger, and commission statements are merged into `develop`. They use the existing verified wallet and store relationships. See [current billing behavior](platform-admin.md).

1. **Tenant billing.** Bring balances, invoices, recorded payments, credits, and commission statements into a coherent tenant-facing billing view. Reuse the existing records and audit trail. Decide whether billing stays per store or can cover multiple stores before changing how records are linked. Keep bills scoped to the verified tenant and test effective dates, partial payments, reversals, and duplicate events.
2. **Subscriptions.** Complete the owner’s plan and subscription workflow from the existing opt-in. Show plan terms, renewal date, status, and the effective date of requested changes. Set the rules for plan changes, cancellation, and renewal before enabling those actions. Preserve historical terms and invoices. Automatic collection remains a separate decision about the payment method, retry behavior, and reconciliation.
3. **Account management.** Give the merchant owner one place to view their account, associated store, billing contact, and account status. Keep platform admin authorization separate from tenant access. Define additional roles, invitations, wallet recovery, and ownership transfer before implementing any change to who can access a store or its billing records.

Before rollout, verify that a second tenant cannot view or change the first tenant’s billing or account. Check each owner and platform admin workflow on desktop and mobile. Retain production schema review and release verification for any new rollout.

### Phase 18: Stellar Checkout Release Readiness (high priority, proposed)

- **Public source release.** Prepare a public SoroCart repository with the code and assets needed to run the current product. Review the proposed contents and any history to be published for secrets, private data, and asset licensing. Publish after owner approval.
- **Reproducible setup.** Verify a clean checkout can start the app and database with Docker using documented Testnet settings. Replace the placeholder clone URL and explain the Stellar SDK, supported wallets, and Horizon payment verification. List shipped features separately from planned Soroban escrow and loyalty.
- **End-to-end Testnet demo.** Prepare a sample store and test wallets. Demonstrate publishing the store, placing an order, paying the merchant in Testnet USDC, and confirming that the shopper and merchant both see the order as paid. Record the transaction hash and explorer link. Capture a short walkthrough and evaluate a hosted Testnet demo under the Phase 6 deployment gate.
- **Additional payment providers.** Evaluate Fystack for managed Stellar wallets and Gaian for local QR and bank payments. Confirm sandbox access, regional coverage, custody responsibilities, and payment reconciliation before choosing an integration. The existing Stellar checkout can be demonstrated independently.
- **Identity verification via Gaian.** Add a KYC onboarding flow for users whose Gaian payment method requires identity verification. Confirm which users and markets require verification, validate the flow in Gaian's sandbox, and show verification status and next steps before enabling the applicable payment method. Keep identity documents with Gaian where supported and retain only the provider reference and status SoroCart needs. See the [Gaian sandbox pilot](gaian-sandbox.md).
- **Repository basics.** Add `CONTRIBUTING.md` and `SECURITY.md`. *Problem:* outside developers do not know how to help or where to report a vulnerability.

Start with public source preparation and the Testnet checkout walkthrough. Use the walkthrough to verify the setup instructions before release.

### Phase 19: Post-Quantum Security (proposed, not scheduled)

Ideas recorded 2026-12-24. Nothing here is designed or approved; each item needs its own design first.

Background: a `G…` address is an Ed25519 public key, so a large enough quantum computer could work out its private key. None exists yet. Protocol 30, live on Testnet and mainnet, lets Soroban contracts verify ML-DSA signatures ([CAP-0087](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md)). Stellar plans quantum-safe signers for ordinary accounts in 2027 ([Quantum Preparedness Plan](https://stellar.org/blog/foundation-news/introducing-the-quantum-preparedness-plan)).

Suggested order:

1. **Store Seal (main feature).** The merchant holds an ML-DSA key that SoroCart never sees. A Soroban contract records the store ID, handle, payout address and public key, and accepts only changes signed by that key. Checkout blocks payment when the address differs from the record. Payout changes wait (for example 24 hours) and can be cancelled. *Problem:* the payout address is known only from SoroCart's own records, so nobody outside can check that the merchant approved it. Held payments must use the same check, because their contract pays the same address. Extends the store registry planned in [soroban-logic.md](soroban-logic.md). The contract holds no money. Version 1 is Testnet only, with a public proof page and without prices, because product edits go live immediately.
2. **Signed receipts and statements.** SoroCart signs paid orders, refunds and commission statements with ML-DSA, and a public page verifies them. *Problem:* exports cannot be proven genuine or unedited.
3. **Merchant vault.** A contract holds earnings and needs an offline ML-DSA key for withdrawals. Shoppers keep paying the current address; only funds moved into the vault are protected. *Problem:* one stolen or broken wallet key can empty a merchant's earnings. Separate from [held payments](held-payments.md), which protect an order until delivery, not the earnings afterwards.
4. **Private delivery details.** Encrypt name, phone and address with ML-KEM so only the store owner can read them. *Problem:* they are readable in the database, so a leak exposes shoppers. Affects search, support and lost-key recovery.

Developer tools (standalone open-source packages, usable by any Stellar developer):

- **Signature debugger and test vectors (build first, before Store Seal).** A command-line tool and web page that takes an ML-DSA public key, message, signature and context string and says why they do not verify, plus known good and bad signatures and helpers for contract tests. *Problem:* projects sign different data with different settings, and a mismatch only shows as an on-chain failure that is hard to debug ([js-stellar-sdk issue 1959](https://github.com/stellar/js-stellar-sdk/issues/1959)). Needs no SoroCart changes. It never asks for a private key and runs only on the developer's machine or in their browser.
- **Store Seal verifier (after Store Seal).** A small package that takes a store and payment address and answers "sealed", "mismatch" or "not sealed". *Problem:* wallets and other apps cannot tell whether an address belongs to a merchant. It lets them check without trusting SoroCart's website.
- **Not planned:** a general ML-DSA signing SDK (requested for Stellar's official SDK in the issue above) or a quantum readiness scanner (at least one project already describes one).

Account protections that do not need post-quantum keys, to do first:

- **Payout change approval.** Ask for a fresh confirmation before the payout address changes: a wallet signature, or a recent sign-in for owners with a managed wallet. Store Seal would later cover sealed stores.
- **Wallet key rotation.** Follow an account's current signers at sign-in, and let owners replace a linked wallet. Do this before Stellar's signer migration.

To settle first:

- **Lost keys:** a backup key or a slow recovery process, decided before Store Seal or the vault is built.
- **Compromised site:** an attacker who controls the web code could hide the seal check. Paying through a contract that looks up the address could follow later.
- **Runtime:** the Docker images use Node 22, whose built-in crypto lacks ML-DSA. Use a recent Node 24 or a vetted library.
- **Audit:** contracts need a security audit before mainnet.
- **Crypto library:** `@noble/post-quantum`, which Stellar's docs recommend, says it has not been independently audited. State this in anything published.
- **Wording:** do not claim "quantum-proof"; Stellar transactions still use Ed25519.

### Phase 20: Merchant Developer Platform (proposed, not scheduled)

Ideas recorded 2026-12-24. Each needs its own design first, and a check for existing alternatives before any package is started.

Platform, in suggested order:

1. **Signed webhooks.** Send order paid, refunded and fulfilled events, signed with ML-DSA so receivers verify them with a public key and hold no shared secret. *Problem:* outside systems cannot react to orders. Shares signing work with the Phase 19 receipts.
2. **Merchant API and TypeScript SDK.** Limited-access keys for products, orders and stock. *Problem:* the current API relies on browser sign-in, so merchants cannot connect inventory or accounting software. Adds access keys to manage and support.
3. **Storefront API.** Published catalog, cart, discounts, checkout, payment status and shopper sign-in for a developer's own website or app, with one small open-source example store. *Problem:* the merchant API manages a store but cannot power a custom storefront. Start with catalog reading only, then add checkout.
4. **Create stores from code.** Create and publish stores through the merchant API. *Problem:* agencies and tools cannot set up stores automatically. Build only if developers ask for it.

To settle for the Storefront API:

- **Access from other sites:** writes are accepted only from SoroCart's own origin and sign-in uses its cookies (`src/lib/auth/session.ts`), so outside sites need limited tokens.
- **Shopper accounts:** every order needs one, so support sign-in on outside sites or add guest checkout.
- **Payment address:** an outside site can show a false one. Store Seal and its verifier (Phase 19) let a supporting wallet warn the shopper.
- **Limits:** plan limits and abuse protection must cover API use.

Tools that do not need the merchant API:

- **Stellar payment and refund checker (build first).** One package. The payment check takes an order's amount, asset, memo and address and says whether a transaction paid it, and if not, why. The refund check confirms a refund matches the original payment. *Problem:* fake USDC issuers, wrong memos, underpayments and payments counted twice are easy to miss, and a transaction hash alone does not prove a correct refund. Starts from `src/lib/stellar/payment.ts`, `verifyTransaction.ts` and `refundEvidence.ts`.
- **Pay button.** A small script that adds a product and a link to SoroCart's checkout to any website. *Problem:* sellers with an existing site do not want to rebuild it.
- **Local payment simulator.** Fake paid, underpaid, wrong-memo and duplicate payments for local testing. *Problem:* testing payment edge cases against Testnet is slow and unreliable. Can supply test cases for the payment checker.
- **Wallet sign-in kit.** One-time challenges tied to a site, browser and purpose. *Problem:* home-made wallet logins can allow replayed or misused signatures. Starts from `src/lib/auth/walletChallenge.ts`, after wallet key rotation (Phase 19).

Tools to build after the merchant API:

- **Command-line tool.** Export, import and compare store layouts, themes and products. *Problem:* stores cannot be versioned, copied or moved between test and live.
- **AI assistant connector (MCP server).** Lets AI tools read orders and update products, with strict permissions. *Problem:* merchants cannot use AI assistants to manage a store.

Developer usage page and documentation, each released with the feature it describes:

- **Developer usage page (with webhooks and the API).** API calls, errors and webhook deliveries, with a resend button. *Problem:* developers cannot debug an integration they cannot see.
- **Integration quickstart (with the payment checker).** Take a Testnet payment and verify it. *Problem:* new developers need one working result quickly.
- **API reference (with the merchant API).** Generated from an OpenAPI file. *Problem:* handwritten references drift away from the code.
- **Example projects (with each feature).** Custom storefront (the Storefront API example above), webhook receiver and accounting sync. *Problem:* developers learn faster from working code.
- **Security guide (with Store Seal).** Verifying signatures, what Store Seal covers and what is not protected. *Problem:* developers could misuse the signing tools or overstate the protection.

### Phase 21: Merchant Analytics and Help (proposed, not scheduled)

Ideas recorded 2026-12-24. Each needs its own design first. Start with the sales dashboard and CSV export, which use existing order data and need no visitor tracking.

1. **Sales dashboard.** Revenue, paid orders, average order, top products, refunds and discount results. *Problem:* merchants see a list of orders, but not how the business is doing.
2. **CSV export.** Orders, refunds and fees for a chosen period. *Problem:* the account export covers everything at once, which does not suit monthly bookkeeping.
3. **Payment health.** Unpaid orders, wrong memos, duplicate payments and time to confirm. *Problem:* payment problems only surface when a shopper complains.
4. **Checkout funnel.** Store views, carts, orders and payments. *Problem:* merchants cannot see where shoppers give up. Needs new event counting.

- **Merchant help pages (any time).** Wallet setup, payouts, refunds and lost access. *Problem:* merchants are likely to be new to Stellar.

Rules for all analytics:

- **Assets:** keep XLM and USDC totals separate. A combined figure can only be approximate, using the Reflector prices already shown to shoppers.
- **Held payments:** count them as revenue only once the store is paid.
- **Privacy:** count daily totals per store, with no advertising cookies or shopper profiles, and update the privacy page before counting starts.
