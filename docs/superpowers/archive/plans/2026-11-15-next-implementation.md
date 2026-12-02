# Next implementation work

Status: Planning only. These files propose work; they do not authorize application implementation, builds, database changes or publication.

## Review basis

Reviewed the root guidance, README, roadmap, concept, stack, infrastructure, deployment, testing and agent-workflow docs, plus the goals, constraints and task structure of the historical plans/specs. Checked the current schema, wallet hook, store routes, product rendering, test fixtures and build scripts against those documents. Baseline: local HEAD `bf38191` on 2026-11-15; this is a source review, not a fresh application QA run.

Several older plans describe the state before their implementation. Their unchecked boxes and statements such as “no test framework” are historical, not a current backlog. Jest, Playwright and the shared Shadcn components now exist. Follow [AGENTS.md](../../../../AGENTS.md) and [current testing guidance](../../../testing.md) when an older plan conflicts with them.

Existing parent edits to the agent workflow and the untracked rich-UI plan were present before this review. Preserve them; do not bundle them into a later feature by accident.

## Current position

| Area | Evidence in this checkout | Remaining work |
| --- | --- | --- |
| Builder and publishing | Canvas, page/navigation editors, draft saves, preview and published snapshots exist | Regression protection as features grow |
| Templates and starter media | Collection, generated SVG artwork, samples and Image/Hero picker exist | Product/gallery/promo pickers and uploads are separate follow-ups |
| Landing and wallet controls | Landing page, shared header and Freighter address connection exist | Address connection does not authenticate server requests |
| Ownership | Layout POST, publish POST and product writes accept an address or record id without a session | Highest priority before public release |
| Merchandising | Products have prices, stock and a low-stock threshold; rows support picked ids | Category, featured flag, compare-at price and collection controls are absent |
| Visual polish | Existing cards and controls have basic styles; no Effects field exists | Existing rich-UI plan is ready for a product-default decision |
| Identity | `Store.name` already exists as an optional field | Logo, tagline, favicon, share metadata and publish semantics need a design |
| Transactions | No Order/OrderItem models or contract directory in the reviewed checkout | Reconcile Phase 3 escrow with Phase 8 cart/pay before implementation |

The latest history includes the Image/Hero picker merge (`e1e197c`, PR #39). Its plan still says independent QA is pending. Reconcile that status with the actual review evidence before changing it to QA PASS; a merge alone is not test evidence. README/stack descriptions of Albedo, NextAuth, uploads and checkout describe intended capabilities: the reviewed wallet hook is Freighter-only and NextAuth is absent from `package.json`.

## Recommended order

1. **Wallet ownership and draft privacy.** Close the explicit [Phase 6 deployment blocker](../../../git-strategy.md). Use the [ownership implementation proposal](../../plans/2026-11-15-wallet-ownership.md). This takes priority for release readiness even though it is not a numbered new phase.
2. **Choose the next product increment.** For visual finish, use the existing [rich-UI polish plan](../../plans/2026-11-13-rich-ui-polish.md). For catalog usefulness, use the new [merchandising plan](../../plans/2026-11-15-product-merchandising.md). Keep them separate branches; both touch product cards and should integrate sequentially.
3. **Store identity.** Refine the [Phase 14 proposal](../../plans/2026-11-11-richer-ui-templates-and-identity-proposal.md) into a plan that distinguishes existing `Store.name` from new fields. Define draft and published identity separately so an unsaved or unpublished logo/name cannot leak into live metadata. Decide install scope and manifest behavior before coding.
4. **Further media pickers.** Reuse the existing starter picker for Product Manager, gallery and promo settings one surface at a time. Preserve authored alt text and pending selection semantics. Keep uploads separate until storage/provider scope is chosen.
5. **Catalog depth and transactions.** Variants precede variant selection. Reconcile the escrow and direct-pay roadmap branches, asset identity, amount representation, inventory reservation and order lifecycle before planning checkout. Do not build payments on the current display-price Float alone.

For an internal Testnet demo, UI polish can precede ownership work. For a public release, ownership work is the first dependency. Neither path authorizes deployment.

## First execution packet

- Start from the accepted, pinned `develop` commit on `feature/wallet-ownership`; do not copy uncommitted parent changes.
- Resolve the architecture choices in the ownership proposal before coding. Its schema/session recommendations are proposals, not approved changes.
- Deliver server ownership enforcement, private drafts/counts, working wallet verification/logout and authenticated test fixtures together. Do not release a partially protected route set.
- Require owner A/owner B/anonymous denial tests, unchanged data after rejected writes and ordinary shopper access to published stores.
- Report actual checks and outstanding evidence. Run full `npm run test:ui` before a UI commit only after the scoped build and isolated test-database setup are authorized.

## Validation and authorization

Documentation preparation requires no application build or database operation. Future implementation must inspect current scripts first: `test:ui` runs TypeScript, Jest, test-database schema synchronization and Playwright; Playwright starts with `next build` into `.next-e2e`. The default browser projects use 1280 px desktop and 375 px mobile, with reduced motion enabled.

Use focused unit/type checks during development; add browser coverage for every visible change. Obtain task-specific authorization for builds and database changes, and retain hooks. Prior feature approvals written in historical plans do not authorize these new features. Commit, push, PR publication, merge and deployment require their applicable authorization. This review creates no workers and makes no release-readiness claim.
