import contextlib
import io
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import orca_workflow as workflow


class WorkflowTests(unittest.TestCase):
    def test_executable_resolution(self):
        self.assertEqual(workflow.resolve_orca({'ORCA_CLI_COMMAND': '/session/orca'}, 'linux'), '/session/orca')
        self.assertEqual(workflow.resolve_orca({'ORCA_DEV_REPO_ROOT': '/dev'}, 'linux'), 'orca-dev')
        self.assertEqual(workflow.resolve_orca({}, 'linux'), 'orca-ide')
        self.assertEqual(workflow.resolve_orca({}, 'darwin'), 'orca')

    def test_base_is_pinned_and_not_shell_interpolated(self):
        result = subprocess.CompletedProcess([], 0, 'a' * 40 + '\n', '')
        with patch.object(workflow, 'invoke', return_value=result) as invoke:
            self.assertEqual(workflow.base_commit('feature/a'), 'a' * 40)
        self.assertEqual(invoke.call_args.args[0], ['git', 'rev-parse', '--verify', '--end-of-options', 'feature/a^{commit}'])

    def test_missing_base_blocks(self):
        with patch.object(workflow, 'invoke', return_value=subprocess.CompletedProcess([], 1, '', '')):
            with self.assertRaises(ValueError):
                workflow.base_commit('missing')

    def test_prompt_embeds_original_criteria_and_roles(self):
        task = 'Literal data: $(touch /tmp/unwanted) `example`\nAcceptance: no source edits.'
        roles = {name: (workflow.ROOT / name).read_text() for name in workflow.ROLE_FILES}
        prompt = workflow.make_prompt(Path('/tmp/task.md'), task, 'a' * 40, '/session/orca', 'test', roles)
        self.assertIn(task, prompt)
        self.assertIn('"forge_engine": "claude"', prompt)
        self.assertIn('"sentinel_engine": "codex"', prompt)
        self.assertIn('"maximum_cycles": 3', prompt)
        self.assertIn('fresh Codex session', prompt)
        self.assertIn('--base-branch <forge-head-sha>', prompt)
        self.assertIn('END YOUR TURN', prompt)
        for name in workflow.ROLE_FILES:
            self.assertIn(name, prompt)

    def test_dry_run_never_launches_agents(self):
        with tempfile.TemporaryDirectory() as directory:
            task = Path(directory) / 'task.md'
            task.write_text('Document a function. Acceptance: explain its behavior.')
            with patch.object(workflow, 'base_commit', return_value='b' * 40), patch.object(workflow, 'invoke') as invoke, contextlib.redirect_stdout(io.StringIO()) as output:
                self.assertEqual(workflow.launch(task, dry_run=True), 0)
            invoke.assert_not_called()
            self.assertIn('No implementation or QA has run yet', output.getvalue())

    def test_empty_task_blocks(self):
        with tempfile.TemporaryDirectory() as directory:
            task = Path(directory) / 'task.md'
            task.write_text('  ')
            with self.assertRaises(ValueError):
                workflow.launch(task, dry_run=True)

    def test_launch_arguments_preserve_task_as_data(self):
        with tempfile.TemporaryDirectory() as directory:
            task = Path(directory) / 'task.md'
            task.write_text('Fix `literal` $(not-a-command). Acceptance: tests pass.')
            results = [subprocess.CompletedProcess([], 0, '--agent --prompt --json', ''),
                       subprocess.CompletedProcess([], 0, '{"outcome":"structured"}', '')]
            with patch.object(workflow, 'base_commit', return_value='c' * 40), patch.object(workflow, 'resolve_orca', return_value='/session/orca'), patch.object(workflow.shutil, 'which', return_value='/installed'), patch.object(workflow, 'invoke', side_effect=results) as invoke, contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(workflow.launch(task), 0)
            args = invoke.call_args.args[0]
            self.assertEqual(args[:6], ['/session/orca', 'agent', 'launch', '--agent', 'codex', '--prompt'])
            self.assertIn('$(not-a-command)', args[6])
            self.assertNotIn('--model', args)
            self.assertNotIn('--effort', args)

    def test_launch_failure_does_not_retry(self):
        with tempfile.TemporaryDirectory() as directory:
            task = Path(directory) / 'task.md'
            task.write_text('Document behavior. Acceptance: docs accurate.')
            results = [subprocess.CompletedProcess([], 0, '--agent --prompt --json', ''),
                       subprocess.CompletedProcess([], 1, '{"failedStage":"launch"}', 'failure')]
            with patch.object(workflow, 'base_commit', return_value='d' * 40), patch.object(workflow.shutil, 'which', return_value='/installed'), patch.object(workflow, 'invoke', side_effect=results) as invoke, contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(workflow.launch(task), 1)
            self.assertEqual(invoke.call_count, 2)

    def test_missing_engine_blocks_before_launch(self):
        with tempfile.TemporaryDirectory() as directory:
            task = Path(directory) / 'task.md'
            task.write_text('Task with criteria.')
            with patch.object(workflow, 'base_commit', return_value='e' * 40), patch.object(workflow.shutil, 'which', side_effect=['/session/orca', None]), patch.object(workflow, 'invoke', return_value=subprocess.CompletedProcess([], 0, '--agent --prompt --json', '')) as invoke:
                with self.assertRaisesRegex(ValueError, 'claude'):
                    workflow.launch(task)
            self.assertEqual(invoke.call_count, 1)


if __name__ == '__main__':
    unittest.main()
