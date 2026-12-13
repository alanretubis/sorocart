# Fixed-engine Orca workflow

Conductor plans and coordinates; Forge develops; Sentinel independently verifies.
Engines and models per role, with ordered fallbacks, are in
.agents/workflow-config.json; conductor.md says when a fallback may be used. By
default Conductor is Claude Opus 5.5, Forge is Claude, and Sentinel is Codex.
This is event-driven agent orchestration, not a background shell polling service.
The coordinator's active Orca session owns the Run and receives notifications.

One initial development/QA cycle plus at most two revision/QA cycles are allowed.
Keep only one worker actively changing an implementation workspace. Each QA uses a
fresh Sentinel session and a separate Orca-created child worktree at the exact Forge
commit. Only committed changes from the chosen base are included. Never copy user
changes, reset or stash the parent checkout. Create/inspect workspaces with Orca;
never use raw git worktree or ad hoc checkouts. Git status, diff, log and ancestry
checks remain appropriate. Do not run setup hooks automatically: they may build.

Review AGENTS.md and docs/git-strategy.md first. This workflow is development
infrastructure supporting that roadmap; it does not authorize product scope changes.
Relevant domain docs and actual scripts/tools determine applicable verification.
Missing verification is BLOCKED. Preserve project security, Testnet, Docker, PWA,
test, branch and human-review requirements. Human approval is required for builds
and significant architecture decisions. No merge, push or deployment without specific human task authorization.

## Standing approval

Apply [AGENTS.md](../AGENTS.md#standing-approval-for-low-risk-agent-actions) to
Conductor, Forge and Sentinel. Routine reads, scoped edits, non-build checks,
locked dependency setup without lifecycle scripts and task coordination proceed
without repeated confirmation, subject to each role's write restrictions. This
does not authorize starting workers or changing engines outside the assigned
workflow. Include standing approval and any explicit task/build approvals in
worker specs. Relay existing approvals when workers ask; request a human decision
only for new scope or actions not already authorized. Runtime permission gates
remain enforced; never replace narrow permissions with Full Access.

## Durable report

Conductor writes the designated JSON report before dispatch, updates it after each
receipt/result and reads it when resuming. Specs are saved beside the report. It
contains no secrets or unnecessary source/transcripts. Do not commit reports/specs.
Use these fields and actual values, never fabricated placeholders:

- run_id, task_file, task_summary, classification, base_sha, parent_workspace
- status: RUNNING / FAIL / BLOCKED / READY_FOR_HUMAN_APPROVAL
- forge: engine, requested model/effort and the reason, Run/Task/Dispatch
  IDs, branch, worktree and committed head
- engine_switches: role, from/to option, cause and its evidence (receipt or result)
- cycles: cycle number, fresh Sentinel IDs/worktree and engine, reviewed
  base/head, QA verdict, qa_independence (full, or reduced when Sentinel shares
  Forge's engine), findings and commands/checks with evidence
- approvals: actual explicit human authorizations and their scope, if any
- blockers and retained workspace identifiers

Record the model and effort requested for each worker. Record the model actually
used only when the launch receipt/runtime identifies it; otherwise "not reported".
Conductor chooses Forge's option list once, from the task classification, at
dispatch. The only other change is an engine fallback under conductor.md's
Engine fallback rules; never switch because a task failed. Failed worker startup does not prove
provider unavailability or completed cleanup. Follow Orca recovery guidance.

A report is READY_FOR_HUMAN_APPROVAL only after independently evidenced PASS on the
latest committed head. It never means merged or released. A stopped coordinator
can resume from the report and Orca records; never relaunch blindly or infer worker
exit from silence. Workspaces are retained; cleanup is a separate human decision.
