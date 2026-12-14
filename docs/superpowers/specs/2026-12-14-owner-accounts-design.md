# Owner accounts: sign in with Google or an emailed code, wallet at publish

Status: approved by the owner (2026-12-14), with admin sign-in by email

## Why

Store owners who don't have a Stellar wallet drop off at sign-up, because today the wallet is the only way to sign in. Owners should be able to start with Google or their email, build their stores, and be asked for a wallet only when they publish.

## Goals

- An owner signs up or signs in with **Google** or with a **one-time code emailed** to them, with no wallet.
- With that account they create and build stores (up to the store limit) without a wallet.
- **Publishing needs a wallet.** On their first publish they connect a wallet and sign once to prove it is theirs. It becomes the account's wallet.
- **One wallet per account.** All of an account's stores use it; a wallet belongs to at most one account.
- **Existing owners keep wallet sign-in.** Signing in with a wallet opens the account that wallet belongs to, exactly as today. A wallet nobody has used before still creates a new account, as today.
- A wallet-only owner can add an email or Google to their account, so they can sign in without the wallet later.

## Non-goals

- Passwords (the owner chose emailed codes).
- A wallet per store. A store's existing optional payment address (`Store.paymentAddress`) keeps working as today.
- Creating or holding wallets for owners.
- Changing or removing an account's wallet once linked, changing an account's email, merging two accounts, deleting accounts. Support can do these by hand later.
- Shopper accounts: unchanged and separate from owner accounts, even with the same email.

## Anti-goals

- An existing owner losing access to their stores.
- Taking over a wallet or an account by linking: a wallet is linked only with its signature; an email only with a code sent to it; Google only through Google's verified email.
- A published store without a wallet to receive payments.

## Approaches

- **A. The account becomes the identity, the wallet hangs off it (chosen).** Owner sessions belong to an account; every ownership check is "this account owns this store"; the wallet is an optional, unique field on the account, required for publishing and for anything that signs on Stellar.
- B. Keep the wallet as the identity with a temporary "pending" owner until a wallet is linked. Less change at first, but every ownership check needs a second path for good. Rejected.
- Ruled out: generating wallets on the server (custody risk); adding a sign-in library such as Auth.js (a second session system next to the one shoppers already use).

## Accounts and sign-in

- `User` (the owner account) gains `email` (unique, stored lowercase, optional), `googleSub` (unique, optional), and its `publicKey` becomes optional (still unique). An account always has at least one of the three.
- Owner sessions move from `WalletSession` (keyed by wallet) to a session keyed by account id, same cookie, same 12-hour length. Existing sessions are not carried over: owners sign in once more after the release.
- **Emailed code:** same rules as shopper codes: 8-digit code, valid 10 minutes, 5 attempts, single use, bound to the browser that asked for it, the same send limits. Sent with the existing email delivery (Resend). Code email copy: "Your SoroCart sign-in code is 12345678. It expires in 10 minutes." A code for an email with no account creates the account on success.
- **Google:** the platform's Google credentials (`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`), a new owner callback URL. Only Google accounts with a verified email are accepted. An existing account is found by `googleSub`, then by the same email; otherwise a new account is created with both.
- **Wallet:** the existing challenge and signature flow. A wallet linked to an account signs into that account; an unknown wallet creates a new wallet-only account at sign-in.
- **One email per account (my call).** Google's verified email is the account's email: signing up with Google sets both; adding Google to an account that has an email needs the same email ("Use the Google account for your SoroCart email."); adding Google to a wallet-only account sets the email if no other account uses it. An account found by email that already has a different Google identity is refused rather than relinked.
- **Each session records how it started** (Google, email code or wallet signature). Owner routes accept any of them.
- Sign-in screen: three choices: "Continue with Google", "Email me a code", "Connect a wallet".

## Linking

- **Wallet, at publish:** publishing a store from an account without a wallet answers 409 `{ error: 'Connect a wallet to publish.', code: 'wallet_required' }`. The publish panel then shows the wallet step (connect, sign the challenge) and publishes after it succeeds. The same step is available from account settings.
- A wallet that already belongs to another account is refused: "This wallet is linked to another SoroCart account. Sign in with it instead." No merging, with one exception (my call): if that other account is empty (wallet only, no stores, no email, no Google), it is removed and the wallet moves, so an owner who first tried "Connect a wallet" and then signed up with Google is not stuck.
- Anything else that signs on Stellar (refunds, paying commission statements, paying for a subscription in Project 2) needs the account's wallet and answers the same 409 without one; in practice a published store always has it.
- **Email or Google, from account settings:** a wallet-only account can add an email (by code) or Google. An email or Google identity that already belongs to another account is refused with "This email is already used by another SoroCart account."

## Platform admins (owner decision)

- Admins sign in with an **emailed code** to an admin account the operator generated. The admin command takes an email instead of a wallet: `npm run admin:add -- admin@example.com` creates the account if no account has that email (or marks the existing one) and makes it an admin; `admin:remove` and `admin:list` work by email. Same checks as today: run from an operator shell with the production database, never from the web.
- `PlatformAdmin` is keyed by account (and shows its email); the wallet-keyed rows and the deprecated `PLATFORM_ADMIN_WALLETS` fallback are removed. Rollout: add each admin by email again.
- Admin pages accept only a session started with an emailed code on an admin account (not Google, not a wallet signature) — my call: it keeps the admin key to one thing the operator set up. Admin actions sign nothing on Stellar, so admins need no wallet.
- An admin account may also own stores like any account.

## Ownership and payments

- Every owner route identifies the account from the session and checks that the account owns the store. A store id the account does not own still answers the same 404 as today.
- Store limit, first store and billing work per account, as they do per wallet today.
- Payments to a store go to its payment address, or else the account's wallet, as today. Since publishing needs a wallet, a published store always has one.
- Where admin pages and statements show an owner's wallet, they show the email when the account has no wallet yet.

## Rollout

- Schema push before the new code serves traffic: new nullable columns and tables, `publicKey` becomes nullable. Existing owners are unaffected apart from signing in once more.
- Add the owner Google callback URL to the Google OAuth client.
- Docs: deployment steps, environment, and testing notes.

## Project 2 (required subscriptions)

Paused until this ships. Its store statuses are per store and unchanged. Its wallet payments (Task 4) come from the account's wallet.

## Left to the builder

- Table and route names, code structure, how shopper sign-in code is shared rather than copied.
- The account settings screen layout, within the copy above.
- Test strategy, using the existing Google and email test stubs.
