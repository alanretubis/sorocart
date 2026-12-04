# Wallet ownership and private drafts

Implementation: `feature/wallet-ownership`. See the [task plan](superpowers/plans/2026-11-15-wallet-ownership.md) and [roadmap](git-strategy.md). Application/browser verification must be recorded before treating the ownership deployment blocker as resolved.

## Identity and configuration

SoroCart verifies possession of a classic Ed25519 address's private key using a human-readable [SEP-53 signed message](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md). This initial identity model does not resolve on-chain signer weights, delegated signers, multisignature thresholds, smart-account ownership or Albedo. It sends no transaction and needs no funded account. Authentication is restricted to Testnet in this slice.

`NEXTAUTH_URL` is retained as the canonical application origin for compatibility with the existing environment/Compose configuration. Its name does not imply a NextAuth dependency: the implementation uses a small server-session module. Set it to the exact browser origin, including port, for example `http://localhost:3000`. HTTP is permitted only for loopback development; deployed origins require HTTPS. Request Host and forwarded headers never select the trusted origin. The application and API use the same origin; cross-origin sessions are not supported.

`NEXTAUTH_SECRET` is not used by this opaque-session module. No new signing secret is required. Do not commit wallet seeds, session cookies or private environment files. The public `NEXT_PUBLIC_STELLAR_NETWORK` setting defaults to `testnet`; other values are rejected by authentication.

## Browser wallets

Varial uses the Freighter browser API. **Connect wallet** offers Varial alongside detected Hana and xBull browser extensions. The connected wallet menu can switch between available providers. The last verified provider is remembered on that browser for session renewal. Each wallet can authorize the same store if it controls the same Stellar address. xBull uses the injected Stellar signing interface exposed by its browser extension. See the [Hana Stellar integration guide](https://support.hanawallet.io/en/articles/11045736-hana-wallet-stellar-integration-guide) and [xBull connector reference](https://github.com/Creit-Tech/xBull-Wallet-Connect).

## Proof and session lifecycle

1. POST `/api/auth/challenge` with `{ publicKey }`. The server creates a five-minute challenge with address, canonical origin, purpose, Testnet context, random nonce and timestamps. An HttpOnly browser-binding cookie accompanies it.
2. The wallet signs the exact message. POST `/api/auth/verify` with `{ id, signature }`; signature is canonical base64. The browser binding, signature, origin and expiry are all required. Challenge consumption and session creation share a database transaction; a replay cannot create a second session.
3. A successful proof sets an opaque twelve-hour HttpOnly, SameSite Strict session cookie. HTTPS cookies are Secure and use the host-only `__Host-` prefix. The database stores only its SHA-256 hash. GET `/api/auth/session` restores the verified address after reload; remembered localStorage alone grants no access.
4. POST `/api/auth/logout` revokes the database session and clears auth cookies. Logout errors keep the UI connected and show retry feedback. Switching identities revokes prior authority. Unsent prior-wallet saves are canceled; already-issued requests can only operate on their authorized store.

State-changing requests require the configured exact Origin and acceptable fetch metadata. Auth bodies are bounded to 8 KiB; contact bodies to 16 KiB; newsletter retains its 2 KiB bound. Expired records are unusable immediately, even before cleanup. Each challenge issue removes at most 100 expired challenges and 100 expired sessions; this bounded opportunistic cleanup is not a background retention service or shared rate limiter.

## Access and caching

Draft layout reads/writes, publishing, product writes and dashboard count reads require verified ownership. Foreign store addresses return 403; missing or foreign product ids use the same 404. Product mutation predicates include store ownership. Published snapshots and live catalog reads remain public. Contact/newsletter writes stay anonymous but require an existing published store and never create merchant records.

Preview routes check the server session before rendering drafts. Private API responses include `Cache-Control: private, no-store`, including failures. Network-only service-worker rules (matched after collapsing repeated/trailing slashes and decoding the path, because the server redirects those spellings and Workbox would otherwise cache the redirect target) precede next-pwa defaults for auth, drafts/counts, builder documents and preview documents; the guarantee is that private auth, draft, count and preview requests are never cached under any normalized spelling. Existing public assets retain their caching rules. Browser coverage must explicitly enable service workers when checking this policy, since normal Playwright projects block them. Limitation: next-pwa registers its worker automatically only for the pages router, so this App Router app does not register it on its own; the browser test registers `/sw.js` explicitly, and `buildExcludes` omits `/_next/app-build-manifest.json` (not served by the App Router) from precaching so the worker can install. Enabling automatic registration is a separate decision. Baseline limitation: the root start-url handler can still create a root (`/`) cache entry even with `cacheStartUrl: false`; independent QA found it holds neither the owner key nor a draft, and redesigning root caching is out of scope here.

A save rejected for an expired session preserves current in-memory edits, pauses automatic queued saves and offers Verify wallet in the wallet menu. Reverification does not publish or automatically save; use Save changes or retry afterward. Reloading/disconnecting discards unsaved in-memory edits under the existing navigation warning behavior.

## Database rollout and verification

The schema adds `WalletChallenge` and `WalletSession`. Client generation does not apply these tables. Coordinate an explicitly authorized schema synchronization for each target database before using this branch there; do not point tests at the development database or reset data. No development/production database change was authorized by the architecture approval alone.

Playwright uses ephemeral keypairs and the real proof endpoints, with cookies in both browser and API contexts. The extension bridge is stubbed only in wallet-interaction tests; signing keys stay in the Node test process. Auth rows and merchant rows are cleaned up by the guarded test helper. No test-login route, magic header or production authentication bypass exists.

Passing regression: owner A publishes A; an anonymous shopper reads it; owner B's PATCH to A's product returns 404 and the product stays unchanged. Rejected regression: editing localStorage to A's address unlocks A's draft. The executable suite asserts rejection; it contains no intentionally failing authentication test.

Operational abuse controls, domain/deployment setup and a broader account-ownership model remain separate work. A local test pass alone does not authorize deployment or prove external security review.
