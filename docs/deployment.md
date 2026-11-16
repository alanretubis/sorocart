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
