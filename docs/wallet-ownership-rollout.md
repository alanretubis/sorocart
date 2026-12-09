# Wallet ownership rollout runbook (template, not executed)

This is an unexecuted, target-specific template for rolling out [wallet ownership](wallet-authentication.md) (`feature/wallet-ownership`). **No target is approved yet.** Fill in every placeholder per target, review it with the owner, and obtain explicit approval for each target and each step that writes data. Nothing in this document authorizes a deployment, a schema change, a migration, a restart, Mainnet use or a merge. Authentication is Testnet-only in this increment.

## 1. Target record (non-secret identifiers only)

Fill in and review before anything else. Never write passwords, connection-string credentials, tokens, session cookies or seed phrases here.

| Item | Value |
| --- | --- |
| Target name / environment | `<name>` |
| Canonical browser origin (`NEXTAUTH_URL`) | `<https://host[:port]>` exact origin; HTTP only for loopback development |
| Stellar network | `testnet` (`NEXT_PUBLIC_STELLAR_NETWORK`, `STELLAR_NETWORK`); anything else is rejected by authentication |
| Database host / name (no credentials) | `<host>/<database>` |
| Deployed commit and branch | `<full sha>` / `<branch>` |
| Owner approval reference | `<where approval was recorded>` |
| Operator and rollback owner | `<people>` |

Checks: the origin is the exact origin users type, including port; request Host and forwarded headers never select it. Sessions are cookie-bound to that single origin (`HttpOnly`, same-origin, CSRF origin checks), so a proxy that changes the public origin needs `NEXTAUTH_URL` to match. `NEXTAUTH_SECRET` is not used by this module and no new signing secret is needed.

## 2. Backup and restore verification (before any schema step)

1. Take a full logical backup of the target database with the operator's approved tool and store it outside the repository. Record its location and checksum, not its contents.
2. Prove restorability: restore the backup into a **separate, disposable** database (never the target) and compare row counts for `User`, `Store`, `Product`, `ContactSubmission` and `NewsletterSubscription`.
3. Record the verification result. Without a verified restore, stop.

## 3. Schema review (additive, two tables)

The change adds exactly two models and touches no existing table:

- `WalletChallenge` (`id`, `publicKey`, `message`, `origin`, `network`, `browserHash`, `expiresAt`, `createdAt`; index on `expiresAt`)
- `WalletSession` (`tokenHash` primary key, `publicKey`, `expiresAt`, `createdAt`; index on `expiresAt`)

Review the proposed SQL before approval: only `CREATE TABLE` and `CREATE INDEX` for those two tables, no `DROP`, `ALTER` of existing tables or data rewrites. Generate it for review without applying it, for example `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script` run with the target connection supplied by the operator, or compare against the target's current schema. The repository does **not** use Prisma migration history (schemas are synchronized with `prisma db push`), so do not assume a `prisma/migrations` directory, `migrate deploy` or `migrate resolve` exists. Do not use `--accept-data-loss` or `--force-reset`.

## 4. How the application applies schema and client (Compose effects)

- The `app` image runs `npx prisma generate` at **build** time and `npx prisma db push --skip-generate` on **container start** (retrying until the database answers), then `npm run dev`. Starting or restarting Compose against a target database therefore **writes schema changes to it**. Treat any start of the stack against the target as the schema step, and only do it after sections 2 and 3 are approved.
- The generated client lives in the anonymous `node_modules` volume. After dependency or schema changes rebuild with `docker compose up --build -d -V app` so the client matches the schema; never run `docker compose down -v` (it deletes the database volume).
- Client generation alone does not synchronize a database, and a database sync alone does not refresh the client. Verify both are aligned before smoke tests (the `WalletChallenge` and `WalletSession` delegates must exist in the running build).
- Builds and `docker compose` changes need explicit approval for the target.

## 5. Smoke tests (Testnet identities only)

Use disposable Testnet wallets created for the check. Record pass/fail and the time, never keys or cookies.

For step 7, wait for the production app to register the service worker and for the worker to control the page. Register it manually if the test harness disables automatic registration. Once offline, verify that requests for private data fail and that Cache Storage contains only public assets and published storefront data. [PWA cache scope](infrastructure.md#pwa-and-offline-storefronts)

1. Anonymous: the landing page loads; a published store page and its public forms work for an existing published store; `/store/<key>/preview`, `GET /api/store/layout`, contact/newsletter counts and writes to the builder return the sign-in prompt or 401/403.
2. Owner A: connect and verify the wallet, reload (session restored), save a draft, preview it, publish, add a product, check counts.
3. Owner B: verify a second wallet; confirm B cannot read A's draft or counts, edit A's products or publish A's store, and that missing and foreign product ids look the same.
4. Identity switch: switching wallets clears the previous private draft and revokes prior authority.
5. Logout and expiry: logout revokes the session server-side (the old cookie reads as signed out); an expired session preserves edits and requires explicit re-verification and save.
6. Replay and origin: reusing a challenge fails; requests with a foreign `Origin` are refused.
7. Offline/cache: explicitly register the service worker, sign in, and load a private draft. After logout, go offline and fetch `/api/store/layout`, `/api/store/layout/`, `/api/store/layout//`, the corresponding `contact` and `newsletter` paths, `/api/auth/session/`, and the preview URL with and without a trailing slash. Check that none of these requests return private data. Inspect Cache Storage for private API, auth, and preview entries. When upgrading to Serwist, verify that activation removes private entries from the legacy cache and preserves public entries. [Wallet authentication](wallet-authentication.md)

## 6. Rollback and data preservation

- Application rollback: redeploy the previous commit. Leaving the two additive tables in place is safe for the previous version (it ignores them) and preserves all merchant data; prefer that.
- Do not drop `WalletChallenge` or `WalletSession` unless the owner approves it; dropping them only signs everyone out and removes no merchant data.
- Data restore (last resort): restore from the verified backup of section 2 into the target only with explicit owner approval, understanding that writes since the backup are lost.
- After any rollback, repeat the anonymous and owner smoke checks relevant to the restored version.
- Do not run `db push --accept-data-loss`, `migrate reset` or `down -v` against the target.

## 7. Sign-off

Record the outcomes of sections 2 to 5, the final commit, and who approved each step. Leave this runbook unexecuted until a target and approvals exist.
