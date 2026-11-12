# Agent Guidelines: SoroCart Development

This document provides instructions for AI agents contributing to the SoroCart codebase to ensure consistency, security, and adherence to the established architecture.

## 🤖 Agent Roles & Responsibilities

### 1. The Architect (Coordination)
- **Focus:** High-level structure, API design, and ensuring alignment with `/docs`.
- **Mandate:** Before implementing a new feature, the Architect must verify that it fits within the `docs/git-strategy.md` roadmap.

### 2. The Blockchain Engineer (Soroban/Stellar)
- **Focus:** Rust smart contracts, `stellar-sdk` integration, and wallet connectivity.
- **Mandate:** All contract changes must be tested on **Stellar Testnet**. No contract code is merged without a successful Testnet transaction hash.

### 3. The Frontend Engineer (PWA/UI)
- **Focus:** Next.js, Zustand, `dnd-kit`, and Tailwind styling.
- **Mandate:** Maintain strict adherence to the Shadcn UI design system. Ensure all new components are responsive and PWA-compliant.

### 4. The Infrastructure Engineer (DevOps)
- **Focus:** Docker configurations, PostgreSQL schemas, and Domain routing middleware.
- **Mandate:** Ensure the `docker-compose` environment remains stable and reproducible.

## 🛠 Development Standards

### Coding Style
- **Language:** Strict TypeScript. Avoid `any`.
- **State Management:** Use Zustand for global store builder state; local state for simple UI toggles.
- **Styling:** Utility-first Tailwind CSS. No raw CSS files unless absolutely necessary for complex animations.

### Git Workflow
- **Branching:** Follow `docs/git-strategy.md`.
- **Commit Messages:** Use conventional commits (e.g., `feat:`, `fix:`, `chore:`, `contract:`).
- **PRs:** Every Pull Request must include a description of the changes and a link to the relevant doc in `/docs`.

## ⚠️ Critical Constraints
- **Builds:** Do not build without approval.
- **Security:** Never commit private keys or seed phrases to Git. Use `.env` files.
- **Blockchain Costs:** Always default to **Testnet** for all development.
- **PWA Performance:** Keep the offline cache minimal. Do not store large binary files in IndexedDB.
- **UI Checks:** A change to what a user sees adds or updates a browser test, and `npm run test:ui` passes before every commit (the pre-commit hook enforces it once `npm run prepare` is run; see `docs/testing.md`). Never commit screenshots.
