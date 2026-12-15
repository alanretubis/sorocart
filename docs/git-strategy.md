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

"Merged" means merged into `develop` (checked against `origin/develop` on 2026-12-02), not released to `main`. Pending verification is listed where the roadmap records it.

| Phase | Status | Open items |
| --- | --- | --- |
| 1 Infrastructure & Foundation | Merged: `docker-scaffold`, `pwa-shell`, `stellar-auth` | — |
| 2 Store Builder | Merged: `dnd-canvas`, `layout-persistence` | `feature/theme-engine` has 5 commits not in `develop`; status not recorded |
| 3 Blockchain Commerce (Soroban) | Not started | Escrow and loyalty contracts; reconcile with Phase 8 first |
| 4 Networking & Routing | Not started | Now ordered after the store handle (Phase 15) |
| 5 Optimization & PWA | Merged: `collapsible-sidebar` | `offline-cache`, `mobile-ux-polish` status not recorded |
| 6 Public Storefront & Shopping MVP | Merged: public storefront, publish/preview | **Deployment blocker** below |
| 7 Catalog Depth | Not started | Variants, variant picker, reviews, bulk editing |
| 8 Transactions | Merged: shopper sign-in, cart/checkout, owner orders, Stellar payment (QR and Freighter), checkout map, My orders, discount codes | Later payment methods unscheduled; Phase 3 reconciliation |
| 9 AI-Assisted Tools (optional) | Not started | Needs an LLM provider and cost decision |
| 10 Store Customization | Merged | — |
| 11 UI Framework, Layout Controls, Templates | Merged: `shadcn-ui`, `layout-controls`, `default-template` | — |
| 12 Browser UI Testing | Done | — |
| 13 Marketplace Components | Mostly merged | `product-merchandising` merged, QA pending; `products-page` status not recorded; `promo-cards`, `footer` proposals |
| 14 Richer UI, Templates, Store Identity | Partly built | Image/Hero picker merged, QA pending; `rich-ui-polish`, `store-identity`, other media pickers are proposals |
| 15 Store Handles, Short Links, Subdomains | `feature/multi-store-handles` (Release A): handles, redirects, `/s/{handle}`, several stores per owner; not yet merged | Release B (handle required) after deploy; then subdomains → custom domains; store limits and subscriptions are project 2 |
| 16 Order Issues and Appeals | `order-issues`, `issue-refund-record` merged (PR #65; Testnet acceptance passed 2026-12-03) | `issue-notifications` later |
| 17 Platform Admin and Merchant Billing | Priority proposal | Platform admin dashboard, optional merchant subscriptions, commission billing mode |
| Owner accounts (before project 2) | `feature/owner-accounts`: owner sign-in with Google, an emailed code or a wallet; one wallet per account, needed to publish; platform admins sign in by emailed code. Merges to `develop` by pull request; not released or deployed | Release steps: [deployment.md](deployment.md#owner-accounts-rollout). Subscriptions (project 2) wait for it |
| Account plans (project 2) | `feature/required-subscriptions`: Free, Standard and Premium per account, limits, Testnet USDC payment, admin suspension. Merges to `develop` by pull request; not released | File uploads with storage limits (R2), data export, account deletion |
| 18 Stellar Checkout Release Readiness | High-priority proposal | Public source release, reproducible setup, end-to-end Testnet checkout demo, payment provider evaluation, KYC via Gaian |

**Deployment blocker (Phase 6):** do not publicly deploy or encourage sharing `/store/{publicKey}` links (they now redirect to `/s/{handle}`) until every `/api/store/*` write requires proof of wallet ownership. `feature/wallet-ownership` implements this (see below), but the blocker stays until its verification and review are complete. Testnet/internal use is unaffected. Full text: [roadmap.md](roadmap.md#phase-6-public-storefront--shopping-mvp).

## Merge Criteria
Every feature branch must meet the following before merging into `develop`:
1. **Linting:** Pass TypeScript and ESLint checks.
2. **Testnet Verification:** For blockchain features, a successful transaction on Stellar Testnet.
3. **Docker Validation:** Ensure the feature doesn't break the Docker Compose flow.
4. **Peer Review:** Approved Pull Request with documented changes.

## Wallet ownership follow-up (verification pending)

`feature/wallet-ownership` implements the Phase 6 ownership follow-up with database-backed wallet proof and sessions, private drafts/preview/counts, and owner-scoped writes. See [implementation plan](superpowers/plans/2026-11-15-wallet-ownership.md) and [authentication behavior and rollout](wallet-authentication.md). Architecture and implementation were approved in conversation. The original public-deployment blocker remains until required browser/build evidence and review are complete; this note does not mark it resolved or authorize deployment.
