# Git Branching & Feature Strategy: SoroCart

This is the short file every agent reads. Full phase scope, decisions and notes are in [roadmap.md](roadmap.md); open only the phase you are working on. Finished plans and specs are in `docs/superpowers/archive/`.

## Branching Model

**Testing Requirement**

Every feature branch must include automated tests before merging. Add unit/integration tests for new components or APIs, and ensure the test suite passes on CI. Include both passing and failing test examples in the documentation (see [testing examples](testing/examples.md)). Every feature branch that changes what a user sees adds or updates a browser test (`tests/e2e/`), and the UI check (`npm run test:ui`, enforced by the pre-commit hook) passes before each commit. Screenshots are never committed. Details: [testing.md](testing.md).

SoroCart follows a **Feature-Branch Workflow** based on GitFlow principles but optimized for rapid PWA development.

### 1. Core Branches
- `main`: Production-ready code. Only updated via merged Pull Requests from `develop`.
- `develop`: Integration branch for features. This is the source for the Testnet environment.

### 2. Supporting Branches
- `feature/\{feature-name\}`: Created from `develop`. Used for implementing new functionality.
- `fix/\{bug-name\}`: Created from `develop` (or `main` for hotfixes) to resolve issues.
- `contract/\{contract-name\}`: Dedicated branches for Soroban Rust contract development, testing, and deployment.

## Roadmap status

"Merged" means merged into `develop` (checked against `origin/develop` on 2026-12-16), not released to `main`. Pending verification is listed where the roadmap records it.

Finish partly built features first, then the remaining billing and account work. Hold subdomain and custom-domain work until a production domain is available. [Delivery order](roadmap.md#current-delivery-order)

| Phase | Status | Open items |
| --- | --- | --- |
| 1 Infrastructure & Foundation | Merged: `docker-scaffold`, `pwa-shell`, `stellar-auth` | — |
| 2 Store Builder | Merged: `dnd-canvas`, `layout-persistence` | `feature/theme-engine` has 5 commits not in `develop`; status not recorded |
| 3 Blockchain Commerce (Soroban) | Not started | Escrow and loyalty contracts; reconcile with Phase 8 first |
| 4 Networking & Routing | On hold | Resume with the subdomain step of Phase 15 when a production domain is available |
| 5 Optimization & PWA | Merged: `collapsible-sidebar`, `pwa-offline-storefront` (PR #83; production HTTPS install and offline shell checked 2026-12-09) | `mobile-ux-polish` status not recorded |
| 6 Public Storefront & Shopping MVP | Merged: public storefront, publish/preview | **Deployment blocker** below |
| 7 Catalog Depth | Not started | Variants, variant picker, reviews, bulk editing |
| 8 Transactions | Merged: shopper sign-in, cart/checkout, owner orders, Stellar payment (QR and Freighter), checkout map, My orders, discount codes | Later payment methods unscheduled; Phase 3 reconciliation |
| 9 AI-Assisted Tools (optional) | Not started | Needs an LLM provider and cost decision |
| 10 Store Customization | Merged | — |
| 11 UI Framework, Layout Controls, Templates | Merged: `shadcn-ui`, `layout-controls`, `default-template` | — |
| 12 Browser UI Testing | Done | — |
| 13 Marketplace Components | Mostly merged: the shared footer came with `storefront-completion` (PR #88) | `product-merchandising` merged, QA pending; `products-page` status not recorded; `promo-cards` proposal |
| 14 Richer UI, Templates, Store Identity | Mostly merged: Image/Hero starter picker; store identity, Hero slides and catalog controls (PR #88); picture uploads to Cloudflare R2 (PR #95) | Uploads not yet tested against the real R2 service; `rich-ui-polish` proposal. The older uncommitted `portable-media-library` work is replaced by PR #95 |
| 15 Store Handles, Short Links, Subdomains | Release A merged (PR #89): handles, redirects, `/s/{handle}`, several stores per owner | Release B (handle required) after deploy. Subdomains and custom domains are **on hold** until a production domain is available |
| 16 Order Issues and Appeals | `order-issues`, `issue-refund-record` merged (PR #65; Testnet acceptance passed 2026-12-03) | `issue-notifications` later |
| 17 Platform Admin and Merchant Billing | Merged: admin dashboard, billing modes, subscriptions, invoices, commission ledger and statements | Remaining tenant billing and account management work: [roadmap](roadmap.md#phase-17-platform-admin-and-merchant-billing-priority-in-progress) |
| Owner accounts (before project 2) | Merged (PR #92): owner sign-in with Google, an emailed code or a wallet; one wallet per account, needed to publish; platform admins sign in by emailed code. Not released | Release steps: [deployment.md](deployment.md#owner-accounts-rollout) |
| Account plans (project 2) | Merged: Free, Standard and Premium per account, limits, Testnet USDC payment, admin suspension (PR #93); data download and account deletion (PR #94); uploads counted towards plan storage (PR #95). Not released | Release steps: [deployment.md](deployment.md#account-plans-rollout) |
| 18 Stellar Checkout Release Readiness | High-priority proposal | Public source release, repository basics (contributing, security), reproducible setup, end-to-end Testnet checkout demo, payment provider evaluation, KYC via Gaian |
| 19 Post-Quantum Security | Proposal, not scheduled | Signature debugger and test vectors, Store Seal and its verifier, signed receipts, merchant vault, private delivery details; payout change approval and wallet key rotation first: [roadmap](roadmap.md#phase-19-post-quantum-security-proposed-not-scheduled) |
| 20 Merchant Developer Platform | Proposal, not scheduled | Signed webhooks, merchant API and SDK, Storefront API, creating stores from code; payment and refund checker, pay button, payment simulator, wallet sign-in kit, command-line tool, AI connector, developer usage page and docs: [roadmap](roadmap.md#phase-20-merchant-developer-platform-proposed-not-scheduled) |
| 21 Merchant Analytics and Help | Proposal, not scheduled | Sales dashboard, CSV export, payment health, checkout funnel, merchant help pages: [roadmap](roadmap.md#phase-21-merchant-analytics-and-help-proposed-not-scheduled) |

**Deployment blocker (Phase 6):** do not publicly deploy or encourage sharing `/store/{publicKey}` links (they now redirect to `/s/{handle}`) until every `/api/store/*` write requires proof of wallet ownership. `feature/wallet-ownership` implements this (see below), but the blocker stays until its verification and review are complete. Testnet/internal use is unaffected. Full text: [roadmap.md](roadmap.md#phase-6-public-storefront--shopping-mvp).

## Merge Criteria
Every feature branch must meet the following before merging into `develop`:
1. **Linting:** Pass TypeScript and ESLint checks.
2. **Testnet Verification:** For blockchain features, a successful transaction on Stellar Testnet.
3. **Docker Validation:** Ensure the feature doesn't break the Docker Compose flow.
4. **Peer Review:** Approved Pull Request with documented changes.

## Wallet ownership follow-up (verification pending)

`feature/wallet-ownership` implements the Phase 6 ownership follow-up with database-backed wallet proof and sessions, private drafts/preview/counts, and owner-scoped writes. See [implementation plan](superpowers/plans/2026-11-15-wallet-ownership.md) and [authentication behavior and rollout](wallet-authentication.md). Architecture and implementation were approved in conversation. The original public-deployment blocker remains until required browser/build evidence and review are complete; this note does not mark it resolved or authorize deployment.
