import fcntl
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

REPO = Path(__file__).resolve().parents[1]
SOURCE = REPO / 'scripts/github-sync.py'
TARGET = 'https://github.com/asammm7-blip/manus-gassar.Ai.git'


class GitSyncSafety(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        (self.root / 'scripts').mkdir()
        shutil.copy(SOURCE, self.root / 'scripts/github-sync.py')
        shutil.copy(REPO / 'scripts/install-github-sync.mjs', self.root / 'scripts')
        (self.root / '.githooks').mkdir()
        shutil.copy(REPO / '.githooks/post-commit', self.root / '.githooks/post-commit')
        spec = importlib.util.spec_from_file_location('sync_under_test', self.root / 'scripts/github-sync.py')
        self.sync = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.sync)
        self.git('init', '-b', 'main')
        self.git('config', 'user.name', 'Test')
        self.git('config', 'user.email', 'test@example.invalid')
        self.git('remote', 'add', 'origin', 'https://example.invalid/preserved.git')
        self.git('remote', 'add', 'github', TARGET)
        (self.root / 'app.txt').write_text('safe committed source')
        (self.root / 'package.json').write_text(json.dumps({'packageManager': 'pnpm@9.12.0'}))
        (self.root / 'pnpm-lock.yaml').write_text('lockfileVersion: 9.0\n')
        self.commit()
        self.base = self.git('rev-parse', 'HEAD')
        self.git_dir = self.root / '.git'
        self.bare = self.root / 'transport.git'
        subprocess.run(['git', 'clone', '--bare', str(self.root), str(self.bare)], check=True, capture_output=True)
        self.git('config', 'core.excludesfile', str(self.root / '.git/ignore-test'))
        (self.root / '.git/ignore-test').write_text('transport.git/\n')
        self.transfers = []
        self.checked = []

    def tearDown(self):
        self.temp.cleanup()

    def git(self, *args):
        return subprocess.check_output(['git', *args], cwd=self.root, stderr=subprocess.DEVNULL).decode().strip()

    def commit(self, message='safe test commit'):
        self.git('add', '.')
        self.git('commit', '-m', message)

    def status(self):
        return json.loads((self.git_dir / 'gassar-sync-status.json').read_text())

    def verify(self, *args):
        return subprocess.run(['python3', 'scripts/github-sync.py', *(args or ('--verify-only',))],
                              cwd=self.root, capture_output=True, text=True)

    def transport(self, *args):
        # Production orchestration is imported; only network transport changes to an authorized temp bare repo.
        self.sync.verify_destination()
        self.transfers.append(args)
        self.assertEqual(args[1] if args[0] != 'fetch' else args[2], TARGET)
        if args[0] == 'fetch':
            return self.git('fetch', '--no-tags', str(self.bare), 'refs/heads/main')
        if args[0] == 'push':
            self.assertEqual(args, ('push', TARGET, f'{self.git("rev-parse", "HEAD")}:refs/heads/main'))
            return self.git('-c', 'core.hooksPath=/dev/null', 'push', str(self.bare), args[2])
        if args[0] == 'ls-remote':
            return self.git('ls-remote', str(self.bare), 'refs/heads/main')
        raise AssertionError('Unexpected transfer')

    def checks(self, sha, git_dir, on_check):
        with self.sync.source_snapshot(sha, git_dir) as (snapshot, expected):
            self.assertNotEqual(snapshot, self.root)
            self.assertFalse((snapshot / '.git').exists())
            self.assertEqual((snapshot / 'app.txt').read_text(), 'safe committed source')
            for command in self.sync.CHECKS:
                self.checked.append(command)
                self.sync.assert_snapshot(snapshot, expected)
                on_check(command)

    def perform(self, mode='sync', checks=None, transport=None):
        with patch.object(self.sync, 'check_snapshot', side_effect=checks or self.checks), \
             patch.object(self.sync, 'gh_git', side_effect=transport or self.transport):
            return self.sync.synchronize(mode)

    def assert_no_transfer(self):
        with patch.object(self.sync, 'gh_git') as network:
            with self.assertRaises(self.sync.SafetyError):
                self.sync.synchronize()
            network.assert_not_called()

    def test_safe_tree_is_only_local_validation(self):
        self.assertEqual(self.verify().returncode, 0)
        self.assertEqual(self.status()['state'], 'validated-local')
        self.assertEqual(self.status()['checks'], [])
        self.assertIsNone(self.status()['remoteSha'])

    def test_wrong_remote(self):
        self.git('remote', 'set-url', 'github', 'https://github.com/other/repo.git')
        self.assert_no_transfer()

    def test_multiple_push_urls_rejected(self):
        self.git('config', '--add', 'remote.github.pushurl', TARGET)
        self.git('config', '--add', 'remote.github.pushurl', 'https://example.invalid/second.git')
        self.assert_no_transfer()

    def test_duplicate_push_urls_are_not_sole_destination(self):
        for _ in range(2):
            self.git('config', '--add', 'remote.github.pushurl', TARGET)
        self.assert_no_transfer()

    def test_multiple_fetch_urls_without_pushurl(self):
        self.git('config', '--add', 'remote.github.url', 'https://example.invalid/second.git')
        self.assert_no_transfer()

    def test_multiple_fetch_urls_even_with_safe_pushurl(self):
        self.git('config', 'remote.github.pushurl', TARGET)
        self.git('config', '--add', 'remote.github.url', 'https://example.invalid/second.git')
        self.assert_no_transfer()

    def test_instead_of_unsafe_expansion(self):
        self.git('config', 'url.https://example.invalid/.insteadOf', 'https://github.com/')
        self.assert_no_transfer()

    def test_push_instead_of_unsafe_expansion(self):
        self.git('config', 'url.https://example.invalid/.pushInsteadOf', 'https://github.com/')
        self.assert_no_transfer()

    def test_expanded_safe_alias_accepted_but_transport_is_literal(self):
        self.git('remote', 'set-url', 'github', 'gassar:')
        self.git('config', f'url.{TARGET}.insteadOf', 'gassar:')
        self.perform()
        self.assertTrue(all(TARGET in args for args in self.transfers))

    def test_literal_push_rewrite_rejected_despite_safe_remote_pushurl(self):
        self.git('config', 'remote.github.pushurl', TARGET)
        self.git('config', 'url.https://example.invalid/.pushInsteadOf', 'https://github.com/')
        self.assertEqual(self.git('remote', 'get-url', '--push', 'github'), TARGET)
        self.assert_no_transfer()

    def test_wrong_branch(self):
        self.git('checkout', '-b', 'other')
        self.assert_no_transfer()

    def test_dirty_tracked_file(self):
        (self.root / 'app.txt').write_text('unfinished')
        self.assert_no_transfer()

    def test_untracked_work_is_not_complete(self):
        (self.root / 'unfinished.txt').write_text('unfinished')
        self.assert_no_transfer()

    def test_environment_file(self):
        (self.root / '.env').write_text('SECRET=example')
        self.commit()
        self.assert_no_transfer()

    def test_credential_content_is_redacted(self):
        secret = 'gh' + 'p_' + 'X' * 40
        (self.root / 'app.txt').write_text(secret)
        self.commit()
        result = self.verify()
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn(secret, result.stderr)
        self.assertNotIn(secret, json.dumps(self.status()))

    def test_gguf_is_blocked(self):
        (self.root / 'weights.gguf').write_text('binary')
        self.commit()
        self.assert_no_transfer()

    def test_symlink_cannot_escape_snapshot(self):
        (self.root / 'external.txt').symlink_to('/etc/passwd')
        self.commit()
        self.assert_no_transfer()

    def test_real_bare_push_sha_and_status(self):
        (self.root / 'safe.txt').write_text('complete change')
        self.commit()
        sha = self.perform()
        remote = self.git('ls-remote', str(self.bare), 'refs/heads/main').split()[0]
        self.assertEqual(remote, sha)
        self.assertEqual(self.checked, list(self.sync.CHECKS))
        self.assertEqual(self.status()['state'], 'success')
        self.assertEqual(self.status()['remoteSha'], sha)
        self.assertIn('timestamp', self.status())
        self.assertEqual((self.git_dir / 'gassar-sync-status.json').stat().st_mode & 0o777, 0o600)

    def test_deleted_secret_in_outgoing_history(self):
        (self.root / 'old.txt').write_text('gh' + 'p_' + 'X' * 40)
        self.commit()
        (self.root / 'old.txt').unlink()
        self.commit()
        with self.assertRaisesRegex(self.sync.SafetyError, 'CREDENTIAL_IN_SOURCE'):
            self.perform()
        self.assertEqual([args[0] for args in self.transfers], ['fetch'])

    def test_deleted_sensitive_path_in_outgoing_history(self):
        (self.root / '.env').write_text('example')
        self.commit()
        (self.root / '.env').unlink()
        self.commit()
        with self.assertRaisesRegex(self.sync.SafetyError, 'SENSITIVE_PATH'):
            self.perform()
        self.assertEqual([args[0] for args in self.transfers], ['fetch'])

    def test_commit_message_secret_in_outgoing_history(self):
        secret = 'gh' + 'p_' + 'X' * 40
        (self.root / 'safe.txt').write_text('safe')
        self.commit(secret)
        with self.assertRaisesRegex(self.sync.SafetyError, 'CREDENTIAL_IN_COMMIT_METADATA'):
            self.perform()
        self.assertNotIn(secret, json.dumps(self.status()))
        self.assertEqual([args[0] for args in self.transfers], ['fetch'])

    def test_head_changed_during_checks(self):
        def mutate(sha, git_dir, on_check):
            self.checks(sha, git_dir, on_check)
            (self.root / 'safe.txt').write_text('new head')
            self.commit()
        with self.assertRaisesRegex(self.sync.SafetyError, 'HEAD_CHANGED'):
            self.perform(checks=mutate)
        self.assertEqual(self.transfers, [])

    def test_live_worktree_race_never_checks_mutable_content(self):
        def mutate(sha, git_dir, on_check):
            (self.root / 'app.txt').write_text('new content that would pass a different test')
            self.checks(sha, git_dir, on_check)
        with self.assertRaisesRegex(self.sync.SafetyError, 'WORKTREE_NOT_COMPLETE'):
            self.perform(checks=mutate)
        self.assertEqual(self.transfers, [])

    def test_archive_attributes_cannot_omit_committed_source(self):
        (self.root / '.gitattributes').write_text('app.txt export-ignore\n')
        self.commit()
        with self.assertRaisesRegex(self.sync.SafetyError, 'SNAPSHOT_FILE_SET_MISMATCH'):
            self.perform()
        self.assertEqual(self.transfers, [])

    def test_snapshot_mutation_is_detected(self):
        with self.sync.source_snapshot(self.base, self.git_dir) as (snapshot, expected):
            path = snapshot / 'app.txt'
            path.chmod(0o644)
            path.write_text('modified')
            with self.assertRaisesRegex(self.sync.SafetyError, 'SNAPSHOT_CHANGED'):
                self.sync.assert_snapshot(snapshot, expected)
        self.assertFalse(snapshot.exists())

    def test_skip_checks_is_rejected_without_verification(self):
        result = self.verify('--skip-checks')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('UNSUPPORTED_ARGUMENT', result.stderr)
        self.assertEqual(self.status()['state'], 'failure')
        self.assertEqual(self.status()['errorCode'], 'UNSUPPORTED_ARGUMENT')

    def test_legacy_skip_environment_does_not_disable_hook(self):
        body = (REPO / '.githooks/post-commit').read_text()
        self.assertNotIn('GASSAR_SKIP_SYNC', body)
        self.assertIn('python3 scripts/github-sync.py', body)

    def test_failed_check_prevents_network_and_invalidates_old_success(self):
        self.perform()
        self.transfers.clear()
        def fail(*_):
            raise RuntimeError('secret-provider-body-must-not-leak')
        with self.assertRaisesRegex(self.sync.SafetyError, 'INTERNAL_FAILURE'):
            self.perform(checks=fail)
        self.assertEqual(self.transfers, [])
        self.assertEqual(self.status()['state'], 'failure')
        self.assertNotIn('secret-provider-body', json.dumps(self.status()))

    def test_real_check_runner_locked_graph_and_all_commands(self):
        original = self.sync.run
        calls = []
        def command(args, **kwargs):
            if args[0] == 'pnpm':
                calls.append((args, kwargs.get('cwd')))
                return '9.12.0' if args == ['pnpm', '--version'] else ''
            return original(args, **kwargs)
        with patch.object(self.sync, 'run', side_effect=command):
            done = []
            self.sync.check_snapshot(self.base, self.git_dir, done.append)
        self.assertEqual(done, list(self.sync.CHECKS))
        self.assertEqual(calls[1][0], ['pnpm', 'install', '--offline', '--frozen-lockfile', '--ignore-scripts'])
        self.assertTrue(all(cwd != self.root for _, cwd in calls[1:]))
        self.assertEqual([args for args, _ in calls[2:]], [['pnpm', name] for name in self.sync.CHECKS])

    def test_lock_contention_does_not_overwrite_owner_status(self):
        self.perform()
        before = self.status()
        with (self.git_dir / 'gassar-sync.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            with self.assertRaisesRegex(self.sync.SafetyError, 'SYNC_BUSY'):
                self.perform()
        self.assertEqual(self.status(), before)

    def test_remote_conflict_preserved_no_force(self):
        clone = self.root / '.git/remote-work'
        subprocess.run(['git', 'clone', str(self.bare), str(clone)], check=True, capture_output=True)
        for args in (('config', 'user.name', 'Test'), ('config', 'user.email', 'test@example.invalid')):
            subprocess.run(['git', *args], cwd=clone, check=True, capture_output=True)
        (clone / 'remote.txt').write_text('remote user work')
        for args in (('add', '.'), ('commit', '-m', 'remote'), ('push',)):
            subprocess.run(['git', *args], cwd=clone, check=True, capture_output=True)
        with self.assertRaisesRegex(self.sync.SafetyError, 'REMOTE_CONFLICT'):
            self.perform()
        self.assertEqual([args[0] for args in self.transfers], ['fetch'])

    def test_push_failure_status_and_retry(self):
        def fail(*args):
            if args[0] == 'push':
                raise RuntimeError('transport secret')
            return self.transport(*args)
        with self.assertRaises(self.sync.SafetyError):
            self.perform(transport=fail)
        self.assertEqual(self.status()['state'], 'failure')
        self.perform()
        self.assertEqual(self.status()['state'], 'success')

    def test_remote_verification_mismatch_not_success(self):
        def mismatch(*args):
            if args[0] == 'ls-remote':
                return self.base + '\trefs/heads/main'
            return self.transport(*args)
        (self.root / 'safe.txt').write_text('complete')
        self.commit()
        with self.assertRaisesRegex(self.sync.SafetyError, 'REMOTE_SHA_MISMATCH'):
            self.perform(transport=mismatch)
        self.assertEqual(self.status()['state'], 'failure')

    def test_dry_run_does_not_claim_synced(self):
        self.perform('dry-run')
        self.assertEqual([args[0] for args in self.transfers], ['fetch'])
        self.assertEqual(self.status()['state'], 'validated-not-pushed')

    def test_production_transport_explicit_and_no_hook_redirect(self):
        with patch.object(self.sync, 'verify_destination'), patch.object(self.sync, 'git', return_value='') as command:
            self.sync.gh_git('push', TARGET, f'{self.base}:refs/heads/main')
        actual = command.call_args.args
        self.assertIn('core.hooksPath=/dev/null', actual)
        self.assertIn('http.followRedirects=false', actual)
        self.assertEqual(actual[-3:], ('push', TARGET, f'{self.base}:refs/heads/main'))
        self.assertNotIn('--force', actual)

    def test_installer_refuses_multiple_urls_preserves_origin(self):
        self.git('config', '--add', 'remote.github.pushurl', TARGET)
        self.git('config', '--add', 'remote.github.pushurl', 'https://example.invalid/second.git')
        result = subprocess.run(['node', 'scripts/install-github-sync.mjs'], cwd=self.root, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.git('remote', 'get-url', 'origin'), 'https://example.invalid/preserved.git')

    def test_installer_refuses_existing_configured_hooks(self):
        self.git('config', '--local', 'core.hooksPath', '.other-hooks')
        result = subprocess.run(['node', 'scripts/install-github-sync.mjs'], cwd=self.root, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.git('config', '--local', '--get', 'core.hooksPath'), '.other-hooks')

    def test_installer_refuses_existing_standard_hook(self):
        (self.git_dir / 'hooks/post-commit').write_text('#!/bin/sh\nexit 0\n')
        result = subprocess.run(['node', 'scripts/install-github-sync.mjs'], cwd=self.root, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertTrue((self.git_dir / 'hooks/post-commit').exists())

    def test_installer_enables_only_local_hook(self):
        result = subprocess.run(['node', 'scripts/install-github-sync.mjs'], cwd=self.root, capture_output=True)
        self.assertEqual(result.returncode, 0)
        self.assertEqual(self.git('config', '--local', '--get', 'core.hooksPath'), '.githooks')
        self.assertEqual(self.git('remote', 'get-url', 'origin'), 'https://example.invalid/preserved.git')

    def test_environment_does_not_pass_provider_secrets_or_git_injection(self):
        with patch.dict('os.environ', {'OPENAI_API_KEY': 'synthetic', 'GIT_CONFIG_COUNT': '9'}):
            env = self.sync.environment()
        self.assertNotIn('OPENAI_API_KEY', env)
        self.assertNotIn('GIT_CONFIG_COUNT', env)
        self.assertEqual(env['CI'], 'true')


if __name__ == '__main__':
    unittest.main()
