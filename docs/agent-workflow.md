# Orca development and QA workflow

Claude performs development as Forge. Codex independently verifies as Sentinel.
A separate Conductor chat coordinates them through Orca's native worker/result
notifications. Fixed engines use their existing configured models and secure
authentication; this workflow adds no dynamic model routing or credentials.

This is development infrastructure supporting the roadmap in
[git-strategy.md](git-strategy.md). [AGENTS.md](../AGENTS.md) and project testing,
security, design, Testnet and human approval rules remain in force.

## Start a task

Prerequisites: Python 3, running Orca with this repository available, and configured,
authenticated Claude/Codex agents. The launcher checks local CLI presence and Orca
launch options. Workers may still report BLOCKED for authentication, permissions,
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

The launcher opens a fresh Codex Conductor in the caller's Orca workspace using
`agent launch`; it is not itself an unattended headless job or a polling daemon.
Follow the launch receipt to the chat/terminal that Orca started. The coordinator
creates an Orca Run when it dispatches Forge. Notifications resume its work after
each worker result. Keep Orca available and answer any necessary human approvals.
Provider usage follows your configured billing and access limits.

The executable is pinned in this order: ORCA_CLI_COMMAND, orca-dev when
ORCA_DEV_REPO_ROOT is set, orca-ide on Linux, otherwise orca. There is no fallback
to another executable if the chosen one fails. On Linux this avoids inadvertently
starting the GNOME screen reader. ORCA_CLI_COMMAND must be an executable path/name,
not a shell command with arguments.

## What happens automatically

- Conductor reviews project instructions, scope and acceptance criteria.
- Orca creates Forge's child worktree from the pinned base; Claude implements,
  runs relevant checks and commits intended changes.
- Orca creates a separate Sentinel child worktree at that exact implementation
  commit. A fresh Codex session reviews the actual base-to-head diff and tests.
- FAIL returns findings to the original Forge worker. Each revised commit gets a
  new independent Codex QA session, at most three development/QA cycles total.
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
embedding, side-effect-free preview, fixed engine launch arguments and no automatic
retry. Expected failing case: an empty task or missing base returns BLOCKED (exit 2)
before any model starts. Failed launch receipts are surfaced without retrying.

Tests mock Orca agent launches. Installed Orca command help and actual local Git
base resolution are checked separately. They do not prove live provider access,
end-to-end worker notifications, or a future task's QA outcome. Validate the live
loop with a small, clearly scoped task before relying on it for major changes.
