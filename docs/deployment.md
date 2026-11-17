# Deployment Workflow: SoroCart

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
3. **Blockchain:** Switch from Testnet to **Stellar Mainnet**.
4. **PWA Hosting:** Ensure HTTPS is configured for Service Worker activation.

## Maintenance & Scaling
- **Monitoring:** Sentry for error tracking and Prometheus/Grafana for performance.
- **Scaling:** Horizontal scaling of the API layer via Kubernetes.

## Wallet session prerequisites

Before using `feature/wallet-ownership`, review [wallet authentication](wallet-authentication.md), configure the exact HTTPS `NEXTAUTH_URL` origin (loopback HTTP only for local development), and explicitly authorize/apply its two authentication tables to the target database. Client generation alone does not synchronize schemas. Do not deploy a partially protected route set or treat architecture approval as deployment authorization. Authentication remains Testnet-only for this increment.

## Google sign-in for shoppers (OAuth client)

Shopper sign-in uses Google. Each environment (your local machine, staging, production) needs its own **OAuth client** from the Google Cloud Console, and the app needs its client ID and secret. How the sign-in works is described in [shopper authentication](shopper-authentication.md). Google's console changes its layout from time to time, so follow the names below rather than the exact screens.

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
   | Production | `https://<your-domain>/api/shopper/auth/google/callback` |

   The value is the app's `NEXTAUTH_URL` origin followed by `/api/shopper/auth/google/callback`, character for character: same scheme, host and port, no trailing slash. Google does not allow wildcards, which is why SoroCart uses one callback for every store; store handles and subdomains do not need their own entries. A deployed site must use `https`; plain `http` is accepted only for `localhost`.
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
