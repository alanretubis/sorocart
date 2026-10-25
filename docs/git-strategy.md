# Git Branching & Feature Strategy: SoroCart

## Branching Model

**Testing Requirement**

Every feature branch must include automated tests before merging. Add unit/integration tests for new components or APIs, and ensure the test suite passes on CI. Include both passing and failing test examples in the documentation (see `docs/testing.md`).
SoroCart follows a **Feature-Branch Workflow** based on GitFlow principles but optimized for rapid PWA development.

### 1. Core Branches
- `main`: Production-ready code. Only updated via merged Pull Requests from `develop`.
- `develop`: Integration branch for features. This is the source for the Testnet environment.

### 2. Supporting Branches
- `feature/\{feature-name\}`: Created from `develop`. Used for implementing new functionality.
- `fix/\{bug-name\}`: Created from `develop` (or `main` for hotfixes) to resolve issues.
- `contract/\{contract-name\}`: Dedicated branches for Soroban Rust contract development, testing, and deployment.

## Feature Branching Roadmap

To ensure stability, features will be developed and merged in the following sequence:

### Phase 1: Infrastructure & Foundation
- `feature/docker-scaffold`: Base Docker Compose setup, Next.js init, and PostgreSQL connection.
- `feature/pwa-shell`: Manifest, Service Worker, and basic installable app structure.
- `feature/stellar-auth`: Wallet connection (Freighter/Albedo) and public key authentication.

### Phase 2: The Store Builder (The Editor)
- `feature/dnd-canvas`: The core drag-and-drop engine and component placement logic.
- `feature/layout-persistence`: Saving and loading store JSON configurations to PostgreSQL.
- `feature/theme-engine`: Real-time CSS variable updates for store branding.

### Phase 3: Blockchain Commerce (Soroban)
- `contract/escrow-logic`: Rust implementation of the payment locking and release system.
- `contract/loyalty-tokens`: Logic for custom asset issuance and loyalty minting.
- `feature/checkout-flow`: Frontend integration with the Escrow contract.

### Phase 4: Networking & Routing
- `feature/subdomain-routing`: Next.js middleware for `{store}.sorocart.com`.
- `feature/custom-domain-api`: Integration for CNAME mapping and SSL termination.

### Phase 5: Optimization & PWA
- `feature/offline-cache`: IndexedDB implementation for store snapshots.
- `feature/mobile-ux-polish`: Mobile-first UI adjustments and PWA performance tuning.

## Merge Criteria
Every feature branch must meet the following before merging into `develop`:
1. **Linting:** Pass TypeScript and ESLint checks.
2. **Testnet Verification:** For blockchain features, a successful transaction on Stellar Testnet.
3. **Docker Validation:** Ensure the feature doesn't break the  flow.
4. **Peer Review:** Approved Pull Request with documented changes.
