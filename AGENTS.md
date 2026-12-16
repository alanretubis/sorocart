# Agent Guidelines: SoroCart Development

Rules for AI agents working on SoroCart, for consistency, security and the established architecture.

## Before you start
- Check new features against the roadmap status in `docs/git-strategy.md`; open `docs/roadmap.md` only for the phase you are working on.
- Testing rules and commands: `docs/testing.md`. Open its `docs/testing/` pages only when the task needs them.
- `docs/superpowers/archive/` holds finished plans and specs. Do not read or search it unless the task needs that history.
- Run project tools through `npm run …` or `node_modules/.bin/…`. Never use bare `npx tsc`, `npx prisma` or similar: if the local package is missing, npx downloads an unrelated or newer one. If `node_modules` is missing or unwritable, report it instead of working around it.

## Standards
- **TypeScript:** strict; avoid `any`.
- **State:** Zustand for global store-builder state; local state for simple UI toggles.
- **UI:** Next.js with the Shadcn UI design system, utility-first Tailwind (no raw CSS files unless a complex animation needs one), `dnd-kit`. New components are responsive and PWA-compliant.
- **Blockchain:** Rust/Soroban contracts and `stellar-sdk` default to **Stellar Testnet**. No contract code is merged without a successful Testnet transaction hash.
- **Infrastructure:** keep the `docker-compose` environment stable and reproducible; PostgreSQL schema and domain-routing changes follow the roadmap.
- **AI models:** choose by task: Claude Opus 5.5 for planning and coordination, Sonnet 5.5 for everyday coding, Opus 5.5 for high-risk code (contracts, wallet auth, payments, migrations, security), Codex for independent QA, Haiku 5.5 for mechanical subagent work. Fable 5.2 only when the owner asks. Table and model IDs: [docs/agent-workflow.md](docs/agent-workflow.md#model-selection).

## Git workflow
- **Branching:** follow `docs/git-strategy.md`.
- **Commits:** conventional commits (`feat:`, `fix:`, `chore:`, `contract:`).
- **PRs:** every PR describes its changes and links the relevant doc in `/docs`.

## ⚠️ Critical constraints
- **Builds:** do not build without approval.
- **Security:** never commit private keys or seed phrases; use `.env` files.
- **Blockchain costs:** always default to Testnet.
- **PWA performance:** keep the offline cache minimal; no large binary files in IndexedDB.
- **UI checks:** a change to what a user sees adds or updates a browser test, and the pre-commit hook runs the related browser tests (`npm run test:ui:specs`; the full `npm run test:ui` for wide-reach or unmapped changes, or with `UI_CHECK_FULL=1`) and they must pass before every commit (enabled by `npm run prepare`). New `src/` files need a rule in `tests/e2e/ui-check-map.txt`. Run the full `npm run test:ui` before a PR merges or when the owner asks; see `docs/testing.md`. Never commit screenshots.

## 🐳 Local runtime: Docker
On the owner's machine, run the app and its checks (TypeScript, lint, Jest, `sorocart_test`) in the Docker Desktop stack `sorocart-local`, not on the host. Use `DOCKER_CONTEXT=desktop-linux` with `docker compose -p sorocart-local -f docker-compose.restore.local.yml`. Never run `down -v` or remove `sorocart-local_postgres_data`. Browser tests run in the Playwright container (`docker-compose.e2e.yml`). Commands and caveats: [docs/testing.md](docs/testing.md#owners-local-docker-stack-sorocart-local).

## Standing approval for low-risk agent actions

The owner grants standing approval for routine, reversible actions needed for an already requested task. Proceed without asking again, and pass this approval to assigned workers within the same scope:

- Read and search project files, docs, logs and Git history; inspect status, diffs, ancestry, ports, containers and Orca workspaces or messages. Do not disclose credentials or unrelated private data.
- Make scoped source, test and documentation edits; run format, lint, TypeScript, unit tests and other checks that do not build or change persistent user data.
- Install the existing locked dependencies with lifecycle scripts disabled (for example `npm ci --ignore-scripts`) in the assigned worktree; generate its local Prisma client without changing a database schema or lockfile.
- Start or restart a task's local development server without building, replacing shared resources, stopping unrelated processes or changing saved store data.
- Use the Orca CLI for routine task messages, status checks and authorized workspace/worker operations. A generic permission notification is not a new human decision; inspect the actual requested action before escalating it.

Read scripts before running them. Evaluate every part of a compound command: low-risk steps do not authorize an embedded build, destructive step or external write. Unknown effects need inspection, not automatic approval.

Explicit approval persists for its stated scope across turns, workers, required reruns and commit hooks; relay and record it instead of asking again. An authorized build may be rerun to fix findings in the same scope; new build types or targets need approval.

These need specific task authorization: builds (including `test:ui`/Playwright scripts that build), destructive cleanup, database migrations or resets, production data writes, changing secrets or access controls, significant architecture decisions, merges, pushes, PR publication and deployment. A direct request such as "commit and open PR" or "clear inactive worktrees" authorizes those named actions within the requested scope; it does not waive required checks or a separate unapproved build. Never bypass hooks or safety guards.

This policy grants task authorization; it does not disable runtime sandbox or permission enforcement. Use the supported approval mechanism when required, prefer narrow reusable command permissions for routine checks, and report an actual denial. Do not switch to Full Access or weaken system permissions to avoid prompts. Ask the owner only for new scope, a real decision, or an action outside existing authorization; name the exact action and the rule requiring it.
