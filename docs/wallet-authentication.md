# Owner accounts, wallet ownership and private drafts

Implementation: `feature/wallet-ownership` (wallet proof and private drafts) and `feature/owner-accounts` (accounts; in a pull request to `develop`, not released or deployed). Design: [owner accounts](superpowers/specs/2026-12-14-owner-accounts-design.md). See the [task plan](superpowers/plans/2026-11-15-wallet-ownership.md) and [roadmap](git-strategy.md). Application/browser verification must be recorded before treating the ownership deployment blocker as resolved.

## Owner accounts and the three ways to sign in

An owner is an account. It has at least one of three identities: an email, a Google identity or a Stellar wallet. The sign-in screen offers all three:

- **Continue with Google.** Only Google accounts with a verified email are accepted. The callback is `<origin>/api/auth/google/callback`.
- **Email me a code.** An 8-digit code, valid for 10 minutes, five attempts, single use, tied to the browser that asked for it. It is sent with the same email settings as shopper codes (`RESEND_API_KEY`, `SHOPPER_EMAIL_FROM`). A code for an email with no account creates the account.
- **Connect a wallet.** The proof below. A wallet already linked to an account signs into that account; a wallet nobody has used creates a new wallet-only account.

An account can hold one email, one Google identity and one wallet. **One wallet per account**: a wallet belongs to at most one account, and all of the account's stores use it. Once linked, the wallet cannot be changed or removed in the app.

**The wallet is needed to publish.** An owner can sign up and build stores without a wallet. Publishing from an account with no wallet answers 409 `wallet_required` ("Connect a wallet to publish."), and the publish panel then asks the owner to connect a wallet and sign once to prove it is theirs. The same step is in **Account settings**. A wallet that belongs to another account is refused: "This wallet is linked to another SoroCart account. Sign in with it instead." (The one exception: an empty wallet-only account, with no stores, email or Google, is removed and the wallet moves.) Anything else that signs on Stellar needs the account's wallet the same way.

A wallet-only owner can add an email (by code) or Google from **Account settings**, so they can sign in without the wallet later. An email or Google identity that another account uses is refused: "This email is already used by another SoroCart account."

**Menu.** Signed out, the header shows **Sign in**. Signed in, the chip labelled **Account** (showing the short wallet address, or the email) opens a menu with copy address, **Account settings**, **Sign in again** and **Sign out**. There is no "Disconnect".

**Sign in again.** A session lasts 12 hours. When one ends in the builder, edits stay in memory and saves pause; **Sign in again** (or **Verify wallet** for a wallet session) signs in to the same account in place. Nothing is saved or published until the owner chooses Save changes or retries.

**A tab whose account changed.** Tabs share the session cookie. Every owner request from a page carries `X-SoroCart-Account` with the account id the page is working as (`src/lib/ownerFetch.ts`). If another tab has since signed in to a different account, the server answers 409 `account_changed` ("You are now signed in to a different account. Reload this page to continue.") before reading or writing anything. The tab keeps its work and the other account's data is not changed. The header only narrows access; it never chooses an account.

**Platform admins** are accounts too, and sign in with Google or an emailed code, in a browser confirmed by a code: [platform admin](platform-admin.md).

Owner sessions are stored by account (`OwnerSession`, which records how the session started: Google, email code or wallet). The earlier `WalletSession` table is gone, so every owner signs in once more after the release.

## Identity and configuration

SoroCart verifies possession of a classic Ed25519 address's private key using a human-readable [SEP-53 signed message](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md). This initial identity model does not resolve on-chain signer weights, delegated signers, multisignature thresholds, smart-account ownership or Albedo. It sends no transaction and needs no funded account. Authentication is restricted to Testnet in this slice.

`NEXTAUTH_URL` is retained as the canonical application origin for compatibility with the existing environment/Compose configuration. Its name does not imply a NextAuth dependency: the implementation uses a small server-session module. Set it to the exact browser origin, including port, for example `http://localhost:3000`. HTTP is permitted only for loopback development; deployed origins require HTTPS. Request Host and forwarded headers never select the trusted origin. The application and API use the same origin; cross-origin sessions are not supported.

`NEXTAUTH_SECRET` is not used by this opaque-session module. No new signing secret is required. Do not commit wallet seeds, session cookies or private environment files. The public `NEXT_PUBLIC_STELLAR_NETWORK` setting defaults to `testnet`; other values are rejected by authentication.

## Browser wallets

Varial uses the Freighter browser API. **Connect a wallet** offers Varial alongside detected Hana and xBull browser extensions. The connected wallet menu can switch between available providers. The last verified provider is remembered on that browser for session renewal. Each wallet can authorize the same store if it controls the same Stellar address. xBull uses the injected Stellar signing interface exposed by its browser extension. See the [Hana Stellar integration guide](https://support.hanawallet.io/en/articles/11045736-hana-wallet-stellar-integration-guide) and [xBull connector reference](https://github.com/Creit-Tech/xBull-Wallet-Connect).

## Proof and session lifecycle

1. POST `/api/auth/challenge` with `{ publicKey }`. The server creates a five-minute challenge with address, canonical origin, purpose, Testnet context, random nonce and timestamps. An HttpOnly browser-binding cookie accompanies it.
2. The wallet signs the exact message. POST `/api/auth/verify` with `{ id, signature }`; signature is canonical base64. The browser binding, signature, origin and expiry are all required. Challenge consumption and session creation share a database transaction; a replay cannot create a second session.
3. A successful proof, code or Google sign-in sets an opaque twelve-hour HttpOnly session cookie, SameSite Strict (Lax after Google sign-in, which returns from another site). HTTPS cookies are Secure and use the host-only `__Host-` prefix. The database stores only its SHA-256 hash. GET `/api/auth/session` restores the verified address after reload; remembered localStorage alone grants no access.
4. POST `/api/auth/logout` (**Sign out**) revokes the database session and clears auth cookies. Logout errors keep the UI signed in and show retry feedback. Switching identities revokes prior authority. Unsent prior-wallet saves are canceled; already-issued requests can only operate on their authorized store.

State-changing requests require the configured exact Origin and acceptable fetch metadata. Auth bodies are bounded to 8 KiB; contact bodies to 16 KiB; newsletter retains its 2 KiB bound. Expired records are unusable immediately, even before cleanup. Each challenge issue removes at most 100 expired challenges and 100 expired sessions; this bounded opportunistic cleanup is not a background retention service or shared rate limiter.

## Access and caching

Draft layout reads/writes, publishing, product writes and dashboard count reads require verified ownership. Foreign store addresses return 403; missing or foreign product ids use the same 404. Product mutation predicates include store ownership. Published snapshots and live catalog reads remain public. Contact/newsletter writes stay anonymous but require an existing published store and never create merchant records.

Preview routes check the server session before rendering drafts. Private API responses include `Cache-Control: private, no-store`, including failures. Serwist evaluates network-only rules for private routes and map tiles before the public storefront rules. Private route matching decodes the path and collapses repeated and trailing slashes. On activation, the worker removes private responses and map tiles from legacy request caches while retaining public entries. The App Router registers the worker in production. Playwright cache tests explicitly enable service workers and check the private routes with the worker active. [PWA cache scope](infrastructure.md#pwa-and-offline-storefronts)

A save rejected for an expired session preserves current in-memory edits, pauses automatic queued saves and offers Verify wallet (wallet sessions) or Sign in again (email and Google sessions) in the Account menu. Reverification does not publish or automatically save; use Save changes or retry afterward. Reloading or signing out discards unsaved in-memory edits under the existing navigation warning behavior.

## Database rollout and verification

The wallet ownership schema added `WalletChallenge` and `WalletSession`; owner accounts replace `WalletSession` with `OwnerSession`. See the [owner accounts rollout](deployment.md#owner-accounts-rollout) for the order of steps. Client generation does not apply these tables. Coordinate an explicitly authorized schema synchronization for each target database before using this branch there; do not point tests at the development database or reset data. No development/production database change was authorized by the architecture approval alone.

Playwright uses ephemeral keypairs and the real proof endpoints, with cookies in both browser and API contexts. The extension bridge is stubbed only in wallet-interaction tests; signing keys stay in the Node test process. Auth rows and merchant rows are cleaned up by the guarded test helper. No test-login route, magic header or production authentication bypass exists.

Passing regression: owner A publishes A; an anonymous shopper reads it; owner B's PATCH to A's product returns 404 and the product stays unchanged. Rejected regression: editing localStorage to A's address unlocks A's draft. The executable suite asserts rejection; it contains no intentionally failing authentication test.

Operational abuse controls, domain/deployment setup and a broader account-ownership model remain separate work. A local test pass alone does not authorize deployment or prove external security review.
