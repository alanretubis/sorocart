# Deployment Workflow: SoroCart

## Internal Testnet deployment for storefront settings

The Store Identity, shared footer, Hero slides, and catalog controls are merged into `develop` (`feature/storefront-completion`, PR #88). The full Docker UI check passed with 2,486 Jest tests and 748 Playwright tests passing, plus the suite's configured skips. They are ready for internal release acceptance.

### Choose the release revision

1. Record the candidate commit SHA and confirm it includes the Next.js and Serwist PWA changes the storefront work is based on. The locally tested changes need to be committed before there is a reproducible deployment revision. Run the full UI check using the Playwright container and keep the pre-commit hook enabled. [Testing commands](testing.md#owners-local-docker-stack-sorocart-local)
2. For shared Testnet staging, the deploy source is `develop` after the required CI checks and peer approval. An authorized private acceptance preview can use the recorded feature commit and its dependencies while review is pending. Record the prior staging image reference and confirm the preview is restricted to the test group. [Branch and deployment rules](git-strategy.md)
3. Use a dedicated PostgreSQL database, a dedicated HTTPS hostname, and test wallets and store data. Keep the Phase 6 public deployment gate in effect. [Wallet ownership rollout](wallet-authentication.md)

### Choose a hosting option

| Option | App and database | Test deployment considerations |
|---|---|---|
| [A. Docker host](#option-a-docker-host) | Production container and a dedicated PostgreSQL database | Uses a host you control, with tester access enforced at the HTTPS proxy. |
| [B. Railway](#option-b-railway) | Docker service and Railway PostgreSQL | $5 monthly Free credit shared by services and Railway Buckets. 0.5 GB RAM per service and a 0.5 GB database volume on Free. Idle services can sleep. [Railway credit announcement](https://railway.com/changelog/2026-12-04-free-plan-5-dollars), [Railway Free limits](https://docs.railway.com/pricing/free-plan) |
| [C. Vercel](#option-c-vercel) | Native Next.js deployment and external PostgreSQL, such as Neon | Hobby is limited to personal or non-commercial use. Verify that every tester can access the protected Preview. [Vercel terms](https://vercel.com/legal/terms), [Deployment Protection](https://vercel.com/docs/deployment-protection), [Neon pricing](https://neon.com/pricing) |
| [D. Render](#option-d-render) | Docker web service and Render PostgreSQL | Free web services spin down after 15 minutes idle. Free Render PostgreSQL expires after 30 days. [Render Free limits](https://render.com/docs/free) |

Every option uses the same [staging variables and database check](#staging-variables-and-database-check) and [acceptance checklist](#accept-the-release). Pick [object storage](#object-storage-for-the-media-phase) separately when the Media phase is ready.

### Production Dockerfile for staging

Use `Dockerfile.production`: it builds and runs the production app and never changes the database. The default `Dockerfile` is for development only (it starts Next.js in development mode and updates the schema at startup). Build arguments, the health check and the proxy rule: [operations](operations.md#production-image).

### Staging variables and database check

Set the following in the platform's runtime secret store or in a restricted env file outside the checkout. Replace the example HTTPS origin with the single address testers will use.

| Variable | Staging value |
|---|---|
| `DATABASE_URL` | Connection URL for the dedicated staging PostgreSQL database, reachable from the app container. |
| `NEXTAUTH_URL` | Exact external origin, for example `https://staging.example.com`, with the browser-facing scheme, host, and port. |
| `STELLAR_NETWORK`, `NEXT_PUBLIC_STELLAR_NETWORK` | `testnet`. The public value is also set at build time above. |
| `STELLAR_HORIZON_URL` | `https://horizon-testnet.stellar.org` for Testnet verification. |
| `GAIAN_QR_PREVIEW` | Leave unset. The QR preview is loopback-only and outside this acceptance run. |

Staging OAuth and email credentials are needed only if shopper or owner sign-in by Google or emailed code is included in the test run. Register the exact staging origin plus `/api/shopper/auth/google/callback` and `/api/auth/google/callback` for Google. The email settings (`RESEND_API_KEY`, `SHOPPER_EMAIL_FROM`) also serve owners and platform admins. Use staging-specific credentials and inboxes. [Shopper authentication](shopper-authentication.md)

Compare the schema from a runtime that has the candidate's generated Prisma client and can reach the staging database. Use a direct connection for this operator check when the provider offers both direct and pooled URLs. The storefront changes use the existing layout JSON and require no new tables. `migrate diff` exits `0` for a match, `2` for a difference, and `1` for an error. A new, empty staging database needs a separately authorized first-time schema setup. After confirming that the destination is empty and dedicated to staging, run `node_modules/.bin/prisma db push --skip-generate` once against it and repeat the read-only check. For an existing database with differences, review the changes and back up the database before an authorized schema update.

```bash
node_modules/.bin/prisma migrate diff \
  --from-schema-datasource prisma/schema.prisma \
  --to-schema-datamodel prisma/schema.prisma --exit-code
```

### Option A. Docker host

1. Provision a dedicated PostgreSQL database reachable from the Docker host's containers. Configure a staging-only HTTPS hostname and configure the proxy to require tester access. Set `STAGING_ENV_FILE` to the absolute path of your restricted env file. Set `STAGING_DOCKERFILE` to the path to the staging Dockerfile example if it is outside the checkout.
2. From the recorded checkout, build the image, validate the schema, and start the container. If PostgreSQL is on a private Docker network, pass the same `--network` to each `docker run` invocation.

```bash
STAGING_SHA=$(git rev-parse --verify HEAD)
STAGING_IMAGE="sorocart-staging:${STAGING_SHA}"
docker build --tag "$STAGING_IMAGE" --file "${STAGING_DOCKERFILE:-Dockerfile.production}" .

docker run --rm --env-file "${STAGING_ENV_FILE:?Set the staging env file path}" \
  "$STAGING_IMAGE" node_modules/.bin/prisma migrate diff \
  --from-schema-datasource prisma/schema.prisma \
  --to-schema-datamodel prisma/schema.prisma --exit-code && \
  docker run -d --name sorocart-staging-candidate \
    --env-file "$STAGING_ENV_FILE" --publish 127.0.0.1:3001:3000 "$STAGING_IMAGE"
```

3. Route the test hostname to `127.0.0.1:3001`. Preserve the external host, HTTPS scheme, and browser's `Origin` header. Honor `private, no-store` responses. Confirm owner sign-in (wallet, emailed code and Google, where configured) and run the shared acceptance checks.

### Option B. Railway

1. Create a staging project and add **PostgreSQL**. In the app service's Variables, set `DATABASE_URL=${{Postgres.DATABASE_URL}}`, substituting the exact database service name. Keep PostgreSQL on the private network. [Railway PostgreSQL](https://docs.railway.com/databases/postgresql)
2. Connect the approved GitHub branch to the app service. Set `RAILWAY_DOCKERFILE_PATH=Dockerfile.production` and add the shared staging variables. Point the HTTPS domain to port `3000`. Set `NEXTAUTH_URL` to that same exact origin. [Custom Dockerfile path](https://docs.railway.com/builds/dockerfiles), [Domain target ports](https://docs.railway.com/networking/domains/working-with-domains)
3. Paste the read-only Prisma command into **Pre-deploy Command**. It runs inside Railway's private network with the app variables and stops deployment on failure. If the database is empty and first-time provisioning is authorized, run the one-time setup from a runtime in the same private network, then use the read-only pre-deploy check for ongoing deployments. [Railway pre-deploy command](https://docs.railway.com/deployments/pre-deploy-command)
4. Verify that a tester can open the endpoint and an unauthenticated visitor outside the test group is denied before sharing the URL. A generated Railway domain is public. If the available access controls cannot restrict it, use the Docker host option for private acceptance. Record the deployed SHA and check usage after the first test session. [Railway domains](https://docs.railway.com/networking/domains/working-with-domains), [Railway edge rules](https://docs.railway.com/networking/edge-rules)

### Option C. Vercel

1. Create a separate staging PostgreSQL database, for example a Neon database. Use its TLS-enabled pooled URL for the app where available, and run the schema check from an operator container with the direct URL. Keep both URLs in secret storage. [Neon connection settings](https://neon.com/docs/connect/connect-from-any-app)
2. Import the GitHub repository using the **Next.js** preset, the repository root, and **Node.js 22**. Use `npm ci` for install. The repository's `vercel.json` generates Prisma Client before `npm run build`. For a revision without that config, set **Build Command** to `node_modules/.bin/prisma generate && npm run build`. This fixes the Prisma Client initialization error during `Collecting page data` and works with cached dependencies. Keep the Next.js output configuration at its default. [Vercel build settings](https://vercel.com/docs/builds/configure-a-build), [Prisma build configuration](https://www.prisma.io/docs/orm/v6/prisma-client/deployment/serverless/deploy-to-vercel#updating-prisma-client-during-vercel-builds)
3. Deploy the approved branch to **Preview**. Scope staging variables to that Preview branch and set `NEXTAUTH_URL` to the stable branch Preview URL the testers will open. Use the same URL for wallet verification and any OAuth callback registration. Redeploy after setting the variables. [Vercel environment variables](https://vercel.com/docs/environment-variables), [Preview URLs](https://vercel.com/docs/deployments/environments)
4. Enable Vercel Authentication with Standard Protection and verify tester access before distributing the URL. On Hobby, the production domain remains publicly accessible. Use the protected Preview URL and verify owner sign-in, `/manifest.json`, and `/sw.js` there. [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection)

### Option D. Render

1. Create a **Postgres** instance and **Web Service** in the same region. For the app's `DATABASE_URL`, use the database's **Internal Database URL**. Run the read-only schema check before deployment. On Free, use the external database URL from an operator container with the operator IP temporarily allowed on the database. Remove that allowance after checking. Paid web services can run the same check as a pre-deploy command. [Render private networking](https://render.com/docs/private-network), [Database inbound IP rules](https://render.com/docs/inbound-ip-rules), [Render pre-deploy commands](https://render.com/docs/deploys)
2. Connect the approved GitHub branch. Select **Docker** and set **Dockerfile Path** to `./Dockerfile.production`. Keep its `CMD` and set `PORT=3000` so the service and container agree. Set the remaining staging variables, including `NEXTAUTH_URL` for the exact HTTPS hostname. [Docker on Render](https://render.com/docs/docker), [Render Web Services](https://render.com/docs/web-services)
3. Configure and confirm tester-only access before sharing the URL. Render's built-in web service IP restrictions require Scale or Enterprise. Use the Docker host option if your Render plan or approved gateway cannot enforce the restriction. Run the shared checks after the first cold start. [Render inbound IP rules](https://render.com/docs/inbound-ip-rules)
4. For Free PostgreSQL, record the expiry date and export any test data you need before day 30. Use a database whose lifetime covers the testing window if testing will continue beyond that date. [Render Free PostgreSQL limits](https://render.com/docs/free#free-postgres)

### Accept the release

Use a disposable store with Home and a second page, two categories, an in-stock sale item, an out-of-stock sale item, and a regular-price item. Record desktop and mobile results against the commit SHA.

If wallet verification returns `Request origin is not allowed`, compare `NEXTAUTH_URL`, the address in the browser, and the origin the app receives. Confirm the HTTPS proxy preserves the origin, then repeat sign-in and save.

| Check | Expected result |
|---|---|
| HTTPS, wallet and service worker | The app, `/manifest.json`, and `/sw.js` return HTTP 200 over the staging origin. A Testnet owner can verify a wallet and save. The service worker registers in a fresh browser profile. |
| Identity and draft visibility | Edit store identity, add a shared footer in **Store settings → Storefront**, and add a second Hero slide. The verified owner can preview the saved draft. An anonymous browser sees the previous published content and cannot open the owner preview. |
| Publish and navigation | Publish from the builder. The new footer appears on Home and the second page. Verify its links and Back to top control. Next and Previous cycle through the configured slides. |
| Catalog controls | With **Header with search**, enable category links and publish. Open a category, combine **In stock only** and **On sale only**, and verify that **Newest** orders a result set with multiple matching products. |
| Offline boundary | Visit a published storefront online, then go offline and revisit it. The previously visited public content is available. The owner preview and checkout stay unavailable offline. |

On December 9, 2026, the production HTTPS origin served the manifest with both install icon sizes and `/sw.js`. A fresh Chromium profile was controlled by the worker and could open the offline shell. The owner confirmed successful wallet connection after the production database setup. Published-store cache and draft privacy were exercised separately with disposable local test data.

### Roll back the app

| Host | Rollback action |
|---|---|
| Docker host | Return the proxy to the previous healthy container or start the previous known-good image with the staging runtime configuration. |
| Railway | In **Service → Deployments**, choose **Rollback** on the previous healthy deployment. Railway restores the previous image and custom variables. Confirm that the restored variables still point to staging. [Railway rollback](https://docs.railway.com/deployments/deployment-actions#rollback) |
| Vercel Preview | Redeploy the previous known-good SHA on the selected staging Preview branch. Vercel Instant Rollback applies to deployments previously aliased to production. [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback) |
| Render | In the web service's **Events**, roll back to a previous healthy deployment or deploy the known-good commit. Free rollback is limited to the two most recent previous deploys. [Render deployments](https://render.com/docs/deploys), [Render Free limits](https://render.com/docs/free) |

Keep PostgreSQL and its data in place. If testers published changes that need undoing, restore the desired content in the owner editor and publish it separately. Repeat sign-in and storefront checks after rollback, and verify that the service worker updates on the staging origin.

### Object storage for the Media phase

The app uploads pictures to Cloudflare R2 with the `R2_*` settings (PR #95). **To set that up, follow [uploads](uploads.md#setup), not this section.** The rest of this section is an earlier proposal for switchable storage providers. It is not merged, and the app does not read its settings.

Store file bytes in object storage and store ownership, object keys, and metadata in PostgreSQL. Use a separate private bucket for staging.

#### Provider selection and switching

The proposed flow (`feature/portable-media-library`, not merged) uses server-side `MEDIA_STORAGE_LOCATIONS` and `MEDIA_STORAGE_DEFAULT` settings. The locations value is a JSON object keyed by a stable location name. Each entry has `endpoint`, `region`, `bucket`, `accessKeyId`, `secretAccessKey`, and optional `forcePathStyle`. The default value is the name of the location for new uploads. Keep credentials in the environment’s secret store. Railway Buckets and Cloudflare R2 use the same S3 adapter. The app resolves each asset by its stable ID, storage location, and object key. Store layouts save that asset URL so moving an object preserves draft and published image links.

The Image and Hero editors send JPEG, PNG, or WebP files up to 2 MB to the SoroCart app for validation. The app writes the file to the selected bucket and serves previews and published images through short-lived signed GET URLs. Browser uploads use the app origin, so these uploads need no bucket CORS configuration. Configure and approve the `MediaAsset` database schema before enabling uploads on a deployed environment.

1. Add the destination bucket under a new location name and validate upload and download there. Set `MEDIA_STORAGE_DEFAULT` to that name and apply the environment change while keeping the source configuration available.
2. Copy existing objects under their original keys and retain their content type and cache metadata. Verify each copy against the source before updating its `MediaAsset.storageLocation` record. Test both owner-only and published asset URLs, including links stored in previously published layouts. Scope each update to the reviewed asset and its previous location.
3. Keep the source available through verification and rollback. To roll back, set the previous location as the default for new uploads and point affected assets back to their verified source copies. Existing assets written only to the new location remain readable there.

#### Storage option 1. Railway Bucket

1. In the Railway staging project canvas, choose **Create → Bucket**, select a region, and choose a staging name. On Free, usage of up to 10 GB-month is billed at $0.015 per GB-month against the shared credit. S3 operations and bucket egress are included. Bucket access pauses if the Railway credit is used up. [Railway Bucket setup](https://docs.railway.com/storage-buckets), [Bucket billing](https://docs.railway.com/storage-buckets/billing)
2. Open the bucket's **Credentials** tab. Give the Media service access to `BUCKET`, `ENDPOINT`, `REGION`, `ACCESS_KEY_ID`, and `SECRET_ACCESS_KEY` through Railway variable references. Use the actual S3 bucket name and URL style shown in Credentials. Map them to the server-side variables defined by the Media implementation. [Railway Bucket credentials](https://docs.railway.com/storage-buckets#connecting-to-your-bucket)
3. Verify uploads through the app and confirm that the stable media route redirects to the bucket's signed GET URL. Upload bytes forwarded by a Railway app count toward its service egress. [Railway upload and serving options](https://docs.railway.com/storage-buckets/uploading-serving)

#### Storage option 2. Cloudflare R2 Standard

1. In **Storage & databases → R2**, activate the R2 subscription and create a private staging bucket with the **Standard** storage class. Standard includes 10 GB-month, 1 million Class A requests and 10 million Class B requests per month, with free egress. Cloudflare bills usage above the allowances. [R2 setup](https://developers.cloudflare.com/r2/get-started/), [R2 pricing](https://developers.cloudflare.com/r2/pricing/)
2. In **R2 → Overview → API Tokens**, create an **Object Read & Write** credential scoped to the staging bucket. Save the endpoint `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`, bucket name, region `auto`, access key ID, and secret in the hosting provider's server-side secret store. Map them to the Media implementation's configuration. [R2 credentials](https://developers.cloudflare.com/r2/get-started/s3/#2-generate-api-credentials)
3. Set the location to use the R2 S3 API endpoint with region `auto` and `forcePathStyle: true`. Verify an owner can upload from the app and a published image loads through a signed GET URL. [R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)

For either provider, verify that an authorized owner can upload an allowed image and publish it, a second owner cannot access a private object, and an expired upload URL fails. Confirm that published assets still load after the original signed URL expires. Keep staging bucket credentials and object keys out of public client configuration.

## Platform admin accounts

Platform admins are accounts listed in the `PlatformAdmin` table, by email, and sign in at `/admin` with Google or an emailed code, in a browser confirmed by a code; see [platform admin](platform-admin.md#signing-in), including the database update its release needs first. The owner accounts release changes this table, so follow [Owner accounts rollout](#owner-accounts-rollout) below. The admin access check fails closed: until the schema is applied, every admin request gets a 500.

## Multi-store rollout (store handles)

One wallet can own several stores and storefronts are served at `/s/{handle}`. The change ships in two releases so no running app version meets a schema it cannot write to. Design: [multi-store handles](superpowers/specs/2026-12-13-multi-store-handles-design.md#rollout).

### Release A (this release)

The schema adds the nullable, unique `Store.handle`, a `userId, createdAt` index and the handle redirect table, and drops the unique constraint on `Store.userId`.

1. **Stop the old app** (or put it in maintenance) before the schema change. The old app saves with `store.upsert({ where: { userId } })`, which fails once the unique constraint on `Store.userId` is dropped.
2. **Back up** the target database.
3. **Review the diff.** Generate it with `node_modules/.bin/prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`, with the connection supplied by the operator. Expect only the changes above.
4. **Apply it.** The app container runs `prisma db push --skip-generate` on start, and Prisma stops there with a data-loss warning: it flags the new unique constraint on `Store.handle` and the dropped unique constraint on `Store.userId`. No rows are lost: the column is new and nullable, and dropping a constraint removes no data. After the backup and the reviewed diff, the operator runs `node_modules/.bin/prisma db push --skip-generate --accept-data-loss` once against the target database. This is the only approved use of the flag; [wallet ownership rollout](wallet-ownership-rollout.md) still forbids it for that release, and no other schema change may ride along unreviewed.
5. **Start the new app** right after. On server start an idempotent backfill gives every existing store a handle; if it fails, it logs the error and retries in the background (5 s, doubling to 5 minutes) until it succeeds, and owner reads and saves give a store they touch its handle meanwhile. Old `/store/{wallet}` links redirect to the owner's first store.
6. **Verify every store has a handle.** This must return `0`:

```sql
SELECT count(*) FROM "Store" WHERE handle IS NULL;
```

**Environment variable.** `MAX_STORES_PER_OWNER` caps how many stores one wallet can create. When unset it is 1, so production stays at one store per owner; with [account plans](#account-plans-rollout) it only seeds the admin setting. Local, test and staging environments set it to 2 or more (the browser-test app sets 2).

**Verify on staging** with `MAX_STORES_PER_OWNER=2`:
- an old `/store/{wallet}` link redirects to the store's `/s/{handle}` address;
- a handle rename redirects the old address to the new one;
- the offline copy of a storefront works after the service worker updates;
- checkout and payment on Testnet work for a second store that shares the owner's wallet;
- wallet A cannot read or write wallet B's store by ID or handle.

### Release B (later)

A separate branch, built only after Release A is deployed and the check above returns `0` in every environment. It makes `Store.handle` required. No app behavior changes. It needs its own backup, reviewed diff and owner approval.

## Operations rollout

Status: built on `feature/operations`. Not released. It adds one table, `RateLimit`; apply it with the release. Without it the limits are off (each limited request logs `rate limit unavailable`), and nothing else is affected. [Operations](operations.md)

## Picture uploads rollout

Status: built on `feature/r2-uploads`. Not released. It adds one table, `StoreUpload`; apply it before the new code starts, because plan usage reads it. Uploads stay hidden until the R2 settings are present. Bucket, token and CORS steps: [uploads](uploads.md#setup).

## Account data rollout

Status: built on `feature/account-data`. Not released. It adds two optional columns, `User.deletedAt` and `Store.deletedAt`. Apply them with the [account plans](#account-plans-rollout) schema changes, **before** the new code starts: the app reads `Store.deletedAt` at startup. Set `NEXT_PUBLIC_SUPPORT_EMAIL` to show a contact address on `/privacy` and `/terms`. What deletion keeps: [account data](account-data.md).

## Account plans rollout

Status: built on `feature/required-subscriptions` (merges to `develop`). Not released. Design: [account plans](superpowers/specs/2026-12-15-account-plans-design.md). Apply it after [owner accounts](#owner-accounts-rollout), or in the same window with the same backup.

1. **Review the diff** as in the owner accounts steps. Besides changes not yet applied, expect only additions: the `AccountPlan`, `AccountSubscription`, `AccountInvoice` and `PlatformBillingSettings` tables, the `REQUIRED` billing mode and `AccountInvoice`'s unique transaction hash. Nothing is dropped. Apply it with the owner's approval.
2. **Deploy.** Nothing changes for owners or shoppers yet: plans apply only in the **Plans with limits** billing mode.
3. **Set the receiving address** under `/admin` → **Billing settings**: a Testnet account with a trustline to the USDC issuer in `STELLAR_USDC_ISSUER`. Without it owners cannot pay for a plan.
4. **Turn on Plans with limits**, now or on a date. Accounts start on Free. One already above Free keeps its stores open but cannot add more.

`MAX_STORES_PER_OWNER` only seeds the store limit when the settings row is first created. After that the admin's setting counts, or the plan's limit while plans apply.

**Without a verified email domain** (for example on a `vercel.app` address), Resend's test sender delivers only to the Resend account's own address. Set `SHOPPER_EMAIL_FROM="onboarding@resend.dev"` and `NEXT_PUBLIC_EMAIL_SIGN_IN=off`, and register Resend with the platform admin's address: owners and shoppers then sign in with Google (owners also with a wallet), and the admin still gets a code. The setting is built in, so redeploy after changing it. In Google Cloud, the OAuth consent screen must be **In production**, or only listed test users can sign in.

## Owner accounts rollout

Status: built on `feature/owner-accounts` (merges to `develop`). Not released: nothing is deployed or applied to any shared database yet. Design: [owner accounts](superpowers/specs/2026-12-14-owner-accounts-design.md). How sign-in works: [wallet authentication](wallet-authentication.md).

The release lets an owner sign in with Google, an emailed code or a wallet. Platform admins become accounts too; see [how they sign in](platform-admin.md#signing-in). It builds on [Release A](#release-a-this-release): apply Release A first, or in the same window with the same backup (step 3 expects both lists of changes).

**Before the release (a day ahead if you can):**

- Set `RESEND_API_KEY` and `SHOPPER_EMAIL_FROM` in the environment, with a sender on a verified Resend domain, and send a test code. These settings now serve owners and admins as well as shoppers. Without them owners cannot ask for a code, and no admin can sign in, because admins have no other way in. Test on staging first.
- In the Google OAuth client, add `<origin>/api/auth/google/callback` as an authorized redirect URI, next to the shopper one. `<origin>` is the exact `NEXTAUTH_URL`. Steps: [Google sign-in](#google-sign-in-for-shoppers-oauth-client). Without it "Continue with Google" fails with `redirect_uri_mismatch`.
- Note down the admins' email addresses. The wallet-keyed admin rows are deleted below.

**Release steps, in order:**

1. **Stop the old app** (or put it in maintenance). It reads `WalletSession`, which the schema push drops.
2. **Back up** the target database.
3. **Delete the existing `PlatformAdmin` rows.** Skip this if the target database has no `PlatformAdmin` table yet (the wallet-keyed admin release was never applied there). The rows are keyed by wallet, and Prisma refuses to add the required `userId` column while rows exist. With the backup in hand, run `DELETE FROM "PlatformAdmin";` against the target database. Nothing else in that table matters: the audit log is a separate table and stays.
4. **Review the diff.** Generate it with `node_modules/.bin/prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`, with the connection supplied by the operator. Besides the Release A changes (if not yet applied), expect only:
   - `User.publicKey` becomes optional, and `User` gains unique `email` and `googleSub`;
   - the new `OwnerSession` and `OwnerEmailCode` tables and the `OwnerSignInMethod` and `OAuthKind` enums;
   - `OAuthState` gains `kind` (default `SHOPPER`) and `userId`, and `storeId` becomes optional;
   - `PlatformAdmin` drops `wallet` and gains `userId`, linked to `User`;
   - the `WalletSession` table is dropped.
5. **Apply it with the owner's approval.** The dropped `WalletSession` table and `PlatformAdmin.wallet` column make Prisma stop with a data-loss warning, as in Release A. After the backup and the reviewed diff, the operator runs `node_modules/.bin/prisma db push --skip-generate --accept-data-loss` once against the target database. Dropping `WalletSession` ends every owner session, so **every owner signs in once more** after the release. No stores, products or orders are lost. No other schema change may ride along unreviewed.
6. **Deploy the new app.** Existing wallet owners sign in with their wallet and reach the same account and stores.
7. **Add the admins again** with `DATABASE_URL` pointing at the target database: `npm run --silent admin:add -- <email>` for each admin, then `npm run --silent admin:list` to check. See [running the command](platform-admin.md#managing-admins).
8. **Remove `PLATFORM_ADMIN_WALLETS`** from the environment. The app no longer reads it.

**Check afterwards:**

- An owner signs up with an emailed code, builds a store, is asked to connect a wallet at publish, and publishes.
- "Continue with Google" returns to the builder signed in.
- A wallet owner signs in with the wallet and sees their stores.
- An admin signs in at `/admin` with a code. A wallet session on the same account is refused, and so is a Google session in a browser not confirmed by a code.

**Rolling back.** The old app cannot run on the new schema (it needs `WalletSession` and wallet-keyed admins). Restore the backup, then deploy the old revision. Restoring discards everything written since the backup, including new orders, payment records and accounts, so export those first and decide quickly whether to roll back.

## Local Development (Dockerized)
1. **Environment Setup:** 
   - Use a .env file to manage API keys and Stellar network configurations.
   - `docker-compose up` to launch the Next.js app and PostgreSQL database.
2. **Blockchain Mocking:**
   - Use Stellar's **Testnet** for all local development to avoid using real funds.
   - Utilize the **Horizon API** to interact with the Stellar network.
3. **Hot Reloading:** Docker volumes mapped to the local source code for instant feedback.

## CI/CD Pipeline & Branching Strategy
- All development follows the strategy defined in `docs/git-strategy.md`.
1. **Version Control:** GitHub.
2. **Automated Testing:** GitHub Actions for running linting and unit tests.
3. **Build Process:** 
   - Dockerize the production build of the Next.js application.
   - Push images to a registry (e.g., Docker Hub or GitHub Container Registry).

## Production Deployment
1. **Frontend & API:** Deploy to Vercel or a K8s cluster for high availability.
2. **Database:** Managed PostgreSQL instance (e.g., Supabase or AWS RDS).
3. **Blockchain:** Use Stellar Testnet for wallet authentication and acceptance checks. Mainnet requires its own compatibility review and release approval.
4. **PWA Hosting:** Ensure HTTPS is configured for Service Worker activation.

### First-time production schema setup on Vercel

In **Vercel → Storage**, confirm which Prisma Postgres database is connected to SoroCart’s **Production** environment. Use a separate staging database for Preview. Review the live origin in `NEXTAUTH_URL` and keep the integration-generated `DATABASE_URL` scoped to its intended environment. Redeploy if either value changes. The Vercel build command, `node_modules/.bin/prisma generate && npm run build`, generates the client. Apply the schema separately as an approved database operation. [Prisma Postgres on Vercel](https://www.prisma.io/docs/guides/postgres/vercel), [Vercel environment variables](https://vercel.com/docs/environment-variables)

If **Connect wallet** returns `Internal Server Error`, check `WalletChallenge` and `OwnerSession` in **Prisma Console → Studio** for that database. This read-only query returns a Boolean for each table. [Prisma Studio](https://www.prisma.io/studio)

```sql
SELECT
  to_regclass('public."WalletChallenge"') IS NOT NULL AS wallet_challenge_exists,
  to_regclass('public."OwnerSession"') IS NOT NULL AS owner_session_exists;
```

If either result is `false`, list the existing tables before deciding whether to initialize the database or review an incremental schema change.

```sql
SELECT tablename
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;
```

1. Open a **local Bash terminal** in the SoroCart checkout, with Docker Desktop running. Run `git rev-parse HEAD` and compare it with the commit shown on the Vercel deployment. Run the following commands from the matching checkout. They use the prebuilt local app image from the Docker stack. [Owner’s local Docker stack](testing.md#owners-local-docker-stack-sorocart-local)
2. Paste this function into that terminal. It prompts for the direct production connection string each time and runs Prisma with the checked-out schema mounted read-only. The input stays hidden and scoped to the command. [Prisma direct connection](https://www.prisma.io/docs/postgres/database/connecting-to-your-database)

   ```bash
   sorocart_production_prisma() (
     read -rsp 'Production DATABASE_URL: ' DATABASE_URL || exit 1
     printf '\n'
     [[ -n "$DATABASE_URL" ]] || exit 1
     export DATABASE_URL
     docker --context desktop-linux run --rm --pull=never -e DATABASE_URL \
       --mount "type=bind,src=$PWD/prisma/schema.prisma,dst=/app/prisma/schema.prisma,readonly" \
       sorocart-local-app:latest ./node_modules/.bin/prisma "$@"
   )
   ```

3. Run the read-only diff and review the proposed SQL.

   ```bash
   sorocart_production_prisma migrate diff \
     --from-schema-datasource prisma/schema.prisma \
     --to-schema-datamodel prisma/schema.prisma --script
   ```

4. For a confirmed empty database dedicated to SoroCart production, run the following once after approval and after the diff has been reviewed as initial schema creation. For a populated database, follow the backup and schema review procedure first. [Wallet ownership rollout](wallet-ownership-rollout.md)

   ```bash
   sorocart_production_prisma db push --skip-generate
   ```

5. Repeat the table check and retry **Connect wallet** on the live host. If both tables exist and the error persists, use the browser Network tab to distinguish `/api/auth/challenge` from `/api/auth/verify`. A successful wallet session check and a successful Testnet wallet connection are release checks. [Vercel runtime logs](https://vercel.com/docs/logs/runtime)

## Maintenance & Scaling
- **Monitoring:** Sentry for error tracking and Prometheus/Grafana for performance.
- **Scaling:** Horizontal scaling of the API layer via Kubernetes.

## Wallet session prerequisites

Before using `feature/wallet-ownership`, review [wallet authentication](wallet-authentication.md), configure the exact HTTPS `NEXTAUTH_URL` origin (loopback HTTP only for local development), and explicitly authorize/apply its two authentication tables to the target database. Client generation alone does not synchronize schemas. Do not deploy a partially protected route set or treat architecture approval as deployment authorization. Authentication remains Testnet-only for this increment.

## Google sign-in for shoppers (OAuth client)

Shopper sign-in and owner sign-in both use Google, with the same client. Each needs its own redirect URI (below). Each environment (your local machine, staging, production) needs its own **OAuth client** from the Google Cloud Console, and the app needs its client ID and secret. How the sign-in works is described in [shopper authentication](shopper-authentication.md). Google's console changes its layout from time to time, so follow the names below rather than the exact screens.

### 1. Create a project and the consent screen

1. Open <https://console.cloud.google.com/> and create or select a project (for example "SoroCart dev" and, separately, "SoroCart production"). The project name must show in the top bar before the next steps will work.
2. Open **APIs & Services → OAuth consent screen**. In the newer layout this is **Google Auth Platform** (<https://console.cloud.google.com/auth/overview>).
   - **Audience / user type:** External.
   - **App information:** an app name, a support email and a developer contact email. A production app also needs a home page and privacy policy link; check Google's current requirements.
   - **Scopes:** keep the defaults: `openid`, `email` and `profile`. SoroCart asks for nothing else.
   - **Publishing status:** leave it on **Testing** while developing, and add the Google accounts that will sign in under **Test users**. In Testing, only listed test users can sign in, Google shows an "unverified app" warning (choose Advanced, then Continue), and test consent expires after about 7 days.
   - For production, move the app to **In production** once the details are filled in. With only the default scopes this does not need Google's sensitive-scope review, but check Google's current rules before launch.

### 2. Create the OAuth client

1. Open **APIs & Services → Credentials** (<https://console.cloud.google.com/apis/credentials>) and choose **Create credentials → OAuth client ID**. In the newer layout this is **Clients → Create client** (<https://console.cloud.google.com/auth/clients>).
2. **Application type:** Web application. Give it a name that says which environment it is for.
3. **Authorized redirect URIs:** add the one fixed callback address for that environment, exactly:

   | Environment | Redirect URI |
   |---|---|
   | Local | `http://localhost:3000/api/shopper/auth/google/callback` |
   | Local, owners | `http://localhost:3000/api/auth/google/callback` |
   | Production | `https://<your-domain>/api/shopper/auth/google/callback` |
   | Production, owners | `https://<your-domain>/api/auth/google/callback` |

   The value is the app's `NEXTAUTH_URL` origin followed by `/api/shopper/auth/google/callback`, character for character (owners use `/api/auth/google/callback` instead): same scheme, host and port, no trailing slash. Google does not allow wildcards, which is why SoroCart uses one callback for every store; store handles and subdomains do not need their own entries. A deployed site must use `https`; plain `http` is accepted only for `localhost`.
4. You do not need **Authorized JavaScript origins**: the sign-in is a server-side redirect, not a browser script.
5. Click **Create**, then copy the **Client ID** and **Client secret**. The secret can be shown again or rotated later from the same client.

### 3. Give them to the app

Set these two variables in the environment the app runs in. Never commit them.

```
GOOGLE_CLIENT_ID="…"
GOOGLE_CLIENT_SECRET="…"
```

- **Local (Docker):** put them in `.env` (git-ignored). The `app` container only receives the variables listed under `environment:` in the compose files, so also add these two lines under `environment:` in your local, git-ignored `docker-compose.override.yml`, then recreate the container (a plain restart does not pick up new variables):
  ```
  - GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID}
  - GOOGLE_CLIENT_SECRET=${GOOGLE_CLIENT_SECRET}
  ```
  ```
  docker compose up -d --no-deps app
  ```
- **Production:** use the host's secret store (for example Vercel environment variables or a Kubernetes secret), not a file in the repository.
- `NEXTAUTH_URL` must be the exact browser origin and must match the redirect URI above. Use `localhost` consistently locally: `127.0.0.1` is a different host to Google and to the sign-in cookie.
- `GOOGLE_AUTH_URL`, `GOOGLE_TOKEN_URL` and `GOOGLE_ISSUER` are test-only overrides for the fake Google used by browser tests. They are ignored on any non-loopback origin, so never set them in a deployed environment.

### 4. Check it works

Open a published store, add a product and choose **Sign in with Google**. You should be sent to Google, then back to the store showing "Signed in as …".

### Troubleshooting

| What you see | Likely cause |
|---|---|
| "Shopper sign-in isn't set up for this site." | `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` is missing in the running app (check the compose pass-through and recreate the container). |
| Google error `redirect_uri_mismatch` | The redirect URI registered for the client differs from `{NEXTAUTH_URL}/api/shopper/auth/google/callback` (port, scheme, host or a trailing slash). |
| Google error `access_denied` or "app not verified" with no Continue option | The account is not listed under **Test users**, or the consent screen is not set up. |
| Back on the store with "Google sign-in didn't work" | The shopper denied consent, the sign-in took over 10 minutes, the browser lost its cookies, or Google could not be reached. Try again. |
| Sign-in worked, then fails about a week later | Test consent expired; sign in again, or publish the consent screen. |
| You cannot find the Credentials page | No project is selected in the top bar, or you are on the newer layout: use the **Clients** link above. |

Rotate the secret from the Credentials page if it is ever exposed, and update it everywhere the app runs.
