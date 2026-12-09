# Shopper Sign-in (Google) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A shopper can sign in with Google on a published store, stay signed in across reloads, and sign out. Accounts are separate per store. This is slice 1 of 3; the cart and orders build on it.

**Architecture:** OAuth authorization-code flow with PKCE, `state` and `nonce`, through one fixed SoroCart callback route. Opaque shopper sessions (SHA-256 hash stored, HttpOnly cookie) mirror the existing owner `WalletSession` module but live in their own tables and cookie. Browser tests run against a local fake Google server wired through env-configurable endpoint URLs that are ignored in production.

**Tech Stack:** Next.js 14 App Router route handlers, Prisma/Postgres, Jest, Playwright. No new dependencies.

**Spec:** `docs/superpowers/archive/specs/2026-11-17-shopper-sign-in-cart-orders-design.md` (sections "Shopper sign-in (Google)", "Data model", "Privacy and caching", "Testing"). Branch for this slice: `feature/shopper-sign-in`, off `origin/develop`.

## Global Constraints

- No new dependencies; validate the Google ID token claims directly from the token-endpoint response (OIDC Core 3.1.3.7), no JWT library.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` come from environment only; never commit them. Add placeholders to `.env.example` only.
- Endpoint overrides (`GOOGLE_AUTH_URL`, `GOOGLE_TOKEN_URL`, `GOOGLE_ISSUER`) are honoured only when `NODE_ENV !== 'production'`.
- Shopper cookies are separate from owner cookies; a shopper session never grants owner access and vice versa.
- Every shopper API response is `Cache-Control: private, no-store` (use `apiRoute`); state-changing POSTs call `requireOrigin`; bodies bounded with `readJson(request, 2048)`.
- Shopper name, email and Google id never appear in URLs, logs or error messages.
- Testnet/minimal-expense rules from `AGENTS.md` apply. Builds, DB schema pushes to any database other than `sorocart_test`, merges and pushes need the owner's specific authorization. A change to what a user sees adds a browser test; `npm run test:ui` passes before each commit (pre-commit hook; never bypass).

## Review Focus

- Callback with a `state` that was never issued, already used, or expired: rejected, no session, no account row.
- Callback arriving in a different browser than the one that started sign-in (cookie binding missing/mismatched): rejected.
- ID token with wrong `aud`, wrong `iss`, wrong `nonce`, expired `exp`, `email_verified` false or missing, or missing `sub`: rejected.
- `return` path that is an absolute URL, protocol-relative (`//evil.com`), backslash, `..`, or a different store: falls back to the store home.
- Same Google user on store A and store B: two separate accounts; a session for A reports "signed out" when asked about B.
- User denies consent (`error=access_denied`) or Google is unreachable/slow: shopper lands back on the store with a plain message, nothing stored.
- Unpublished or unknown store: sign-in refuses to start.
- Google display name containing HTML or 10,000 characters: rendered as plain text, truncated to 100 chars.

---

## File Structure

| File | Responsibility |
|---|---|
| `prisma/schema.prisma` (modify) | `ShopperAccount`, `ShopperSession`, `OAuthState` models |
| `src/lib/shopper/googleConfig.ts` (create) | env config, redirect URI, prod-only endpoint rule |
| `src/lib/shopper/returnPath.ts` (create) | `safeReturnPath` |
| `src/lib/shopper/idToken.ts` (create) | `pkceChallenge`, `validateGoogleClaims` |
| `src/lib/shopper/shopperSession.ts` (create) | shopper session create/read/delete, cookies |
| `src/lib/shopper/googleSignIn.ts` (create) | `startGoogleSignIn`, `completeGoogleSignIn` (the flow) |
| `src/lib/auth/session.ts` (modify) | cookie kinds `'shopper'` and `'oauth'`, `sameSite` option |
| `src/app/api/shopper/auth/google/start/route.ts`, `.../callback/route.ts` (create) | HTTP edges for the flow |
| `src/app/api/shopper/session/route.ts`, `src/app/api/shopper/logout/route.ts` (create) | status and sign-out |
| `src/hooks/useShopper.ts` (create) | client state for the signed-in shopper |
| `src/components/storefront/ShopperSignIn.tsx` (create) | sign-in/out control, mounted in `StorefrontView` |
| `tests/e2e/helpers/fakeGoogleServer.mjs`, `tests/e2e/helpers/fakeGoogle.ts` (create) | fake Google + test control |
| `playwright.config.ts`, `next.config.js`, `.env.example` (modify) | wiring |
| `docs/shopper-authentication.md` (create) | operator and design notes |

---

### Task 1: Schema and test database

**Files:**
- Modify: `prisma/schema.prisma`, `tests/e2e/helpers/db.ts`
- Test: `tests/e2e/helpers/db.ts` consumers (existing `fixtures.spec.ts` leak checks)

**Interfaces:**
- Produces Prisma models: `ShopperAccount { id, storeId, googleSub String?, email, name String?, createdAt, updatedAt }` with `@@unique([storeId, googleSub])` and `@@unique([storeId, email])`; `ShopperSession { tokenHash @id, accountId, expiresAt, createdAt }` with relation to account (`onDelete: Cascade`) and `@@index([expiresAt])`; `OAuthState { id, storeId, stateHash @unique, nonce, codeVerifier, returnPath, browserHash, expiresAt, createdAt }` with `@@index([expiresAt])`. `Store` gains `shopperAccounts ShopperAccount[]`.

- [ ] **Step 1:** Add the three models and the `Store` back-relation to `schema.prisma` as specified above.
- [ ] **Step 2:** In `deleteOwner` (`tests/e2e/helpers/db.ts`), delete this owner's `shopperSession`, `shopperAccount` and `oAuthState` rows before the store (the account relation restricts store deletes); include `shopperAccount` rows in `ownerRowCount`.
- [ ] **Step 3:** Run `npx prisma generate`, then `bash scripts/test-db.sh` (only the guarded `sorocart_test` database). Expected: "Your database is now in sync".
- [ ] **Step 4:** Run `npx playwright test fixtures --project=desktop` (needs the `sorocart-app-1` container stopped). Expected: owner-cleanup tests pass.
- [ ] **Step 5:** Commit `feat: add shopper account, session and OAuth state tables`.

Do **not** push the schema to the development database; ask the owner first (see Task 9).

### Task 2: Pure helpers (config, return path, ID-token claims)

**Files:**
- Create: `src/lib/shopper/googleConfig.ts`, `src/lib/shopper/returnPath.ts`, `src/lib/shopper/idToken.ts`
- Test: `src/lib/shopper/__tests__/helpers.test.ts`

**Interfaces:**
- Produces:
  - `googleConfig(): { clientId: string; clientSecret: string; authUrl: string; tokenUrl: string; issuers: string[]; redirectUri: string }`. Throws `ApiError(503, "Shopper sign-in isn't set up for this site.")` when id or secret is missing. Defaults: Google's auth and token URLs and issuers `['https://accounts.google.com', 'accounts.google.com']`; env overrides only when `NODE_ENV !== 'production'`. `redirectUri` is `${appOrigin()}/api/shopper/auth/google/callback`.
  - `safeReturnPath(input: unknown, publicKey: string): string` returns the input only if it equals `/store/{publicKey}` or continues with `/` plus segments of `[A-Za-z0-9._~-]` (no `//`, `..`, backslash, query, fragment; max 200 chars); else `/store/{publicKey}`.
  - `pkceChallenge(verifier: string): string` (base64url SHA-256).
  - `validateGoogleClaims(claims: unknown, expected: { audience: string; issuers: string[]; nonce: string; now?: Date }): { sub: string; email: string; name: string | null }` throwing `ApiError(400, 'Google sign-in failed')` on any violation.

- [ ] **Step 1: Write failing tests** named: `safeReturnPath keeps same-store paths`, `safeReturnPath rejects absolute, protocol-relative, backslash, dotdot, other-store and over-length input`, `pkceChallenge matches the RFC 7636 example` (verifier `dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk` → `E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM`), `validateGoogleClaims accepts a good token and trims/truncates the name to 100 chars`, and one test per rejection: wrong aud (string and array forms), wrong iss, wrong nonce, expired, `email_verified` not exactly `true`, missing/empty/over-255 `sub`, invalid or over-254 email. `googleConfig` tests: missing secret throws 503; `GOOGLE_AUTH_URL` is ignored when `NODE_ENV=production` and used otherwise.
- [ ] **Step 2:** Run `npx jest src/lib/shopper`; expected FAIL (modules missing).
- [ ] **Step 3:** Implement the three modules to the signatures above.
- [ ] **Step 4:** Re-run; expected PASS. Commit `feat: add Google sign-in config, return-path and claim helpers`.

### Task 3: Shopper session module

**Files:**
- Modify: `src/lib/auth/session.ts` (extend `cookieName`/`readCookie` kind union with `'shopper' | 'oauth'`; give `setAuthCookie` an optional `sameSite: 'strict' | 'lax'` param defaulting to `'strict'`)
- Create: `src/lib/shopper/shopperSession.ts`
- Test: `src/lib/shopper/__tests__/shopperSession.test.ts`

**Interfaces:**
- Consumes: `tokenHash`, `randomToken`, `setAuthCookie`, `readCookie` from `@/lib/auth/session`.
- Produces: `SHOPPER_SESSION_SECONDS = 30 * 24 * 60 * 60`; `createShopperSession(accountId: string): Promise<{ token: string; expiresAt: Date }>`; `getShopperSession(request: Request): Promise<{ accountId: string; account: { id: string; storeId: string; email: string; name: string | null } } | null>`; `deleteShopperSession(request: Request): Promise<void>`. Expired rows are never returned.

- [ ] **Step 1:** Write failing tests (mock prisma as in `walletChallenge.test.ts`): created session stores only the token's SHA-256; `getShopperSession` returns the account for a valid cookie, `null` for missing, malformed, unknown, or expired; the owner cookie name is unaffected; `deleteShopperSession` removes the row.
- [ ] **Step 2:** Run `npx jest src/lib/shopper/__tests__/shopperSession.test.ts`; expected FAIL.
- [ ] **Step 3:** Implement; shopper cookies are `SameSite=Lax` (the OAuth return is a top-level navigation).
- [ ] **Step 4:** Re-run plus `npx jest src/lib/auth`; expected PASS (owner auth unchanged). Commit `feat: add shopper session module`.

### Task 4: Sign-in flow and API routes

**Files:**
- Create: `src/lib/shopper/googleSignIn.ts`, the four route files under `src/app/api/shopper/`
- Test: `src/lib/shopper/__tests__/googleSignIn.test.ts`, `src/app/api/shopper/__tests__/routes.test.ts`

**Interfaces:**
- Consumes: Task 2 helpers, Task 3 session functions, `requireOrigin`, `apiRoute`, `readJson`.
- Produces:
  - `startGoogleSignIn(publicKey: unknown, returnPath: unknown): Promise<{ authorizeUrl: string; browserToken: string }>`. Requires an existing store with `publishedAt` set (else `ApiError(404, 'Store not found')`). Creates an `OAuthState` (stores hashes of the state value and browser token, the nonce, PKCE verifier, validated return path, 10-minute expiry) after deleting up to 100 expired rows. `authorizeUrl` carries `client_id`, `redirect_uri`, `response_type=code`, `scope=openid email profile`, `state`, `nonce`, `code_challenge`, `code_challenge_method=S256`.
  - `completeGoogleSignIn(params: { code: string | null; state: string | null; error: string | null }, browserToken: string | null): Promise<{ sessionToken: string; expiresAt: Date; returnPath: string; publicKey: string }>`. The `OAuthState` row is consumed (deleted) before any network call, so a replay finds nothing. Exchanges the code at the token URL (form body, `AbortSignal.timeout(10000)`), validates claims, then finds the account by `(storeId, googleSub)`, else by `(storeId, email)` and attaches the sub, else creates it; creates a session. Any failure throws `ApiError(400, 'Google sign-in failed')`; the cause is not echoed.
  - `POST /api/shopper/auth/google/start` body `{ store, returnPath? }` → `{ authorizeUrl }` and sets the `oauth` cookie (Lax, 10 min).
  - `GET /api/shopper/auth/google/callback` → 302 to the return path (success) or to `/store/{publicKey}?signin=failed` (any failure, including `error=access_denied`); on failure with no resolvable store, 302 to `/`. Sets the shopper cookie on success; always clears the `oauth` cookie.
  - `GET /api/shopper/session?store={publicKey}` → `{ account: { name, email } | null }`; `null` when the session's account belongs to another store.
  - `POST /api/shopper/logout` → `{ success: true }`, deletes the session, clears the cookie.

- [ ] **Step 1: Write failing tests** (prisma mocked; global `fetch` mocked for the token exchange). Names: `start refuses an unpublished or unknown store`, `start stores only hashes and a validated return path`, `callback signs in a new shopper and creates one account`, `callback signs in the same Google user again without a second account`, `callback links an existing email-only account`, `the same Google user on two stores gets two accounts`, `callback rejects an unknown, replayed or expired state`, `callback rejects a missing or different browser cookie`, `callback rejects bad claims (aud, iss, nonce, exp, unverified email)`, `access_denied redirects to the store with signin=failed and stores nothing`, `token endpoint timeout or non-200 redirects with signin=failed`, `session reports signed-out for another store's account`, `logout deletes the session`, `start and logout reject a foreign Origin`, `responses are private, no-store`.
- [ ] **Step 2:** Run `npx jest src/lib/shopper src/app/api/shopper`; expected FAIL.
- [ ] **Step 3:** Implement `googleSignIn.ts` and the routes. Use `crypto.timingSafeEqual` for hash comparisons where values are compared directly.
- [ ] **Step 4:** Run the same command plus `npx tsc --noEmit`; expected PASS. Commit `feat: add Google sign-in flow and shopper session routes`.

### Task 5: Fake Google server and e2e wiring

**Files:**
- Create: `tests/e2e/helpers/fakeGoogleServer.mjs`, `tests/e2e/helpers/fakeGoogle.ts`
- Modify: `playwright.config.ts`, `.env.example`
- Test: `tests/e2e/shopper-fake-google.spec.ts` (smoke for the fake itself)

**Interfaces:**
- Produces `fakeGoogle.setIdentity(identity: { sub: string; email: string; name?: string; emailVerified?: boolean }): Promise<void>` and `fakeGoogle.setMode(mode: 'normal' | 'deny' | 'slow-token'): Promise<void>` (POSTs to the fake's `/__identity` and `/__mode` control endpoints on port 3101). The fake serves `GET /authorize` (stores `nonce` by a generated code, then 302s to `redirect_uri` with `code` and `state`, or `error=access_denied` in deny mode) and `POST /token` (returns `{ id_token }`, an unsigned three-part token whose payload has `iss`, `aud` = the posted `client_id`, `sub`, `email`, `email_verified`, `name`, `nonce`, `exp`). It checks the posted `code_verifier` against the stored challenge so PKCE is exercised.
- Playwright `webServer` becomes an array: the fake (`node tests/e2e/helpers/fakeGoogleServer.mjs`, port 3101, `reuseExistingServer` off) plus the existing app server, whose `env` gains `GOOGLE_CLIENT_ID=test-client`, `GOOGLE_CLIENT_SECRET=test-secret`, `GOOGLE_AUTH_URL=http://localhost:3101/authorize`, `GOOGLE_TOKEN_URL=http://localhost:3101/token`, `GOOGLE_ISSUER=http://localhost:3101`.

- [ ] **Step 1:** Write `shopper-fake-google.spec.ts` with `the fake issues a code and a token whose claims follow setIdentity` and `deny mode redirects with access_denied` (plain HTTP calls with `request`, no app).
- [ ] **Step 2:** Run `npx playwright test shopper-fake-google --project=desktop`; expected FAIL.
- [ ] **Step 3:** Implement the fake and `fakeGoogle.ts`; update the config and `.env.example` (placeholders only, no real values).
- [ ] **Step 4:** Re-run; expected PASS. Commit `test: add a fake Google server for shopper sign-in tests`.

### Task 6: Client hook and sign-in control

**Files:**
- Create: `src/hooks/useShopper.ts`, `src/components/storefront/ShopperSignIn.tsx`
- Modify: `src/components/storefront/StorefrontView.tsx` (render `<ShopperSignIn publicKey={publicKey} />` top-right above the page content when `preview` is false)
- Test: `src/hooks/__tests__/useShopper.test.tsx`, `src/components/storefront/__tests__/ShopperSignIn.test.tsx`, plus the existing `StorefrontView.test.tsx` updated

**Interfaces:**
- Produces `useShopper(publicKey: string): { status: 'loading' | 'signedOut' | 'signedIn'; account: { name: string | null; email: string } | null; signIn: () => Promise<void>; signOut: () => Promise<void>; error: string | null }`. `signIn` POSTs `/api/shopper/auth/google/start` with `{ store: publicKey, returnPath: window.location.pathname }` and navigates to the returned `authorizeUrl`. It treats a `?signin=failed` query as `error` and removes the parameter from the address.
- `ShopperSignIn` renders: while loading nothing; signed out a "Sign in with Google" button; signed in `Signed in as {name ?? email}` and a "Sign out" button; errors in a `role="alert"` ("Google sign-in didn't work. Please try again."). All text is rendered as text, never HTML.

- [ ] **Step 1:** Write failing tests: `useShopper` reads the session on mount; `signIn` posts then navigates (mock `window.location.assign`); `signOut` posts and returns to signed out; `?signin=failed` sets the error and cleans the address; component shows each state; a name of `<b>x</b>` renders literally; `StorefrontView` shows the control on the public page but not when `preview` is true.
- [ ] **Step 2:** Run `npx jest src/hooks/__tests__/useShopper.test.tsx src/components/storefront`; expected FAIL.
- [ ] **Step 3:** Implement; use the existing shadcn `Button`.
- [ ] **Step 4:** Re-run plus `npx tsc --noEmit`; expected PASS. Commit `feat: add shopper sign-in control to the storefront`.

### Task 7: Browser tests for the real flow

**Files:**
- Create: `tests/e2e/shopper-sign-in.spec.ts`
- Modify: `tests/e2e/helpers/db.ts` if a `shopperAccountCount(publicKey)` helper is needed

**Interfaces:** Consumes `fakeGoogle` (Task 5), the `owner` fixture, `StoreApi.saveDraft`/`publish`.

- [ ] **Step 1: Write the specs** (each runs in the desktop and mobile projects): `a shopper signs in with Google, stays signed in after a reload, and signs out`; `the same Google user on another store is a separate account and shows signed out there`; `denying consent returns to the store with a clear message and creates no account`; `a slow or failing Google leaves the shopper signed out with a message`; `an unpublished store cannot start sign-in`; `the sign-in control has no accessibility violations and does not overflow at phone width` (axe, light and dark, using the existing helpers); `a display name with markup renders as text`; `the owner preview does not show the shopper sign-in`.
- [ ] **Step 2:** Run `npx playwright test shopper-sign-in`; expected FAIL before the work above is complete, PASS after.
- [ ] **Step 3:** Fix any real defects found in the code from Tasks 2–6; do not weaken assertions.
- [ ] **Step 4:** Commit `test: browser tests for shopper sign-in`.

### Task 8: Caching rules for the new private routes

**Files:**
- Modify: `next.config.js` (add `/api/shopper/:path*` to the `no-store` header sources; extend the service worker `NetworkOnly` matcher so `/api/shopper/*` is never cached under any normalized spelling)
- Test: extend the existing service-worker browser coverage (see `docs/wallet-authentication.md`, "Access and caching") with a `shopper API responses are never cached` case.

- [ ] **Step 1:** Add the failing browser test following the existing service-worker spec's pattern.
- [ ] **Step 2:** Run it; expected FAIL.
- [ ] **Step 3:** Update `next.config.js`.
- [ ] **Step 4:** Re-run; expected PASS. Commit `fix: keep shopper sign-in routes out of caches`.

### Task 9: Docs, full gate, handoff

**Files:**
- Create: `docs/shopper-authentication.md`
- Modify: `docs/git-strategy.md` (mark `feature/shopper-sign-in` built), `docs/testing.md` (fake Google server, new specs)

- [ ] **Step 1:** Write `docs/shopper-authentication.md`: the flow, the fixed callback address, cookie names and lifetimes, per-store accounts, required env vars and how to create the Google OAuth client (redirect URI `{origin}/api/shopper/auth/google/callback`, consent screen), the production-only endpoint rule, and the owner-authorized schema step below.
- [ ] **Step 2:** With `sorocart-app-1` stopped and the Postgres container running, run `npm run test:ui`. Expected: tsc, unit tests and all browser tests pass. (This builds; it needs the owner's approval for each commit as `AGENTS.md` requires.)
- [ ] **Step 3:** Before using this branch on the development database, ask the owner to authorize `npx prisma db push` there; do not run it unasked.
- [ ] **Step 4:** Push, open the PR and merge only on the owner's instruction.

---

## Self-review

- **Spec coverage:** Google sign-in with PKCE/state/nonce (Tasks 2, 4); fixed callback and validated return path (2, 4); per-store accounts and email linking (1, 4, 7); separate shopper session and cookie (3); privacy and caching (4, 8); fake Google with no production bypass (2, 5); data model slice for this phase (1). Cart, orders, decimal amounts and the Orders page belong to slices 2 and 3 and are intentionally absent.
- **Type consistency:** `validateGoogleClaims` output feeds `completeGoogleSignIn`; `getShopperSession` is the only reader of shopper cookies; the account fields used by `useShopper` (`name`, `email`) match the session route's response.
- **Proportion:** signatures, test names and values only; bodies are left to the implementer.
