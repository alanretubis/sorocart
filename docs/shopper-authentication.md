# Shopper sign-in (Google)

Implementation: `feature/shopper-sign-in`. Design: [shopper sign-in, cart and orders](superpowers/archive/specs/2026-11-17-shopper-sign-in-cart-orders-design.md). Plan: [shopper sign-in plan](superpowers/archive/plans/2026-11-17-shopper-sign-in.md). Owner (wallet) sign-in is separate; see [wallet authentication](wallet-authentication.md).

## What it does

A shopper on a published store can sign in with Google, stay signed in across reloads and visits (30 days), and sign out. This slice only identifies the shopper. The cart and checkout build on it (see [shopper cart and orders](shopper-cart-and-orders.md)); the owner's Orders list comes next.

- **One account per store.** An account is keyed by `(store, Google user)` and `(store, email)`. The same person on two stores has two accounts, and a session for one store reads as signed out on another.
- **Email linking.** If an account with the same email already exists on the store (for example from a future email sign-in), Google sign-in attaches to it instead of creating a second one.
- **Owners and shoppers are separate.** Different cookies, tables and routes. A shopper session never grants access to a draft, and a wallet session never signs a shopper in.

## What the shopper sees

At the top of every live store page: a **Cart** button (with a count badge), and either a **Sign in with Google** button with the line "Sign in to check out and track your order", or, once signed in, an initial avatar, "Signed in as {name}" and **Sign out**. Pressing Sign in shows "Redirecting to Google…" until Google opens; Sign out shows "Signing out…". A failed sign-in shows a message with **Try again**; a failed sign-out shows its own message and keeps Sign out available. The checkout and order pages use the same Google button. Design notes: [shopper sign-in controls](superpowers/archive/specs/2026-11-17-shopper-signin-ui-design.md).

## Flow

1. The shopper clicks **Sign in with Google** on the public store. The browser POSTs `/api/shopper/auth/google/start` with the store and the current path.
2. The server (published stores only) stores an `OAuthState` row holding hashes of a random `state` and a browser-binding token, a nonce, a PKCE verifier and the validated return path, valid for 10 minutes. It sets an HttpOnly `oauth` cookie holding the browser token and returns Google's authorize URL (authorization code flow with PKCE, scope `openid email profile`).
3. Google returns the shopper to the one fixed callback, `/api/shopper/auth/google/callback`. It must be a single address because Google only redirects to pre-registered URLs, so store handles and subdomains (Phase 15) cannot be callbacks. The store and return path travel in `OAuthState`.
4. The callback consumes the `OAuthState` row before any network call (a replay finds nothing) and only for the browser that started the sign-in. It exchanges the code at Google's token endpoint over TLS and checks the ID token claims: issuer, audience, expiry, nonce and a verified email. The signature is not checked, because the token arrives directly from the token endpoint over TLS (OpenID Connect Core 3.1.3.7). No JWT library is used.
5. The account is found or created, a session is created, and the shopper is redirected to the return path. Any failure, including a denied consent, redirects to `/store/{publicKey}?signin=failed`; the page shows a message and removes the parameter. No failure detail reaches the address bar.

The return path is kept only if it is the store's own home or a path inside it (`/store/{publicKey}/...` with plain segments); anything else, such as another host, `//`, a backslash, `..`, a query or another store, falls back to the store home.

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
| `NEXTAUTH_URL` | The canonical origin. The authorized redirect URI to register with Google is `{NEXTAUTH_URL}/api/shopper/auth/google/callback`. |
| `GOOGLE_AUTH_URL`, `GOOGLE_TOKEN_URL`, `GOOGLE_ISSUER` | Test overrides only. They are honoured **only when the app origin is a loopback address** (the browser tests run a production build on `localhost`) and ignored on any deployed origin, which must be HTTPS. |

Step-by-step console instructions (consent screen, OAuth client, redirect URIs, local and production setup, troubleshooting) are in the [deployment guide](deployment.md#google-sign-in-for-shoppers-oauth-client). Before launch, check Google's current consent-screen and verification requirements for the app, and whether the app can be used by shoppers who are not listed test users.

## Database

The slice adds `ShopperAccount`, `ShopperSession` and `OAuthState`. `prisma generate` does not apply them: run an explicitly authorized `prisma db push` per target database (the test database is synced by `scripts/test-db.sh`). Do not push to the development or production database without the owner's approval.

## Tests

Unit tests cover the config rules, return-path and claim validation, the flow against an in-memory database stand-in, the routes, the hook and the control. Browser tests (`shopper-sign-in.spec.ts`, `shopper-caching.spec.ts`) run against a local fake Google server (`tests/e2e/helpers/fakeGoogleServer.mjs`, port 3101, started by `playwright.config.ts`). The fake keeps each test's identity and mode in a cookie-keyed session, so parallel tests never share settings. There is no test-login route or bypass in the app.

## Known gaps

- Shopper personal data needs account deletion and erasure tooling and a privacy notice before public launch (more so once checkout stores contact details).
- No shared rate limiter exists for sign-in start.
- Only Google is supported; email magic link and other providers are later slices.
