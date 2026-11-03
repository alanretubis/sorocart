# Phase 1 Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Merge the already-implemented Phase 1 work (`feature/docker-scaffold`, `feature/pwa-shell`, `feature/stellar-auth`) into `develop`, in sequence, while removing two security/hygiene defects discovered during review: a committed `.env` file and the total absence of a `.gitignore`.

**Architecture:** Phase 1 code already exists and is functional (Next.js app, Docker Compose + Postgres, PWA manifest/service worker, Freighter wallet auth). This is not greenfield build — it's branch-by-branch integration onto `develop` per `docs/git-strategy.md`'s merge criteria, with a hygiene fix folded into the branch where the defect was introduced. No test framework exists yet in this codebase (no test runner in `package.json`, no test files) and this plan does not add one — "testing" here is `next lint`, `next build`, and a Docker boot check, which is what the merge criteria in `docs/git-strategy.md` actually require at this phase.

**Tech Stack:** Next.js, TypeScript, Docker/Docker Compose, PostgreSQL, next-pwa, stellar-sdk, Zustand.

**Spec:** `docs/git-strategy.md` (branching model + merge criteria), `docs/tech-stack.md`, `docs/infrastructure.md` (PWA offline scope), `AGENTS.md` (security constraints).

## Global Constraints

- Merge order follows the roadmap: `docker-scaffold` → `pwa-shell` → `stellar-auth`, each merged to `develop` before the next starts (`docs/git-strategy.md`).
- Never commit `.env`, private keys, or seed phrases to git (`AGENTS.md`).
- All blockchain/network config defaults to Stellar **Testnet** (`AGENTS.md`, `docs/deployment.md`).
- Merge criteria per branch: TypeScript/ESLint pass, Docker Compose boots cleanly, no secrets committed (`docs/git-strategy.md`).
- Every PR description links the relevant `/docs` file (`AGENTS.md`).
- Pushing branches and opening/merging PRs are visible, hard-to-reverse actions — confirm with the user immediately before each push or PR merge, even though this plan is approved.

## Review Focus

- A later branch silently re-introduces the committed `.env` (it's already present on `pwa-shell`, `stellar-auth`, and every branch after) — each merge step must confirm `.env` is untracked and gitignored on the branch being merged, not just on `develop`.
- `.env.example` drifts from the variables `docker-compose.yml` actually reads (e.g. `stellar-auth` renames `STELLAR_NETWORK` → `NEXT_PUBLIC_STELLAR_NETWORK` but `docker-compose.yml` still passes the old name) — verify the two stay in sync when merging `stellar-auth`.
- `next-pwa`'s generated service worker / `.next` build output gets committed if `.gitignore` isn't in place before a `build` runs locally during verification.
- `docker-compose up` depends on `db` being ready before Next.js connects (no `depends_on: condition: service_healthy` / retry logic) — first boot after the Postgres volume is empty may need a documented retry, not a silent failure assumption.
- `NEXTAUTH_SECRET="your-secret-here"` is a placeholder baked into `.env.example`; confirm nothing in the merged code treats it as a usable secret in non-dev contexts.

---

## Task 1: Fix repo hygiene and merge `feature/docker-scaffold`

**Files:**
- Create: `.gitignore` (root)
- Modify: `feature/docker-scaffold` branch tip (rebase/amend not required — `.gitignore` added as a new commit on `develop` after merge, since `docker-scaffold` itself has no `.env`/`.next` committed)
- No test files (no test runner in this codebase yet)

**Interfaces:**
- Consumes: nothing (first merge)
- Produces: `develop` now contains the Next.js + Docker + Postgres scaffold from `docs/git-strategy.md` Phase 1, plus a root `.gitignore` covering `node_modules/`, `.next/`, `.env`, `.env*.local`

- [ ] **Step 1: Confirm `feature/docker-scaffold` has no secrets or build artifacts committed**

Run: `git ls-tree -r feature/docker-scaffold --name-only | grep -E '\.env$|node_modules|\.next'`
Expected: no output (confirmed clean in review — this step re-verifies before merge)

- [ ] **Step 2: Merge `feature/docker-scaffold` into `develop`**

```bash
git checkout develop
git merge --no-ff feature/docker-scaffold
```

- [ ] **Step 3: Add root `.gitignore`**

Create `.gitignore` with at minimum: `node_modules/`, `.next/`, `.env`, `.env*.local`, `*.tsbuildinfo`. Commit directly on `develop` since no `.gitignore` has existed on any branch so far.

- [ ] **Step 4: Verify the Docker stack boots, including a cold Postgres volume**

Run: `docker-compose down -v` (clear any existing volume) then `docker-compose up --build -d`, wait up to 15s, then `docker-compose ps` and `curl -sf http://localhost:3000`
Expected: both containers report `Up`/healthy state and the curl returns the Next.js default page (HTTP 200). There is no `depends_on: condition: service_healthy` wired up, so if the app container exits because Postgres wasn't ready yet, `docker-compose up -d app` once more is the documented workaround — note this in the PR description rather than silently retrying.

- [ ] **Step 5: Tear down and commit**

```bash
docker-compose down
git add .gitignore
git commit -m "chore: add .gitignore to prevent secrets/build artifacts from being tracked"
```

## Task 2: Merge `feature/pwa-shell`, strip the committed `.env`

**Files:**
- Modify: merge commit on `develop`; remove tracked `.env`, confirm `.env.example` carries the same keys
- Test: manual PWA installability check (no automated test harness exists)

**Interfaces:**
- Consumes: `develop` from Task 1 (Docker scaffold + `.gitignore` already in place)
- Produces: `develop` now has `public/manifest.json`, `next-pwa` wired into `next.config.js`, and no tracked `.env`

- [ ] **Step 1: Merge `feature/pwa-shell` into `develop`**

```bash
git checkout develop
git merge --no-ff feature/pwa-shell
```

Expected: this re-introduces a tracked `.env` (confirmed present on this branch during review) — this is addressed in the next step, not treated as a merge conflict.

- [ ] **Step 2: Untrack the committed `.env`, keep `.env.example` as the template**

```bash
git rm --cached .env
```

Confirm `.env.example` already has every key `.env` had (`DATABASE_URL`, `STELLAR_NETWORK`, `STELLAR_HORIZON_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `CLOUDINARY_*`); add any missing key with a placeholder value.

- [ ] **Step 3: Verify `.env` is now ignored, not just removed**

Run: `touch .env && git status --porcelain`
Expected: no `.env` line in the output (caught by the `.gitignore` from Task 1)

- [ ] **Step 4: Verify the app still builds and the manifest is served**

Run: `docker-compose up --build -d && curl -sf http://localhost:3000/manifest.json`
Expected: HTTP 200 with valid PWA manifest JSON (`name`, `display: standalone`, icons)

- [ ] **Step 5: Tear down and commit**

```bash
docker-compose down
git add .env.example
git commit -m "fix: remove tracked .env, keep .env.example as the only committed template"
```

## Task 3: Merge `feature/stellar-auth`, fix the env-var name drift

**Files:**
- Modify: merge commit on `develop`; `docker-compose.yml` (align env var names); `.env.example`
- Test: manual wallet-connect smoke test (Freighter extension, Testnet) — no automated test harness exists

**Interfaces:**
- Consumes: `develop` from Task 2 (PWA shell, clean `.env` handling)
- Produces: `develop` now has `src/hooks/useStellarWallet.ts`, `src/lib/stellar.ts`, `src/store/authStore.ts` (Zustand auth store), and `docker-compose.yml` env vars matching `.env.example` exactly

- [ ] **Step 1: Merge `feature/stellar-auth` into `develop`**

```bash
git checkout develop
git merge --no-ff feature/stellar-auth
```

- [ ] **Step 2: Reconcile the `STELLAR_NETWORK` → `NEXT_PUBLIC_STELLAR_NETWORK` rename**

`feature/stellar-auth`'s `.env.example` renames `STELLAR_NETWORK`/`STELLAR_HORIZON_URL` to `NEXT_PUBLIC_STELLAR_NETWORK`/`NEXT_PUBLIC_STELLAR_HORIZON_URL` (client-side env vars in Next.js must be `NEXT_PUBLIC_`-prefixed to reach the browser-side wallet hook), but `docker-compose.yml`'s `environment:` block still references the old names. Update `docker-compose.yml` to pass the `NEXT_PUBLIC_`-prefixed names through.

- [ ] **Step 3: Run lint**

Run: `docker-compose run --rm app npm run lint`
Expected: exits 0, no ESLint/TypeScript errors

- [ ] **Step 4: Manual wallet-connect smoke test**

With Freighter installed and set to Testnet, run `docker-compose up --build -d`, open `http://localhost:3000`, click "Connect Freighter Wallet", approve in the extension.
Expected: the connected public key renders in the UI (per `docs/git-strategy.md` Phase 1 scope — Testnet transaction verification applies to contract work in Phase 3, not this wallet-connection step, since no contract exists yet).

- [ ] **Step 5: Tear down and commit**

```bash
docker-compose down
git add docker-compose.yml .env.example
git commit -m "fix: align docker-compose env var names with NEXT_PUBLIC_ stellar config"
```

## Task 4: Push `develop` and open the Phase 1 PR

**Files:** none (git operations only)

**Interfaces:**
- Consumes: `develop` from Task 3 (all three Phase 1 branches merged, hygiene fixes applied, lint/build/manual checks passed)
- Produces: a PR for peer review per `docs/git-strategy.md`'s merge criteria

- [ ] **Step 1: Confirm with the user before pushing**

Pushing `develop` and opening a PR are visible, shared-state actions — ask for explicit go-ahead right before this step, per the plan's Global Constraints, even though the plan itself is approved.

- [ ] **Step 2: Push `develop`**

```bash
git push origin develop
```

- [ ] **Step 3: Open the PR**

```bash
gh pr create --base main --head develop --title "Phase 1: Infrastructure & Foundation" --body "$(cat <<'EOF'
## Summary
- Merges feature/docker-scaffold, feature/pwa-shell, feature/stellar-auth per the Phase 1 roadmap in docs/git-strategy.md
- Adds missing .gitignore; removes a committed .env (placeholder values only); aligns docker-compose env var names with NEXT_PUBLIC_ stellar config

## Test plan
- [ ] docker-compose up --build boots app + db cleanly
- [ ] npm run lint passes
- [ ] PWA manifest served at /manifest.json
- [ ] Freighter wallet connect succeeds on Testnet
EOF
)"
```

- [ ] **Step 4: Report the PR URL back to the user**
