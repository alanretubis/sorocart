# Verified refund records — implementation plan

Status: **Implementation approved by the owner on 2026-11-23; Testnet acceptance passed on 2026-12-03**  
Date: 2026-11-23  
Roadmap: [Phase 16: Order Issues and Appeals](../../git-strategy.md#phase-16-order-issues-and-appeals-partly-built)  
Proposed branch: `feature/issue-refund-record`, from current `develop`

## 1. Outcome

An owner refunds a payment in their own wallet, then records its transaction hash in SoroCart. The server checks Stellar Testnet before displaying a verified refund to the owner and shopper. Partial refunds accumulate against the specific payment being returned. A resolution message alone never establishes that funds moved.

Example: a shopper paid 20 XLM. The owner sends 5 XLM back with the order memo and submits that transaction hash. Both sides see **Partially refunded: 5 of 20 XLM**, with a transaction link. A subsequent verified 15 XLM transfer changes that payment to **Refunded: 20 XLM**. Retrying either submission does not increase the total.

This increment records transfers. It does not sign transactions, send funds, hold funds, introduce escrow, change fulfilment status, return inventory, restore discount uses, or decide who wins an issue.

## 2. Current implementation and dependency checks

- Order issues are merged into `develop` at `e5929cf`. Owners propose outcomes and shoppers confirm or reopen them.
- `IssueOutcome.REFUNDED` currently means a store-selected label, without verified payment evidence.
- `Order` stores the primary `paidTxHash` and `paidAmount`, plus reported duplicate payment hashes in `extraTxHashes`.
- The shopper signs in with Google. The order has no trusted shopper wallet address.
- `HorizonPayment` currently omits the sending account and operation ID. Its current transaction-payment fetch also returns at most 200 operations without establishing completeness.
- Issue writes already use an order-row lock. Owner routes use wallet sessions, exact-origin checks and `private, no-store` responses.

Reuse those boundaries. Do not broaden authentication, switch networks, or refactor the payment settlement subsystem as part of this increment.

Relevant source areas:

- `prisma/schema.prisma`
- `src/lib/stellar/{payment,horizon,verifyTransaction}.ts`
- `src/lib/issues/{store,rules,parse}.ts`
- `src/lib/ownerOrders.ts` and `src/lib/shopper/{checkout,orderHistory,orderPayment}.ts`
- `src/components/builder/{OrdersPanel,OwnerIssueSection}.tsx`
- `src/components/storefront/{OrderIssuePanel,IssueConversation,OrderHistory,PaymentPanel}.tsx`

## 3. Product decisions proposed for approval

| Decision | Proposed behavior |
| --- | --- |
| Network | Stellar Testnet only, matching current payment support |
| Supported transfers | Plain Stellar `payment` operations in XLM or configured USDC |
| Original payment | A recorded primary or duplicate payment on this order, independently checked on Horizon |
| Return destination | The original payment operation's sending account, derived from the ledger |
| Refund sender | The original payment operation's receiving account, even if the owner later changes store payment settings |
| Asset | Exactly the asset received originally, including the USDC issuer |
| Attribution | Refund transaction carries the order's exact text memo, shown in copyable instructions |
| Amount | Positive decimal, at most seven fractional digits, with no floating-point conversion |
| Partial refunds | Supported, with a cumulative cap per original payment |
| Duplicate payments | Select and refund each recorded incoming payment independently |
| Issue lifecycle | Recording money returned does not propose, close or reopen an issue |
| Historical outcomes | Preserve old messages but label unsupported claims **Store reported a refund — no verified transaction recorded** |

Limit the first slice to classic `G...` accounts. Path payments, muxed accounts, exchange/custodial routing, alternate recipients, non-Stellar/manual payment methods and refunds missing the required memo remain outside automated verification. Explain the limitation before the owner sends anything. A source address identifies an on-chain account; it does not prove that account belongs to the signed-in shopper. Do not tell users to return funds blindly to a pooled exchange account.

Full-refund labels apply to individual incoming payments. Returning a duplicate payment must not label the primary purchase as refunded. An overpayment's cap is its actual received amount, not the discounted order total. Network fees are not part of the refunded amount.

## 4. Owner and shopper experience

### Owner

1. Add a **Refund records** section to a paid order, reachable from its issue conversation when one exists. Allow recording after an issue closes: a real transfer must remain recordable.
2. **Prepare refund details** is an explicit owner action, not a request triggered for every order in the list. Select the primary payment or a recorded duplicate.
3. Show verified original amount, already refunded amount, remaining amount, asset/issuer, return address, sending address, and exact memo. Clearly state **Send the refund in your wallet. SoroCart does not send it.**
4. The owner enters the amount first; it is checked against the remaining balance before the wallet details appear, and the transaction hash is entered after sending (changed with owner approval on 2026-12-03, after the Codex UI/UX review). Do not provide a **Send refund** button or a signing request.
5. On successful verification, append an immutable refund record and update the totals. Announce success accessibly.
6. If Horizon cannot establish the result, say **Refund not verified yet. Check the existing transaction before sending again.** Preserve the input for retry.
7. For unsupported original transfers, show a specific explanation and no verified-refund action. Existing conversation messages still work.

### Shopper

- Show verified refund entries and per-payment totals on the private order detail, including amount, asset, ledger time and Testnet explorer link.
- Keep issue status and refund state separate. Issue confirmation remains the shopper's existing action.
- In My orders, distinguish **Partially refunded**, **Purchase payment refunded**, and **Duplicate payment refunded** where applicable.
- Historical `REFUNDED` messages remain visible as store claims. New or old claims do not display a verified badge without a record.
- Existing “refund due” warnings must reflect the remaining unrefunded balance for the relevant payment. A partial refund leaves a remaining balance; a fully returned duplicate no longer appears wholly outstanding.
- Use existing Shadcn controls and local component state, preserve input during polls and errors, and handle keyboard focus, session expiry, narrow screens and both themes.

No email/push notifications or new background polling service in this slice. Refund details refresh with existing order/issue reads; document that closed issues do not gain a new notification channel.

## 5. Additive data model

Add one `OrderRefund` model and the corresponding `Order.refunds` relation. No new enum values or destructive changes are required.

| Field | Purpose |
| --- | --- |
| `id` | Internal immutable record ID |
| `orderId` | Required order relation, indexed; retain audit records rather than cascade-delete them |
| `originalPaymentTxHash` | Recorded incoming payment being returned |
| `originalPaymentOperationId` | Exact incoming operation, stored as a string |
| `originalAmount` | Verified incoming amount, `Decimal(20,7)` |
| `refundTxHash` | Globally unique refund transaction hash |
| `refundOperationId` | Globally unique verified refund operation ID |
| `amount` | Exact refund amount, `Decimal(20,7)` |
| `assetCode`, `assetIssuer` | Ledger asset identity; issuer is null only for native XLM |
| `fromAddress`, `toAddress` | Verified refund operation sender and recipient |
| `memo` | Verified order text memo |
| `refundedAt` | Ledger timestamp |
| `verifiedAt` | Server verification timestamp |
| `recordedByPublicKey` | Owner who submitted the record |

Add an index on `(orderId, originalPaymentOperationId)`. Refund records have no edit/delete API. Compute totals from immutable records rather than storing a second mutable refund balance. Derive store/shopper access through `Order`.

Existing orders remain unchanged. Historical records without enough ledger evidence stay unverified; do not manufacture snapshots or backfill success.

## 6. Verification rules

Implement refund-specific parsing and matching in `src/lib/refunds/` and a dedicated ledger reader in `src/lib/stellar/`. Share safe fetching helpers where useful, without changing existing settlement acceptance rules.

1. Authenticate and authorize the order before fetching any submitted hash. Normalize a valid 64-character hex hash; reject bad input and oversized bodies first.
2. The selected original hash must equal this order's `paidTxHash` or one of its recorded `extraTxHashes`. Require the order to be marked paid and have its original memo.
3. Fetch the original transaction and complete operation set from the configured Testnet Horizon. Validate success, matching transaction hash and exact order memo. Resolve exactly one eligible plain incoming payment matching the order's asset. For the primary payment, compare with recorded `paidAmount`; for a duplicate, verify at least the order total. Reject ambiguity or incomplete ledger data.
4. Derive the original sender, original recipient, exact amount and issuer from that operation. Reject unsupported accounts, self-payments and unsupported operation types. Never substitute the current store address for a historical address.
5. Fetch and validate the refund transaction. Require a successful transaction with exactly one operation, a plain payment. Its operation sender must be the original recipient; its recipient must be the original sender. Do not confuse the fee-paying transaction source with the payment operation's sender.
6. Require the original asset identity, exact order memo, exact owner-entered amount, positive value, and ledger ordering strictly after the original payment. Compare ledger/operation ordering, not timestamp equality alone.
7. Reject the original hash as its own refund and reject a hash already recorded as another order's incoming payment or duplicate. A new incoming payment settlement must also reject hashes already used as refunds, closing the reverse classification race.
8. Enforce `existing verified refunds + submitted amount <= original received amount`, using exact decimals.
9. Fail closed on unknown hash, wrong network, missing fields, truncation, unsupported account types or upstream failure. No failed verification changes financial records, fulfilment or issue status.

**Ledger-reader behavior:** use a bounded complete-operations reader that follows only rebuilt same-Horizon URLs and rejects responses exceeding its explicit cap instead of accepting a partial result. Verify the Horizon root network passphrase against Testnet; retain existing loopback-only fake-Horizon behavior. Do not follow caller-provided hosts or ledger response links to external origins.

**Idempotency and races:** fetch Horizon outside database locks. Then take the existing order-row lock inside a short transaction, re-check ownership/payment association and all refund totals, and insert once. Serialize hash-role claims across refund creation and primary/extra payment recording using a shared transaction-scoped hash lock, acquired before any order lock. Inspect/refactor only those mutation boundaries to establish one lock order and avoid deadlocks. Keep unique indexes as final guards. An identical retry returns the existing record with `200`; an attempt to reuse the hash for a different order, payment or amount returns `409`. Do not rely on an in-memory check for uniqueness or refund caps.

## 7. API and privacy contract

Proposed endpoints:

| Route | Purpose |
| --- | --- |
| `GET /api/store/orders/{number}/refunds` | Owner-only stored records and totals, no Horizon reads |
| `POST /api/store/orders/{number}/refunds/prepare` | Owner-only, exact-origin ledger verification of selected original payment; returns instructions and eligibility |
| `POST /api/store/orders/{number}/refunds` | Owner-only, exact-origin verification and recording of a sent refund |

Prepare body: `{ originalPaymentTxHash }`. Record body: `{ originalPaymentTxHash, amount, txHash }`, with amount as a decimal string. Derive addresses, issuer, totals, owner and verification state on the server; never trust client-supplied alternatives.

Expose stored refund summaries through existing authorized owner/shopper order views. Do not add anonymous or public refund routes. Normal order/issue GETs must not initiate Horizon verification or send any transfer.

Use existing `requireStoreOwner`, order-number parsing, bounded `readJson` and `apiRoute`. Return `201` for a new record; `200` for an exact retry; `400` for malformed input; `401` for no owner session; `403` for a foreign origin; `404` for missing/foreign orders; `409` for conflicting state or reused evidence; `422` for definitive non-matching/unsupported evidence; `429` for throttled checks; `503` for unavailable or not-yet-verifiable ledger evidence. Do not leak another order through conflict messages.

Use `private, no-store` for success and failure, and network-only service-worker rules for all new routes. Inspect the current normalized route exclusions before adding rules. Reuse the database-backed per-store Horizon claim for prepare/record requests, returning a retry interval; do not add an unrelated cache or general rate-limiter architecture.

## 8. Implementation sequence

Each step is an independently reviewable change, not permission to commit before required gates pass.

1. **Schema and rules:** add `OrderRefund`, decimal/hash parsers, supported-transfer rules, per-payment summary types and pure calculations. Generate the local Prisma client without applying a database schema.
2. **Ledger evidence:** add refund-specific complete transaction/operation lookup, Testnet identity checking, sender/operation normalization and fail-closed matching. Keep the existing payment matcher unchanged except the necessary hash-role protection.
3. **Atomic storage:** add authorized prepare/read/record services; database locks, caps, idempotency and mutual exclusion with incoming-payment registration. Add real-database race coverage.
4. **Routes and views:** implement the routes and owner/shopper view extensions; privacy, origin, input-size and throttle coverage.
5. **Owner UI:** add original-payment selection, copyable instructions, record form, success/error states and per-payment history; connect the issue conversation to the order's refund section.
6. **Shopper UI:** show refund history/totals; distinguish purchase versus duplicate refunds; correct outstanding refund warnings and clarify unverified historical outcome labels on both sides.
7. **Verification and documentation:** browser coverage, real Testnet evidence, required full UI gate, independent review; update `docs/{owner-orders,shopper-cart-and-orders,stellar-payment,git-strategy}.md` with actual status and rollout steps.

Likely additions: `src/lib/refunds/{rules,parse,store}.ts`, `src/lib/stellar/refundEvidence.ts`, owner refund API route directories, `RefundRecords`/`RefundRecordForm` components and `tests/e2e/refund-records.spec.ts`. Confirm exact placement against current module names before coding. No new runtime dependencies are expected.

## 9. Acceptance tests

### Unit and route coverage

- Valid XLM and configured-USDC refunds, including a different issuer being rejected.
- Malformed, negative, zero, exponential, excessive-precision and oversized amounts; invalid hashes and request bodies.
- Wrong sender, recipient, amount, memo, asset, issuer, network, operation type, transaction outcome or ledger ordering.
- Primary and duplicate payments; overpayments; partial followed by remaining refund; changing store receiving address after payment.
- Original operations with different transaction fee payer; ambiguous/multiple operations; truncated operation pages; muxed/path/self-payments refused.
- Unavailable Horizon, unknown transaction, malformed response and retry recovery, without a false “Refunded” display.
- Exact retry after a lost response returns one record. Same hash on another order is rejected without leaking its identity.
- Two distinct refunds racing past the same remaining balance: one succeeds, one fails. Same hash racing across orders: one succeeds. Incoming settlement racing refund registration: only one classification wins. Use actual PostgreSQL transactions to test the locks, not only mocked Prisma calls.
- Foreign owner/shopper, anonymous access, wrong store and foreign origin rejected; no-store headers on failures as well as successes.
- Recording a refund does not alter stock, discounts, payment-paid history, fulfilment status or issue lifecycle.

### Browser coverage

- Owner prepares details and records a refund; shopper sees its verified record and correct Testnet link.
- Partial then full primary refund, duplicate-only refund and several partial duplicate refunds, with accurate remaining warnings.
- Record after an issue closes; refund claims without verified records stay clearly unverified.
- Retried submission and transient Horizon failure preserve input and do not create duplicates or encourage a second transfer.
- Session expiry, wallet change and stale poll responses do not leak or overwrite another owner's refund data.
- Long hashes/addresses at 375 px, keyboard and focus behavior, screen-reader announcements and axe in light/dark.
- New refund routes and their normalized trailing/repeated-slash spellings stay out of service-worker caches.

Extend `tests/e2e/helpers/fakeHorizonServer.mjs` to expose network identity and realistic operation sources, IDs, paging, ledger ordering and failures. Keep fake evidence separate from real Testnet verification.

### Real Testnet acceptance

Use disposable Testnet accounts and non-secret transaction identifiers. Demonstrate a purchase, partial refund and remaining refund through the UI; verify totals against Horizon. Include a configured-USDC case once issuer identity is verified, and a rejected mismatching transfer. Record original/refund transaction hashes, network, amounts and pass/fail in the implementation report. Never record seeds, wallet exports or session cookies. Successful Testnet evidence is a release gate, not something this planning task has already performed.

### Testnet results (2026-12-03): pass

Real Horizon Testnet, disposable accounts, production build of `763d271`, `sorocart_test`, desktop Chromium. The purchase and the refund recording went through the UI. The shopper's wallet extension was stubbed (its signatures were real), shopper sign-in used the fake Google, and the refunds were sent by script as the owner's wallet would.

| Step | XLM | USDC | Result |
| --- | --- | --- | --- |
| Purchase, paid from the order page | 20 XLM [`6ed9a6c3…`](https://stellar.expert/explorer/testnet/tx/6ed9a6c3ed03364fff14d3f04ae3b377289319831dceab77a695f56109d56f74) | 2 USDC [`3852d6f0…`](https://stellar.expert/explorer/testnet/tx/3852d6f059cee8c65a802a771717edf83727303f628696841f033ea138ed92a8) | Paid |
| Partial refund | 5 [`ddc874a5…`](https://stellar.expert/explorer/testnet/tx/ddc874a5a6296f614c4d00ec2bfa519e27e9aa71ff254ea1582c0c69a1439ba2) | 0.5 [`6ba853cb…`](https://stellar.expert/explorer/testnet/tx/6ba853cbed9ddcdc5e5e42a21551a2003341c8c392dd19455c35914f2ff06b2e) | Recorded; 15 XLM / 1.5 USDC remaining |
| Wrong amount | 0.1 [`a0fd0fe6…`](https://stellar.expert/explorer/testnet/tx/a0fd0fe6c0aee71ecbcdb32ccffe37c364c7fb635c0d4a39ffead7acb0e61939) | 0.1 [`42f70497…`](https://stellar.expert/explorer/testnet/tx/42f70497d906875615e1a19c95a915087510e5e599f3136e224b86d9a35aab65) | Refused |
| Wrong recipient | 0.1 [`7861b040…`](https://stellar.expert/explorer/testnet/tx/7861b0405add31d3279fb4f2ddde82930ac4c6d9448687290ad1a1dce6cf29e9) | 0.1 [`ee7c3e00…`](https://stellar.expert/explorer/testnet/tx/ee7c3e00cca119beb520d593251d61b47e5492f86102e837973d897f0aa7811f) | Refused |
| Wrong memo | 0.1 [`0d7d2001…`](https://stellar.expert/explorer/testnet/tx/0d7d2001e6215e674470a90cc0c7fb2dbeb188d64c04f21968ed1c995da541db) | 0.1 [`c20fcb72…`](https://stellar.expert/explorer/testnet/tx/c20fcb72d6079f8d1a624f1bf1648f281c6b877f8170e0f266aa9254b3f133c4) | Refused |
| Remaining refund | 15 [`4bd51a50…`](https://stellar.expert/explorer/testnet/tx/4bd51a50523aa3714dd518a6f53e63b2ce7ef271f27b8ae5de10930589eb18b5) | 1.5 [`b062a0c1…`](https://stellar.expert/explorer/testnet/tx/b062a0c1b28261eb6dc135779bd00d71feb3635345b8cdf7b06ffd23fb012f31) | Recorded; fully refunded |

- For both assets, the recorded refunds read back from Horizon add up exactly to the amount paid, and the shopper's order page links both transactions.
- The USDC issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` was checked against [Circle's documentation](https://developers.circle.com/stablecoins/usdc-contract-addresses). The test USDC was bought on the Testnet exchange.
- A first USDC run stopped before its last refund: the mismatched transfers had left the script's store account with 1.2 of the 1.5 USDC needed. The run above used new accounts with 1 extra USDC and the same checks.
- Not covered on Testnet: duplicate payments and the real Varial extension.

## 10. Checks and approval boundaries

The owner approved the implementation scope on 2026-11-23. Builds, database changes, transfers, commits, merges and deployment retain the separate gates below.

After implementation approval, routine scoped edits, lint, TypeScript and unit checks fall under standing approval. Inspect scripts again before executing them. Current scripts show:

- `npm run test:ui` runs TypeScript, Jest, `scripts/test-db.sh` and Playwright.
- `scripts/test-db.sh` may create `sorocart_test` and runs `prisma db push` against it.
- Playwright runs `next build` into `.next-e2e` before starting its server.
- The pre-commit hook invokes the UI gate. Do not bypass it.

Before the first required UI gate, obtain specific authorization for the `.next-e2e` build and the selected isolated `sorocart_test` database/schema changes, unless that exact scope is already approved in the implementation session. Testnet acceptance also needs authorization to sign/send from the disposable test identities. Target database rollout, commits/PR publication, merges and deployment retain their separate approval requirements.

No production application build is needed for this plan. No checks have been claimed as passed for an unimplemented feature.

## 11. Rollout and rollback

1. Confirm an approved target, backup/restore evidence and the current deployed revision.
2. Review the additive table, indexes and relation SQL before applying it. This repository uses schema synchronization, so do not invent a migration-history workflow.
3. Apply only with target-specific schema authorization, then generate/deploy the matching client and app under their respective approvals. Do not start/restart Compose casually: its startup may synchronize schema.
4. Smoke-test owner isolation, shopper isolation, verification failure/retry, partial/full totals and caching on Testnet before enabling pilot use.
5. Roll back application code if necessary while retaining the additive table and its audit records. Do not drop records or restore over merchant data without separate authorization. Older code will not show refund records, so suspend refund handling during rollback rather than letting old “refund due” labels trigger another transfer.

## 12. Approval requested

Approve or revise the feature scope in sections 1–9, particularly:

1. Partial/full refunds tied to individual primary or duplicate payments.
2. Plain Testnet XLM/USDC transfers between original classic accounts, with the exact order memo.
3. Recording independently of issue closure, and distinguishing store claims from verified evidence.
4. The additive `OrderRefund` audit table and targeted payment/refund hash-role protection.

Approving the design and implementation scope alone does not apply a schema or authorize a build. Those execution gates are listed explicitly in section 10.

## References

- [Order issues design](../specs/2026-11-19-order-issues-design.md)
- [Owner order behavior](../../owner-orders.md)
- [Payment behavior and known gaps](../../stellar-payment.md)
- [Wallet ownership rollout safeguards](../../wallet-ownership-rollout.md)
- [Stellar SDK Horizon operation types](https://github.com/stellar/js-stellar-sdk/blob/master/src/horizon/horizon_api.ts) — verify the pinned SDK's operation fields during implementation.
- [Stellar path-payment semantics](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/operations/object/path-payment-strict-receive) — source and destination assets can differ; this is why automatic path-payment refunds are deferred.
