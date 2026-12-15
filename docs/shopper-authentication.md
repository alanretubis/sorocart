# Shopper sign-in

Implementation: `feature/shopper-sign-in`. Design: [shopper sign-in, cart and orders](superpowers/archive/specs/2026-11-17-shopper-sign-in-cart-orders-design.md). Plan: [shopper sign-in plan](superpowers/archive/plans/2026-11-17-shopper-sign-in.md). Owner (wallet) sign-in is separate; see [wallet authentication](wallet-authentication.md).

## What it does

Shoppers on published stores can sign in with Google or verify their email with a one-time code. The first verified sign-in creates an account. The session lasts 30 days and supports checkout and order history. See [shopper cart and orders](shopper-cart-and-orders.md).

Shopper accounts are separate from owner accounts, even with the same email. Owners sign in with Google, an emailed code or a wallet ([wallet authentication](wallet-authentication.md)). Owner codes use the same email settings (`RESEND_API_KEY`, `SHOPPER_EMAIL_FROM`) and the same Google client, with its own callback `/api/auth/google/callback`.

- **One account per store.** An account is keyed by `(store, Google user)` and `(store, email)`. The same person on two stores has two accounts, and a session for one store reads as signed out on another.
- **Email linking.** A verified email code can sign in to the existing store account for that address. Google can link to an existing email account when it is authoritative for that email, such as a Gmail address or a verified Google Workspace account, and the account is available for linking.
- **Owners and shoppers are separate.** Different cookies, tables and routes. A shopper session never grants access to a draft, and a wallet session never signs a shopper in.

## What the shopper sees

At the top of every live store page: a **Cart** button (with a count badge), and either a **Sign in with Google** button with the line "Sign in to check out and track your order", or, once signed in, an initial avatar, "Signed in as {name}" and **Sign out**. Pressing Sign in shows "Redirecting to Google…" until Google opens; Sign out shows "Signing out…". A failed sign-in shows a message with **Try again**; a failed sign-out shows its own message and keeps Sign out available. When email delivery is configured, the same controls offer **Continue with email** in the header, checkout and order pages. Design notes: [shopper sign-in controls](superpowers/archive/specs/2026-11-17-shopper-signin-ui-design.md).

## Sign in with an email code

The shopper enters their email address and receives an eight-digit code. They enter it in the same browser within 10 minutes. A valid code is used once and creates a shopper session. A first sign-in keeps the guest cart through the existing cart merge flow. Each code allows up to five incorrect attempts. Request limits apply across the email address and within each store.

The app stores only a hash of the browser token and a keyed hash of the code. The email challenge is bound to the store and an HttpOnly cookie. Eligibility to sign in depends on a published store and successful verification.

## Sign in with Google

1. The shopper clicks **Sign in with Google** on the public store. The browser POSTs `/api/shopper/auth/google/start` with the store and the current path.
2. The server (published stores only) stores an `OAuthState` row holding hashes of a random `state` and a browser-binding token, a nonce, a PKCE verifier and the validated return path, valid for 10 minutes. It sets an HttpOnly `oauth` cookie holding the browser token and returns Google's authorize URL (authorization code flow with PKCE, scope `openid email profile`).
3. Google returns the shopper to the one fixed callback, `/api/shopper/auth/google/callback`. It must be a single address because Google only redirects to pre-registered URLs, so store handles and subdomains (Phase 15) cannot be callbacks. The store and return path travel in `OAuthState`.
4. The callback consumes the `OAuthState` row before any network call (a replay finds nothing) and only for the browser that started the sign-in. It exchanges the code at Google's token endpoint over TLS and checks the ID token claims: issuer, audience, expiry, nonce and a verified email. The signature is not checked, because the token arrives directly from the token endpoint over TLS (OpenID Connect Core 3.1.3.7). No JWT library is used.
5. The account is found or created, a session is created, and the shopper is redirected to the return path. Any failure, including a denied consent, redirects to `/s/{handle}?signin=failed`; the page shows a message and removes the parameter. No failure detail reaches the address bar.

The return path is kept only if it is the store's own home or a path inside it (`/s/{handle}/...` with plain segments); anything else, such as another host, `//`, a backslash, `..`, a query or another store, falls back to the store home.

## Cookies and data

| Item | Detail |
|---|---|
| Shopper session cookie | `sorocart-shopper` (`__Host-` prefix on HTTPS), HttpOnly, SameSite Lax, 30 days. Only its SHA-256 is stored (`ShopperSession`). |
| OAuth cookie | `sorocart-oauth`, HttpOnly, SameSite Lax, 10 minutes, cleared by the callback. |
| `ShopperAccount` | store, Google id, email, name. Visible to no one yet; later slices show it only to that store's signed-in owner. |
| Expired rows | Unusable immediately; each sign-in start removes up to 100 expired `OAuthState` rows. |

Lax (not Strict) is required: the return from Google is a top-level navigation, which Strict would not carry the cookie on. State-changing POSTs still require the exact app origin.

All `/api/shopper/*` responses send `Cache-Control: private, no-store`, are network-only in the service worker, and carry no personal data in URLs or logs. The name Google supplies is shown as plain text and limited to 100 characters.

## Configuration

| Variable | Purpose |
|---|---|
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From a Google OAuth client (type Web application). Environment files only. Without them sign-in answers "Shopper sign-in isn't set up for this site." (503). |
| `SHOPPER_EMAIL_FROM`, `RESEND_API_KEY` | A sender on a verified Resend domain and a sending key. Both are required to show **Continue with email**. Store the key in the environment. |
| `SHOPPER_EMAIL_TEST_URL` | Delivery override for local browser tests. Both the app and the delivery URL must have loopback origins. |
| `NEXTAUTH_URL` | The canonical origin. The authorized redirect URI to register with Google is `{NEXTAUTH_URL}/api/shopper/auth/google/callback`. |
| `GOOGLE_AUTH_URL`, `GOOGLE_TOKEN_URL`, `GOOGLE_ISSUER` | Test overrides only. They are honoured **only when the app origin is a loopback address** (the browser tests run a production build on `localhost`) and ignored on any deployed origin, which must be HTTPS. |

Step-by-step console instructions (consent screen, OAuth client, redirect URIs, local and production setup, troubleshooting) are in the [deployment guide](deployment.md#google-sign-in-for-shoppers-oauth-client). Before launch, check Google's current consent-screen and verification requirements for the app, and whether the app can be used by shoppers who are not listed test users.

## Google credentials for an individual store

An owner opens **Store settings → Sign-in**, copies the authorized redirect URI into their Google OAuth web client, and saves the client ID and client secret. Saving takes effect on the published store. Running shoppers keep their sessions after credential changes. A pending Google sign-in uses the store that initiated it and must restart if that store changes its credentials. Turning off Google clears the saved secret and hides the Google sign-in option. [Google OAuth web application setup](https://developers.google.com/identity/protocols/oauth2/web-server#creatingcred)

SoroCart needs `SHOPPER_GOOGLE_CREDENTIAL_KEY` set to the same 32-byte Base64 key across app instances before an owner can save credentials. Keep the key in the deployment's secret store and keep a secure backup with the database recovery procedure. Secrets are encrypted with AES-256-GCM and bound to their store. The owner settings API returns the client ID, callback URL, and configuration status. The shopper session endpoint exposes only provider availability. Existing stores use the deployment's Google connection until their owner saves store credentials or turns Google sign-in off.

## Live Testnet pilot

Use an isolated test app with `NEXTAUTH_URL` set to its browser origin, its own test database synced to the current schema, and the real Stellar Testnet endpoint. Set `SHOPPER_EMAIL_FROM` and `RESEND_API_KEY` in that app's local environment and omit `SHOPPER_EMAIL_TEST_URL`. Use a verified Resend sender and a test inbox controlled by the pilot operator. Keep keys and sign-in codes out of the test record.

1. Use the Hana browser extension with a dedicated Testnet account to verify the merchant, publish a test store and set a funded Testnet receiving address.
2. In a separate shopper session, add a product to the guest cart and choose **Continue with email** at checkout. Confirm the delivered code creates the shopper account and keeps the cart. Sign out and use a fresh email code to sign in again.
3. Place an order and choose **Pay with Hana** from the wallet picker. Use a funded shopper Testnet account. Confirm that the order shows Paid for shopper and merchant and record the public Testnet transaction hash.

The browser suite covers this path with simulated email delivery and wallet extensions. The pilot requires a live inbox and a real extension.

## Database

Shopper sign-in uses `ShopperAccount`, `ShopperSession`, `OAuthState`, and `ShopperEmailCode`. Each database needs its own schema sync. The test database is synced by `scripts/test-db.sh`.

## Tests

Unit tests cover the config rules, return-path and claim validation, the flow against an in-memory database stand-in, the routes, the hook and the control. Browser tests (`shopper-sign-in.spec.ts`, `shopper-caching.spec.ts`) run against a local fake Google server (`tests/e2e/helpers/fakeGoogleServer.mjs`, port 3101, started by `playwright.config.ts`). The fake keeps each test's identity and mode in a cookie-keyed session, so parallel tests never share settings. `shopper-email.spec.ts` uses a fake email endpoint in the same server to test incorrect-code handling, account creation, the guest cart and session persistence.

## Known gaps

- Shopper personal data needs account deletion and erasure tooling and a privacy notice before public launch (more so once checkout stores contact details).
- Google sign-in start has no shared rate limiter.
