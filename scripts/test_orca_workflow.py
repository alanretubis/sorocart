import contextlib
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import orca_workflow as workflow

HELP = '--agent --prompt --model --effort --json'


def installed(*engines):
    """Fake shutil.which: the Orca executable plus the named engines are on PATH."""
    return lambda name: '/installed/' + name if name in engines or 'orca' in name else None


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
        config = workflow.load_config()
        conductor = config['roles']['conductor'][0]
        prompt = workflow.make_prompt(Path('/tmp/task.md'), task, 'a' * 40, '/session/orca', 'test', roles,
                                      config, conductor, [])
        self.assertIn(task, prompt)
        self.assertIn('"workflow_config"', prompt)
        self.assertIn('"missing_engines": []', prompt)
        self.assertIn('"maximum_cycles": 3', prompt)
        self.assertIn('Engine fallback', prompt)
        self.assertIn('fresh Sentinel session', prompt)
        self.assertIn('--base-branch <forge-head-sha>', prompt)
        self.assertIn('END YOUR TURN', prompt)
        for name in workflow.ROLE_FILES:
            self.assertIn(name, prompt)

    def test_dry_run_never_launches_agents(self):
        with tempfile.TemporaryDirectory() as directory:
            task = Path(directory) / 'task.md'
            task.write_text('Document a function. Acceptance: explain its behavior.')
            with patch.object(workflow, 'base_commit', return_value='b' * 40), patch.object(workflow.shutil, 'which', side_effect=installed('claude', 'codex')), patch.object(workflow, 'invoke') as invoke, contextlib.redirect_stdout(io.StringIO()) as output:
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
            results = [subprocess.CompletedProcess([], 0, HELP, ''),
                       subprocess.CompletedProcess([], 0, '{"outcome":"structured"}', '')]
            with patch.object(workflow, 'base_commit', return_value='c' * 40), patch.object(workflow, 'resolve_orca', return_value='/session/orca'), patch.object(workflow.shutil, 'which', side_effect=installed('claude', 'codex')), patch.object(workflow, 'invoke', side_effect=results) as invoke, contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(workflow.launch(task), 0)
            args = invoke.call_args.args[0]
            self.assertEqual(args[:10], ['/session/orca', 'agent', 'launch', '--agent', 'claude',
                                         '--model', 'claude-opus-5-5', '--effort', 'high', '--prompt'])
            self.assertIn('$(not-a-command)', args[10])
            self.assertEqual(args[-1], '--json')

    def test_launch_failure_does_not_retry(self):
        with tempfile.TemporaryDirectory() as directory:
            task = Path(directory) / 'task.md'
            task.write_text('Document behavior. Acceptance: docs accurate.')
            results = [subprocess.CompletedProcess([], 0, HELP, ''),
                       subprocess.CompletedProcess([], 1, '{"failedStage":"launch"}', 'failure')]
            with patch.object(workflow, 'base_commit', return_value='d' * 40), patch.object(workflow.shutil, 'which', side_effect=installed('claude', 'codex')), patch.object(workflow, 'invoke', side_effect=results) as invoke, contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(workflow.launch(task), 1)
            self.assertEqual(invoke.call_count, 2)

    def _launch(self, engines, **kwargs):
        """Launch with the given engines installed; return (exit code, launch args, prompt)."""
        with tempfile.TemporaryDirectory() as directory:
            task = Path(directory) / 'task.md'
            task.write_text('Task with criteria.')
            results = [subprocess.CompletedProcess([], 0, HELP, ''), subprocess.CompletedProcess([], 0, '{}', '')]
            with patch.object(workflow, 'base_commit', return_value='e' * 40), patch.object(workflow, 'resolve_orca', return_value='/session/orca'), patch.object(workflow.shutil, 'which', side_effect=installed(*engines)), patch.object(workflow, 'invoke', side_effect=results) as invoke, contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                code = workflow.launch(task, **kwargs)
            args = invoke.call_args.args[0]
            return code, args[:args.index('--prompt')], args[args.index('--prompt') + 1]

    def test_fallback_conductor_when_primary_engine_missing(self):
        code, args, prompt = self._launch(['codex'])
        self.assertEqual(code, 0)
        self.assertEqual(args[3:], ['--agent', 'codex', '--model', 'gpt-6.2-sol', '--effort', 'high'])
        self.assertIn('"missing_engines": [\n    "claude"\n  ]', prompt)

    def test_conductor_engine_override(self):
        _, args, _ = self._launch(['claude', 'codex'], conductor_engine='codex')
        self.assertEqual(args[4], 'codex')

    def test_override_to_missing_engine_blocks(self):
        with self.assertRaisesRegex(ValueError, 'not installed: codex'):
            self._launch(['claude'], conductor_engine='codex')

    def test_no_installed_engine_blocks_before_launch(self):
        with patch.object(workflow, 'invoke') as invoke:
            with tempfile.TemporaryDirectory() as directory:
                task = Path(directory) / 'task.md'
                task.write_text('Task with criteria.')
                with patch.object(workflow, 'base_commit', return_value='e' * 40), patch.object(workflow.shutil, 'which', side_effect=installed()):
                    with self.assertRaisesRegex(ValueError, 'No installed engine'):
                        workflow.launch(task)
        invoke.assert_not_called()

    def test_config_lists_fallbacks_across_engines(self):
        config = workflow.load_config()
        for role, options in workflow.role_option_lists(config).items():
            self.assertGreaterEqual(len({option['engine'] for option in options}), 2, role)

    def test_invalid_config_blocks(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'config.json'
            path.write_text(json.dumps({'max_cycles': 3, 'roles': {'conductor': [], 'forge': {}, 'sentinel': []}}))
            with self.assertRaisesRegex(ValueError, 'roles.conductor'):
                workflow.load_config(path)
            path.write_text('{not json')
            with self.assertRaisesRegex(ValueError, 'not valid JSON'):
                workflow.load_config(path)


if __name__ == '__main__':
    unittest.main()
