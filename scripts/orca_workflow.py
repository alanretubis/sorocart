#!/usr/bin/env python3
"""Launch an Orca coordinator; Orca notifications own the worker lifecycle."""
import argparse
import datetime
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import uuid

ROOT = Path(__file__).resolve().parents[1]
ROLE_FILES = ('.agents/conductor.md', '.agents/forge.md', '.agents/sentinel.md',
              '.agents/workflow.md', 'AGENTS.md', 'docs/git-strategy.md', 'docs/testing.md')


def resolve_orca(env=None, platform=None):
    env = os.environ if env is None else env
    platform = sys.platform if platform is None else platform
    if env.get('ORCA_CLI_COMMAND'):
        return env['ORCA_CLI_COMMAND']
    if env.get('ORCA_DEV_REPO_ROOT'):
        return 'orca-dev'
    if platform.startswith('linux'):
        return 'orca-ide'
    return 'orca'


def invoke(args):
    return subprocess.run(args, cwd=ROOT, text=True, capture_output=True, check=False)


def base_commit(ref):
    result = invoke(['git', 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}'])
    if result.returncode:
        raise ValueError('Base ref is not an existing commit: ' + ref)
    return result.stdout.strip()


def make_prompt(task_path, task, base, executable, run_id, roles):
    report = ROOT / '.agents/reports' / (run_id + '.json')
    context = {
        'workflow_id': run_id, 'task_file': str(task_path),
        'parent_workspace': str(ROOT), 'base_sha': base,
        'orca_executable': executable, 'report_path': str(report),
        'spec_directory': str(report.parent), 'maximum_cycles': 3,
        'forge_engine': 'claude', 'sentinel_engine': 'codex',
    }
    # Embed everything: new worktrees may not contain uncommitted role files.
    sections = [
        'Act as Conductor. Execute this workflow using Orca orchestration. '
        'You are the coordinator, not a dispatched development or QA worker. '
        'No implementation or QA has run yet. Do not claim success from launch alone.',
        'LAUNCH CONTEXT\n' + json.dumps(context, indent=2),
        'ORIGINAL HUMAN TASK AND ACCEPTANCE CRITERIA\n' + task,
    ]
    sections += ['PROJECT/ROLE INSTRUCTIONS: ' + name + '\n' + text for name, text in roles.items()]
    return '\n\n'.join(sections)


def launch(task_path, base_ref='develop', dry_run=False):
    task_path = task_path.resolve()
    task = task_path.read_text()
    if not task.strip():
        raise ValueError('Task file must contain the task and acceptance criteria')
    if len(task.encode()) > 32_000:
        raise ValueError('Task file must be at most 32 KB; reference additional project docs')
    base = base_commit(base_ref)
    executable = resolve_orca()
    roles = {name: (ROOT / name).read_text() for name in ROLE_FILES}
    run_id = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + uuid.uuid4().hex[:8]
    prompt = make_prompt(task_path, task, base, executable, run_id, roles)
    if dry_run:
        print(prompt)
        return 0
    if not shutil.which(executable):
        raise ValueError('Selected Orca executable not found: ' + executable + '; no alternate executable attempted')
    # Match the live CLI rather than assuming commands/flags from documentation.
    help_result = invoke([executable, 'agent', 'launch', '--help'])
    if help_result.returncode or any(flag not in help_result.stdout for flag in ('--agent', '--prompt', '--json')):
        raise ValueError('Installed Orca does not expose the required agent launch options')
    for engine in ('claude', 'codex'):
        if not shutil.which(engine):
            raise ValueError('Required local engine missing: ' + engine)
    # No shell interpolation, model overrides, polling, permission bypass, or retries.
    result = invoke([executable, 'agent', 'launch', '--agent', 'codex', '--prompt', prompt, '--json'])
    if result.stdout:
        print(result.stdout, end='')
    if result.stderr:
        print(result.stderr, end='', file=sys.stderr)
    if result.returncode:
        print('Launch failed or is ambiguous. Do not rerun blindly; inspect the Orca receipt and use its recovery/replay instructions.', file=sys.stderr)
    else:
        print('\nCoordinator launch receipt received. Follow its outcome; task and QA results arrive in Orca.', file=sys.stderr)
    return result.returncode


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--task-file', required=True, type=Path)
    parser.add_argument('--base-ref', default='develop', help='Committed base (default: develop). Uncommitted changes are excluded.')
    parser.add_argument('--dry-run', action='store_true', help='Render the coordinator prompt without invoking Orca or any model')
    args = parser.parse_args()
    try:
        return launch(args.task_file, args.base_ref, args.dry_run)
    except (OSError, ValueError) as error:
        print('BLOCKED: ' + str(error), file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
