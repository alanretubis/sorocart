# Orca development and QA workflow

Claude performs development as Forge. Codex independently verifies as Sentinel.
A separate Claude Conductor chat plans and coordinates them through Orca's native
worker/result notifications. Each role launches with the model and effort in
[Model selection](#model-selection), and switches to its fallback engine when
the primary is proven unavailable. The workflow adds no credentials.

This is development infrastructure supporting the roadmap in
[git-strategy.md](git-strategy.md). [AGENTS.md](../AGENTS.md) and project testing,
security, design, Testnet and human approval rules remain in force.

## Start a task

Prerequisites: Python 3, running Orca with this repository available, and configured,
authenticated Claude and/or Codex agents (one is enough; both give full
independence). The launcher reads [.agents/workflow-config.json](../.agents/workflow-config.json),
checks local CLI presence and Orca launch options. Workers may still report BLOCKED for authentication, permissions,
missing dependencies or unavailable verification. Engine presence is not proof of
model or account access. Update Orca if its version lacks the documented commands.

1. Copy [.agents/task-example.md](../.agents/task-example.md) to a local task file,
   for example `/tmp/sorocart-task.md`, and replace every placeholder. Include the
   original acceptance criteria and scope. Never put secrets in prompts or reports.
2. Preview without starting any agents:

   ```bash
   bash scripts/agent-workflow.sh --task-file /tmp/sorocart-task.md --dry-run
   ```

3. Start the coordinator:

   ```bash
   bash scripts/agent-workflow.sh --task-file /tmp/sorocart-task.md
   ```

The default base is the locally available committed `develop` ref. Missing develop
fails before launch. Update it deliberately before starting if needed. To use a
specific already-reviewed branch or commit, append `--base-ref <ref>`. The launcher
resolves it once to an immutable SHA; uncommitted changes in the parent are excluded.
It never stashes or resets them. Ordinary feature branches must follow the project
branching strategy; using another base is an explicit operator choice.

The launcher opens a fresh Claude Opus 5.5 Conductor (effort `high`) in the
caller's Orca workspace using `agent launch`; it is not itself an unattended
headless job or a polling daemon.
Follow the launch receipt to the chat/terminal that Orca started. The coordinator
creates an Orca Run when it dispatches Forge. Notifications resume its work after
each worker result. Keep Orca available and answer any necessary human approvals.
Provider usage follows your configured billing and access limits.

The executable is pinned in this order: ORCA_CLI_COMMAND, orca-dev when
ORCA_DEV_REPO_ROOT is set, orca-ide on Linux, otherwise orca. There is no fallback
to another executable if the chosen one fails. On Linux this avoids inadvertently
starting the GNOME screen reader. ORCA_CLI_COMMAND must be an executable path/name,
not a shell command with arguments.

## Model selection

Pick the model by the kind of work, not by habit. The workflow roles' primary
and fallback options live in [.agents/workflow-config.json](../.agents/workflow-config.json),
which the launcher reads; this table explains them and covers work outside the
workflow.

| Work | Engine and model | `--model` / `--effort` | Why |
|---|---|---|---|
| Conductor: planning, scope and risk classification, coordination | Claude Opus 5.5 | `claude-opus-5-5` / `high` | Planning and judgment calls gain most from the strongest everyday model. |
| Writing an implementation plan or spec (`docs/superpowers/plans/`) | Claude Opus 5.5 | `claude-opus-5-5` / `high` | Same reasoning as Conductor. |
| Forge, low or medium complexity: UI, routes, tests, ordinary fixes | Claude Sonnet 5.5 | `claude-sonnet-5-5` / `high` | Fast, capable coding at half Opus's token price. |
| Forge, high complexity: Soroban contracts, wallet auth, payments, Prisma migrations, security-sensitive code, cross-cutting refactors | Claude Opus 5.5 | `claude-opus-5-5` / `xhigh` | Mistakes here are costly; deeper reasoning pays off. |
| Sentinel: independent QA | Codex `gpt-6.2-sol` | `gpt-6.2-sol` / `high` | A different vendor keeps review independent; review gains from deeper reasoning. |
| Mechanical subagent work: file search, log reading, doc typos, renames | Claude Haiku 5.5 | `claude-haiku-5-5` / `low` | Cheap and quick where little judgment is needed. |
| Major architecture decisions, only when the human asks | Claude Fable 5.2 | `claude-fable-5-2` / `high` | Most capable model; costs twice Opus, so reserve it. |

Conductor chooses the Forge model from its complexity classification when it
dispatches Forge, and records the choice and its reason in the report. A Forge
dispatch keeps its model for every revision cycle. If the work turns out harder
than classified, Conductor escalates to the human instead of relaunching Forge.
Any role may run a cheaper subagent (Haiku 5.5 for search, Sonnet 5.5 for a
scoped edit) for part of its own work; the role's own model stays in charge.

The Codex model follows the owner's Codex configuration: update the config and
this table when that default changes. A human may override any row for a task; record the override
as an approval in the report.

### When an engine is unavailable

Claude or Codex can be down, out of usage, signed out or not installed. Each role
then falls back to its second option in the config:

| Role | Primary | Fallback |
|---|---|---|
| Conductor | Claude Opus 5.5, `high` | Codex `gpt-6.2-sol`, `high` |
| Forge, low or medium | Claude Sonnet 5.5, `high` | Codex `gpt-6.2-sol`, `high` |
| Forge, high | Claude Opus 5.5, `xhigh` | Codex `gpt-6.2-sol`, `high` |
| Sentinel | Codex `gpt-6.2-sol`, `high` | Claude Opus 5.5, `xhigh` |

- **Proof required.** A fallback needs a failed-start receipt or a worker
  BLOCKED result showing the engine is missing, signed out, out of usage or
  down. Silence, a timeout or a failed task never triggers one.
- **At start-up.** The launcher starts the Conductor on the first installed
  engine and tells it which are missing. Conductor retries a failed worker start
  once on the fallback, through Orca's `--retry-of`.
- **Mid-task.** A Forge that stops mid-task may leave partial work, so Conductor
  asks you whether to continue on the fallback, wait or stop. A stopped Sentinel
  is simply restarted on the fallback.
- **Reduced independence.** When Sentinel runs on the same engine as Forge, the
  report marks QA independence as reduced. Weigh that before approving.
- **Limits.** One switch per role per cycle; when every option is unavailable the
  run stops BLOCKED.
- **Conductor itself.** If the Claude launch fails after the CLI check passed,
  don't rerun blindly: inspect the receipt, then rerun with
  `--conductor-engine codex` if Claude is really unavailable. If the Conductor
  stops mid-run, start a chat on the other engine and tell it to resume from the
  run's report.

## What happens automatically

- Conductor reviews project instructions, scope and acceptance criteria.
- Orca creates Forge's child worktree from the pinned base; Claude (Sonnet 5.5,
  or Opus 5.5 for high complexity) implements, runs relevant checks and commits
  intended changes.
- Orca creates a separate Sentinel child worktree at that exact implementation
  commit. A fresh Sentinel session (Codex by default) reviews the actual
  base-to-head diff and tests.
- FAIL returns findings to the original Forge worker. Each revised commit gets a
  new independent Sentinel session, at most three development/QA cycles total.
- BLOCKED stops the loop. PASS leaves work ready for human approval.

Conductor follows [.agents/conductor.md](../.agents/conductor.md) and
[workflow.md](../.agents/workflow.md). Worker specs embed the original criteria,
project rules, [Forge](../.agents/forge.md) and [Sentinel](../.agents/sentinel.md)
instructions, so uncommitted workflow files need not exist in new worktrees.
All worktree creation goes through Orca. Setup hooks are skipped to avoid implicit
builds; missing dependencies may require explicit setup. No build is authorized by
starting this workflow. No automated merge, push, deployment or cleanup occurs.

Automation here means an instructed Orca coordinator follows the bounded loop;
it does not add a deterministic scheduler or a security sandbox beyond Orca and
provider permissions. Inspect the recorded evidence before accepting a result.

## Results and recovery

Conductor records Run/Task/Dispatch IDs, base/head commits, checks, QA findings,
revision cycles, blockers and workspaces in `.agents/reports/<workflow-id>.json`.
It saves worker specs beside the report. These files are ignored by Git. Preserve
them while a run is active. Workspaces remain available in Orca for review.

A successful launcher exit means a launch receipt was returned, not that the task
passed QA. Review receipt outcome and the final Conductor report. Missing checks
or a stale/unsupported QA verdict must be BLOCKED, never silently accepted.
If startup fails or its outcome is ambiguous, inspect the receipt; do not blindly
rerun and create duplicate coordinators. Use any Orca replay operation ID exactly
as directed. For worker failures Conductor loads Orca recovery instructions.
Do not use polling scripts, restart workers on silence, or delete active worktrees.

## Validation

```bash
python3 -m unittest discover -s scripts -p 'test_*.py'
bash -n scripts/agent-workflow.sh
```

Passing cases cover executable resolution, immutable base, original criteria/role
embedding, side-effect-free preview, config validation, Conductor engine, model
and effort selection with fallback and override, and no automatic retry.
Expected failing case: an empty task, missing base, invalid config or no
installed engine returns BLOCKED (exit 2) before any model starts. Failed launch receipts are surfaced without retrying.

Tests mock Orca agent launches. Installed Orca command help and actual local Git
base resolution are checked separately. They do not prove live provider access,
end-to-end worker notifications, or a future task's QA outcome. Validate the live
loop with a small, clearly scoped task before relying on it for major changes.
