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

## 🐳 Local runtime: Docker
On the owner's machine, run the app and its checks (TypeScript, lint, Jest, `sorocart_test`) in the Docker Desktop stack `sorocart-local`, not on the host. Use `DOCKER_CONTEXT=desktop-linux` with `docker compose -p sorocart-local -f docker-compose.restore.local.yml`. Never run `down -v` or remove `sorocart-local_postgres_data`. Browser tests run in the Playwright container (`docker-compose.e2e.yml`). Commands and caveats: [docs/testing.md](docs/testing.md#owners-local-docker-stack-sorocart-local).

## Standing approval for low-risk agent actions

The owner grants standing approval for routine, reversible actions needed for an
already requested task. Proceed automatically without asking for confirmation
again, and pass this approval to assigned workers within the same scope:

- Read and search project files, docs, logs and Git history; inspect status,
  diffs, ancestry, ports, containers and Orca workspaces or messages. Do not
  disclose credentials or unrelated private data in output.
- Make scoped source, test and documentation edits; run format, lint, TypeScript,
  unit tests and other checks that do not build or change persistent user data.
- Install the existing locked dependencies with lifecycle scripts disabled
  (for example, `npm ci --ignore-scripts`) in the assigned worktree; generate
  its local Prisma client without changing a database schema or lockfile.
- Start or restart a task's local development server without building, replacing
  shared resources, stopping unrelated processes or changing saved store data.
- Use the Orca CLI for routine task messages, status checks and authorized
  workspace/worker operations. A generic permission notification is not a new
  human decision; inspect its actual requested action before escalating it.

Read scripts before running them. Evaluate every part of a compound command;
low-risk steps do not authorize an embedded build, destructive step or external
write. Unknown effects require inspection, not automatic approval.

Existing explicit approval persists for its stated scope across turns, workers,
required reruns and commit hooks. Relay and record that approval instead of asking
again. An authorized build may be rerun to fix findings within that same scope;
new build types or targets still need approval.

Builds (including `test:ui`/Playwright scripts that invoke a build), destructive
cleanup, database migrations or resets, production data writes, changing secrets
or access controls, significant architecture decisions, merges, pushes, PR
publication and deployment require specific task authorization. A direct request
such as “commit and open PR” or “clear inactive worktrees” authorizes those named
actions within the requested scope; it does not waive required checks or a
separate unapproved build. Never bypass hooks or safety guards.

This policy grants task authorization; it does not disable runtime sandbox or
permission enforcement. Use the supported approval mechanism when required,
prefer narrow reusable command permissions for routine checks, and report an
actual denial. Do not switch to Full Access or weaken system permissions to
avoid prompts. Ask the owner only for new scope, a real decision, or an action
outside existing authorization; explain the exact action and rule requiring it.
