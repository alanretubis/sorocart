# Next steps: ownership integration and product merchandising

Status: implementation plan, 2026-11-16. This request authorizes planning only. No merge, database change, build, deployment or feature implementation is performed by this plan.

## Basis and dependencies

Follow [AGENTS.md](../../../AGENTS.md), the [roadmap](../../git-strategy.md), [testing guidance](../../testing.md) and [agent workflow](../../agent-workflow.md). This plan supersedes the execution order in [the November 15 overview](../archive/plans/2026-11-15-next-implementation.md); retain that file as historical context. The detailed [merchandising proposal](2026-11-15-product-merchandising.md) remains the feature specification, subject to the decisions below.

Recorded ownership delivery: PR [#41](https://github.com/alanretubis/sorocart/pull/41), branch `feature/wallet-ownership`, reviewed head `a799f141ee4df3d9d73c98156717f9fe3b273860`, original base `bf381919004824524d5656b16d22ff8680a43047`. Independent Sentinel cycle 2 passed at that head; the full commit hook recorded TypeScript, 1,217 unit tests and 404 browser passes, with 36 skips. These are historical results for that revision, not checks executed by this planning task. Recheck PR state, head and CI before integration.

The parent checkout contains unrelated workflow edits and existing untracked plans. Preserve them. Start implementation from accepted `develop` in an Orca worktree, without copying parent changes. Confirm rich-UI integration status before editing the shared ProductCard; reconcile existing effects rather than scheduling overlapping writers.

## 1. Integrate wallet ownership

- [ ] Read PR #41's current head, base, checks, review and merge requirements. If the head changes, obtain independent QA for the revised commit. Assess changed base/dependencies/environment for additional verification.
- [ ] Resolve the roadmap's lint merge requirement explicitly: ESLint was unconfigured and has no passing evidence. Configure it in a separately scoped tooling change, or obtain a documented owner exception under repository policy. Do not describe TypeScript as an ESLint pass.
- [ ] After explicit merge authorization and satisfied merge requirements, merge into `develop` using repository policy. Record the resulting integration SHA and verify integration CI. Do not merge into `main` or deploy as part of this step.
- [ ] Update progress documentation with the accepted revision and actual checks. Do not mark a public release complete: runtime rollout remains separate.

Done when: the accepted ownership changes are integrated, required checks/review are resolved, and the integration SHA is recorded.

## 2. Prepare and verify the development/Testnet rollout

Reference the implementation branch's `docs/wallet-authentication.md`, which becomes available on accepted `develop`. Only `sorocart_test` has been authorized for schema synchronization so far.

- [ ] Identify the exact development/Testnet app, database and canonical HTTPS origin with the owner. Record non-secret target identifiers and current schema/application versions; never print credentials.
- [ ] Prepare a concrete rollout runbook before requesting execution approval: backup and restore verification, schema diff, reviewed additive SQL or approved synchronization command, generated-client/image steps, application restart and rollback actions. There is no checked-in Prisma migration history in the reviewed parent checkout; do not introduce an assumed `migrate deploy` path or run `migrate dev` on a shared target.
- [ ] Inspect Compose startup behavior before starting/recreating the app: existing scripts can synchronize schema automatically. Include that effect and any image build in the approval scope. Do not use volume deletion, resets, or data-loss acceptance flags.
- [ ] Obtain explicit target-specific database/build/deployment authorization. Apply only the reviewed `WalletChallenge` and `WalletSession` additions, verify indexes and existing store/product row preservation, generate the matching client and start the matching app revision in the reviewed order.
- [ ] Configure the exact canonical `NEXTAUTH_URL` and Testnet network setting through the approved environment process. Verify HTTPS Secure/host-only cookies without recording values. Loopback HTTP is local development only.
- [ ] Use two disposable test merchants for sign-in, reload/session restoration, draft save, preview, publish, product writes, logout and expiry/reverification. Confirm an anonymous shopper can read the published storefront, owner B cannot mutate A, and a remembered address grants no private access. Obtain permission for target smoke-test writes and scoped fixture cleanup; preserve real merchant data.
- [ ] Confirm protected route aliases cannot serve cached private data after logout/offline. Keep public assets available. Record that automatic App Router service-worker registration is absent; explicit test registration does not prove automatic runtime registration. Root start-url caching remains a documented baseline limitation.
- [ ] On failure, stop rollout and follow the reviewed rollback. Prefer reverting application code while leaving compatible additive tables in place; do not drop tables or restore over user data without separate authorization. Check old-app compatibility before choosing rollback, and restrict access if rollback reintroduces unprotected writes.

Done when: the identified development/Testnet target passes the smoke checks with recorded revision/configuration and recoverable data. This is not production/Mainnet approval or an external security audit.

## 3. Implement the first merchandising slice

Branch: `feature/product-merchandising`, created from the accepted, pinned `develop` containing ownership enforcement. This fits Phase 13. Runtime rollout in step 2 is required before releasing the feature on that target; isolated implementation can proceed once the branch dependency is accepted.

Use the existing detailed proposal with these planning defaults. Implementation approval should accept or revise them before coding:

| Area | Proposed behavior |
| --- | --- |
| Product fields | Nullable category, featured default false, nullable compare-at amount; additive schema |
| Category | Trim; blank becomes null; maximum 80 characters; case-insensitive matching; deterministic display label |
| Pricing | Compare-at finite, positive and greater than the effective selling price; explicit null clears it; omitted PATCH fields preserve values |
| Deal display | Text `Sale` badge and accessible Was/Now amounts in the same asset; no percentage calculation |
| Grid collections | All, featured or one category; existing name search; default/price/name/newest sort; optional integer limit 1–48 |
| Compatibility | No settings means existing order and no new cap; products stay live while grid settings follow draft/publish boundaries |
| Other surfaces | Product Row picked order and generated results URL/search contract remain unchanged; all shared cards show valid sale pricing |

### A. Product data and protected API

- [ ] Extend `prisma/schema.prisma` and `src/types/product.ts`; expose read-only ISO `createdAt` for newest sorting. Keep new creation fields optional for samples and existing callers.
- [ ] Share normalization/validation between collection POST and item PATCH handlers. Validate a PATCH's resulting price pair, including price-only edits above a stored compare-at amount. Preserve current ownership predicates and uniform foreign/missing 404s; prevent a read-before-write validation race from accepting an invalid pair under concurrent edits.
- [ ] Cover defaults, null clearing, invalid types/non-finite amounts, category boundaries, omitted fields, foreign ids, concurrent updates and unchanged data after rejected writes. Do not convert the existing Float price model into a payment/accounting contract.
- [ ] Prepare the additive schema diff and rollout notes. Schema application, including isolated test synchronization, needs authorization for this new feature; the ownership task's approval does not extend automatically.

### B. Merchant editing

- [ ] Add a typed `updateProduct` operation to `src/hooks/useProducts.ts` and reuse the Product Manager form to edit existing items.
- [ ] Add labeled Shadcn category, featured and compare-at controls with inline validation. Keep input on failure, prevent duplicate submissions, and ignore stale responses after wallet changes. Follow the integrated ownership session behavior.
- [ ] Preserve stock/asset fields and sample creation/removal. Explain that product edits affect the live catalog immediately; Publish gates layout/collection settings.
- [ ] Cover successful edits, server errors, expired sessions, wallet switching and keyboard/mobile operation.

### C. Collections and shared cards

- [ ] Add optional grid settings to `src/types/store.ts` and normalize them in `src/lib/storeContent.ts` with safe legacy fallbacks.
- [ ] Implement a pure selection helper in `src/lib/productCollections.ts`: source, existing name search, sort, limit. Do not mutate source arrays. Use a stable id tie-breaker for equal explicit sort keys; keep legacy default order. Invalid legacy dates must not crash rendering.
- [ ] Wire `ProductGridSettings.tsx`, `ComponentRenderer.tsx` and `ProductGridBlock.tsx`. Preserve a saved missing category and show an empty collection rather than silently showing all products. Choose the category display label deterministically, independent of fetch order.
- [ ] Update `ProductCard.tsx` once for grid, row and results. Guard invalid legacy compare-at values; preserve precision, stock, images, focus and accepted motion/reduced-motion behavior. Numeric price sorting across assets remains nominal, without currency conversion claims.

### D. Verification and documentation

- [ ] Add focused API/unit/component coverage and `tests/e2e/merchandising.spec.ts`. Include legacy templates, edit/reload, rejected compare-at pairs, featured/category filters, sorting/ties/limits, missing categories, public live product edits and unpublished versus published collection settings.
- [ ] Verify grid/row/results pricing, picked ordering, sample cleanup, owner isolation, expired-session recovery, light/dark accessibility and desktop/mobile geometry. Add no accessibility exceptions to conceal new defects.
- [ ] After scoped build and `sorocart_test` authorization, run the full `npm run test:ui` before every commit through intact hooks. Read scripts first. Do not commit screenshots, logs, keys or environment files. Report lint status accurately.
- [ ] Update the Phase 13 roadmap and testing documentation, with a passing example and an asserted rejected example. Add a link to this plan and the detailed proposal in the eventual PR.

Done when: fields round-trip, existing products can be edited, old snapshots remain compatible, draft/public collection boundaries hold, all shared-card surfaces agree and ownership tests remain green.

## 4. Independent acceptance and delivery

Use the existing Conductor/Forge/Sentinel workflow. Conductor prepares the immutable original criteria and checkpoint; Claude Forge is preferred for implementation, Codex Sentinel for independent QA in a separate Orca worktree. Retain configured models, bounded fallback and at most three revision cycles. No worker needs to be launched for this planning request.

Record original base, exact implementation head, scoped approvals, check commands/environment/results and durable ignored evidence. Sentinel reviews the complete base-to-head change and independently tests security, data compatibility, publication semantics and UI behavior. A revised commit requires fresh QA; prior hook logs supplement independent checks.

After PASS, obtain applicable commit/publication authorization, retain hooks, publish the scoped PR and verify CI. Merge, target schema rollout and deployment remain separately authorized actions. Reuse step 2's target-specific rollout process for the merchandising columns, including backup and compatibility checks.

## Deferred work

Store identity, department/category navigation, promo cards, shared store footer, additional media pickers/uploads, automatic SW registration/root-cache redesign and operational auth abuse controls remain separate increments. Checkout requires an explicit decision on escrow versus direct payment, asset identity, precise amounts, order lifecycle and inventory reservation before implementation; current display-price Floats are insufficient for that design.

## Decisions required before execution

No answer is needed to finish this document. Before execution, confirm the first packet to authorize: ownership merge/target rollout, merchandising implementation, or both in sequence. Resolve the lint merge requirement and name the rollout target before requesting those concrete actions. Feature approval should include the proposed defaults above plus its own build/test-database scope; do not infer merge, production or Mainnet permission from planning approval.
