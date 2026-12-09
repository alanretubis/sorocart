# Wallet ownership and private drafts implementation proposal

Status: Architecture and implementation approved by the owner in conversation. Implemented in `feature/wallet-ownership`; validation in progress. Build/test-database authorization is tracked separately; no development database synchronization, commit or deployment is authorized.

## Goal and roadmap fit

Close the ownership blocker in [Phase 6 of the roadmap](../../git-strategy.md). Knowing a public store address or product id must not permit editing, publishing or reading an unpublished draft. Shoppers still browse published content and submit public forms without a wallet.

Current evidence: `src/store/authStore.ts` persists an address and boolean; `useStellarWallet.ts` requests Freighter access but proves nothing to the server. Layout GET exposes drafts; layout/publish POST and product POST/PATCH/DELETE have no ownership checks. Contact POST upserts unknown users/stores; contact/newsletter GET expose dashboard counts publicly. The tech-stack doc names NextAuth, but that dependency is not installed.

Branch proposal: `feature/wallet-ownership` from accepted `develop`. Keep existing store records and published content; do not require an owner to recreate a store.

## Decisions to settle before implementation

1. **Authentication protocol and library.** Choose a reviewed Stellar wallet proof flow and session integration after checking the installed Freighter/SDK capabilities and primary documentation. Recommendation: a server-issued, short-lived, single-use challenge followed by a server-managed session. Decide whether to adopt the documented NextAuth direction or a narrowly scoped session module; do not introduce both.
2. **Challenge and session persistence.** Recommendation: database-backed challenge consumption and revocable sessions for consistency across server instances. Confirm schema/dependency scope, expiry policy and cleanup before changing Prisma. Process-local Maps are unsuitable as the only replay/revocation store for deployment.
3. **Supported account types and environment.** Define the first supported signing/account type and explicit handling of unsupported accounts. Testnet is the default. Do not claim Albedo or multisignature support until implemented and tested. Authentication should not ask a wallet to send funds or submit an arbitrary transaction.
4. **Public form policy.** Recommendation: accept contact submissions only for an existing published store, matching newsletter eligibility, with no owner authentication. Define bounded request sizes and an abuse-control policy separately from owner sessions; confirm any shared limiting infrastructure before adding it.

## Approved architecture

The owner approved the concrete small-session-module design after review. Use the existing SDK/Freighter dependencies, two Prisma tables, five-minute challenges and twelve-hour revocable sessions.

- Use Freighter's message-signing API and verify the [SEP-53 signed-message format](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md) with the existing Stellar SDK. SEP-53 specifies signature encoding/hashing, not a complete login protocol: the application still must implement origin binding, browser binding, expiry, atomic replay prevention and sessions. Confirm the exact installed v6.0.1 return type/encoding during dependency setup; never guess from a different wallet version.
- Initial identity is possession of a classic Ed25519 address's private key. This does not claim verification of an account's current on-chain signer thresholds or multisignature authority. No Horizon lookup, wallet funds, account funding or transaction submission is required for this proposed key-ownership model. Smart-contract addresses and delegated signers are outside the initial scope.
- Add two Prisma models, provisionally `WalletChallenge` and `WalletSession`, independent of Store creation. Challenge records bind address, canonical server-generated message, expected origin, Testnet context, expiry and a hash of a browser-binding random token. Session records hold the address, a hash of a cryptographically random session token, creation time and expiry. Never store raw session tokens in the database.
- Proposed lifetimes: five minutes per challenge and twelve hours per session, with no automatic renewal in the first slice. A successful verification consumes the challenge and creates the session in one database transaction. Logout deletes/revokes the session; expired records are rejected regardless of cleanup. Define bounded expired-record cleanup during implementation.
- Bind the challenge to a short-lived HttpOnly browser cookie as well as the signed message, so a valid proof cannot be injected into a different browser's login flow. Only the complete expected message may be verified. Check request origin on challenge issue, verification, logout and every protected write.
- Configure the canonical application origin explicitly, initially using the existing `NEXTAUTH_URL` setting if the small module is chosen; document that compatibility use. Do not infer trusted origin from arbitrary Host/forwarded headers. A later rename is a separate configuration change. Session cookies are host-only, HttpOnly, SameSite Strict, Path `/`, and Secure on HTTPS. Separate explicitly documented localhost development handling from deployed HTTPS behavior.
- Proposed endpoints: POST `/api/auth/challenge` with an address; POST `/api/auth/verify` with a challenge id and signature; GET `/api/auth/session`; POST `/api/auth/logout`. All respond with `Cache-Control: private, no-store`. Use the configured same-origin deployment; no cross-origin cookie session support in this slice.
- Keep contact/newsletter submissions anonymous for existing published stores. Apply origin checks and bounded body parsing, preserving neutral unavailable-store responses and newsletter duplicate success. Proposed body limits: 8 KiB for auth endpoints and 16 KiB for contact submissions; retain newsletter's existing 2 KiB bound. Shared rate limiting/provider selection remains a separate explicit decision, not an implicit new infrastructure service.

### Integration findings to preserve

`useStoreLayout` currently deliberately drains the old wallet's pending save queue after a key change, and a hook regression expects that behavior. Cookie sessions require canceling unsent prior-wallet payloads and updating that regression; otherwise an old queued save can be sent with a replacement account's cookie. The server guard remains authoritative even after the client fix.

Existing Playwright fixtures generate synthetic `GTEST...` strings and seed only localStorage. Replace proof-dependent fixtures with ephemeral valid keypairs and authenticated cookies in both browser and API contexts. Unit route fixtures currently call handlers directly without auth/origin headers; keep their data-validation coverage while adding genuine guard-denial tests rather than globally mocking authentication as always successful.

The reviewed checkout has no installed `node_modules`, so installed wallet/SDK type checks and application tests have not yet been run. Locked dependency installation with lifecycle scripts disabled is covered by standing approval. The later full UI gate still requires authorization for the `.next-e2e` build and schema setup limited to `sorocart_test`; no development database synchronization is proposed.

## Access matrix

| Surface | Proposed access |
| --- | --- |
| GET `/api/store/published`, GET `/api/store/products` | Public; published snapshot and live catalog respectively |
| GET/POST `/api/store/layout` | Verified owner only |
| POST `/api/store/published` | Verified owner only |
| POST `/api/store/products` | Verified owner only |
| PATCH/DELETE `/api/store/products/[id]` | Verified owner of the product's store only |
| GET `/api/store/contact`, GET `/api/store/newsletter` | Verified owner only; dashboard counts |
| POST `/api/store/contact`, POST `/api/store/newsletter` | Public validated submission to an existing published store; never create an owner/store |
| `/store/{key}/preview` and nested preview pages | Owner verification required before fetching/rendering draft data |
| Published store pages and generated product results | Public; continue to render without owner verification |

Return 401 for a missing/expired session. Reject a claimed address that differs from the verified owner with 403. Use a uniform 404 for missing or foreign product ids; constrain updates/deletes by ownership in the database operation itself. Do not reveal which foreign ids exist. Session identity is authoritative; body/query addresses may identify a target but cannot authenticate it.

## Implementation tasks

### 1. Implement and test the proof/session boundary

Proposed new files: `src/lib/auth/walletChallenge.ts`, `src/lib/auth/session.ts`, `src/lib/auth/requireStoreOwner.ts`, corresponding unit tests, and route handlers under `src/app/api/auth/`. Final names depend on the approved session integration.

- [ ] Define challenge issue/verify, session status and logout contracts. Validate request shape and bound payloads; malformed JSON returns a controlled error.
- [ ] Bind proof to the expected origin/domain, account, intended action, network context, nonce and expiry using the approved protocol. Enforce all bindings on the server; never trust an arbitrary client message or client timestamp.
- [ ] Consume a valid challenge atomically so simultaneous replay attempts cannot both succeed. Reject invalid, expired, wrong-origin and wrong-account proofs without establishing a session.
- [ ] Issue an opaque server-verifiable session through an HttpOnly cookie, Secure in deployed HTTPS, with an explicit SameSite policy and lifetime. Apply origin/CSRF protection to state-changing cookie-authenticated routes, including authentication and logout.
- [ ] Revoke the server session on logout and handle expiry without trusting localStorage. Keep session secrets and signatures out of logs, persisted client state and committed fixtures.
- [ ] Define session failure/cache behavior: session/private draft/count responses must not enter shared HTTP or service-worker caches. Inspect actual `next-pwa` runtime behavior as well as response headers; verify logout/offline does not expose a cached private draft.

### 2. Enforce ownership across the complete route set

Files: all handlers in `src/app/api/store/`, approved auth helpers, `prisma/schema.prisma` only if the chosen persistence needs it, and API tests.

- [ ] Resolve the verified account once through a shared guard and authorize before any upsert/write or private read.
- [ ] Constrain product mutation by id and store ownership; avoid an unchecked update after a separate lookup. Keep missing and foreign ids indistinguishable.
- [ ] Preserve first-save user/store creation for a verified owner and existing validation/publish-empty behavior.
- [ ] Protect drafts and dashboard counts, including the no-store response. Keep published reads and catalog browsing available anonymously.
- [ ] Replace contact's anonymous user/store upsert with an existing-published-store lookup. Keep newsletter duplicate submission success and existing validation intact.
- [ ] Audit every route/method after integration; protecting only the visible builder is insufficient. Record private/public decisions in testing and deployment docs.

### 3. Integrate verification into wallet and save behavior

Files: `useStellarWallet.ts`, `authStore.ts`, `useAuthHydrated.ts`, `WalletButton.tsx`, `src/app/page.tsx`, private-data hooks, `PreviewStorefront.tsx` and nested preview routes as needed.

- [ ] Distinguish remembered/connected address, verifying, verified session and error states. A stored boolean never unlocks server authority. Reconcile a stored address with session status before requesting private data.
- [ ] Signing refusal or session expiry produces clear, keyboard-accessible retry feedback. Keep drafts in memory on failed saves; do not report them saved or publish them automatically after reconnecting.
- [ ] Disconnect revokes the session and clears client private state. Wallet switching invalidates prior authority before loading another account.
- [ ] Inspect the draft save queue: cancel pending unsent writes on identity change and do not replay them under a new session. Prevent late prior-account responses from updating current-account state; an already-authorized in-flight request must never write another owner's records.
- [ ] Handle preview 401/403 without showing stale draft content. Keep published storefront navigation independent of owner session loading.

### 4. Replace synthetic authentication in test fixtures

Files: `tests/e2e/fixtures.ts`, `tests/e2e/helpers/store.ts`, affected API/unit tests, new `tests/e2e/wallet-ownership.spec.ts`, accessibility coverage and docs.

- [ ] Replace random `GTEST...` identifiers with valid ephemeral test keypairs where proof is required; use disposable Testnet-only test identities.
- [ ] Give browser and API contexts real authenticated cookies via the public challenge flow. Stub only the browser wallet interface where needed; verify the real server proof path with the test private key held in process memory.
- [ ] Keep anonymous request contexts for attack and shopper tests. Do not add a production-accessible test-login route, magic header or environment bypass for ownership.
- [ ] Test missing/expired/revoked sessions, changed localStorage, forged address, wrong owner, signature rejection and challenge replay/concurrency. Assert rejected writes leave data unchanged.
- [ ] Test A cannot read B's draft/counts or mutate B's products; direct preview URLs reveal no draft. Verify valid owner save/reload/publish and ordinary anonymous published browsing/forms.
- [ ] Test verification rejection/retry, refresh, disconnect, wallet switch, save-in-flight and session expiry at desktop/mobile widths; include accessible labels, focus and no horizontal overflow.

## Validation and completion

Run focused auth and route tests, existing persistence/publish hook regressions and TypeScript first. Update existing fixtures before trusting older UI results. Inspect scripts and obtain scoped authorization for `npm run test:ui`'s `.next-e2e` build and guarded `sorocart_test` schema setup. Never synchronize a development/production database under test authorization.

Passing example: owner A saves and publishes A; an anonymous shopper reads the snapshot; owner B's PATCH to A's product returns 404 and leaves the product unchanged. Failing regression example to document: changing localStorage to A's address grants B access to A's draft. Add denial assertions to the runnable suite; do not leave an intentionally failing test enabled.

Completion requires server proof, replay prevention, session lifecycle, the full access matrix, cache privacy, authenticated fixtures and required UI evidence. Update the roadmap blocker only after those checks pass. This addresses the named ownership blocker; production abuse controls and deployment configuration still need their own evidence. No contract changes are planned, so no contract transaction is claimed. No deployment is authorized.

## Implementation verification record

Implemented on `feature/wallet-ownership` in `/home/alan-retubis/orca/workspaces/SoroCart/wallet-ownership` from `bf381919004824524d5656b16d22ff8680a43047`, preserving the parent checkout's pending changes. No new dependencies, live database synchronization, build, commit, push or deployment was performed.

Non-build checks: full Jest PASS (69 suites / 1217 tests); final affected hooks PASS (2 suites / 41 tests); final TypeScript PASS; hook guards PASS (14 + 27); whitespace check PASS. ESLint is unconfigured in the baseline, so no lint pass is claimed. Authentication tests verify real cryptography; the SDK's ESM crypto dependencies are transformed in Jest rather than mocked.

Browser specs are written but unexecuted. The owner was asked separately to authorize the `.next-e2e` build and guarded `sorocart_test` schema setup needed by full `npm run test:ui`; that approval remains pending. Do not mark implementation accepted or remove the deployment blocker until actual required browser evidence and review are complete. Durable progress and unit log are under ignored `.agents/reports/wallet-ownership-*`.
