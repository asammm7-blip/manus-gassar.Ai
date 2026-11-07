#!/usr/bin/env python3
"""Validate immutable source commits and sync only to the authorized main."""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile

TARGET = 'https://github.com/asammm7-blip/manus-gassar.Ai.git'
ROOT = Path(__file__).resolve().parent.parent
BLOCKED = re.compile(r'(^|/)(?:node_modules|\.git|\.manus[^/]*|\.webdev|\.expo)(?:/|$)|(^|/)\.env(?:$|\.(?!example$|sample$))|\.(?:gguf|apk|aab|jks|p12|p8|pem|key|keystore)$', re.I)
SECRETS = re.compile(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|sk-[A-Za-z0-9_-]{32,}|AIza[A-Za-z0-9_-]{35}|AKIA[A-Z0-9]{16})\b')
CHECKS = ('check', 'test', 'test:sync', 'lint')
SHA = re.compile(r'^[a-f0-9]{40}$')


class SafetyError(RuntimeError):
    """Only fixed error codes reach the terminal or status file."""



def environment():
    # Do not pass provider/session secrets or Git command-line config injection to checks.
    keys = ('PATH', 'HOME', 'TMPDIR', 'LANG', 'LC_ALL', 'TZ')
    env = {key: os.environ[key] for key in keys if key in os.environ}
    env.update(CI='true', EXPO_NO_TELEMETRY='1', GIT_TERMINAL_PROMPT='0')
    return env


def run(args, cwd=None, timeout=180, binary=False, check=True):
    try:
        result = subprocess.run(args, cwd=cwd or ROOT, env=environment(),
                                capture_output=True, text=not binary, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise SafetyError('COMMAND_TIMEOUT') from None
    except OSError:
        raise SafetyError('COMMAND_UNAVAILABLE') from None
    if check and result.returncode:
        # Git/pnpm stderr may contain credentials, URLs, provider bodies or prompts.
        raise SafetyError('COMMAND_FAILED')
    return result if not check else (result.stdout if binary else result.stdout.strip())


def git(*args, binary=False):
    return run(['git', *args], binary=binary)


def verify_destination():
    for options in (('--all',), ('--push', '--all')):
        if git('remote', 'get-url', *options, 'github').splitlines() != [TARGET]:
            raise SafetyError('UNAUTHORIZED_DESTINATION')
    # get-url does not recognize a new remote supplied only with -c. Use an isolated
    # bare repository, preserving global config and copying ONLY effective URL rewrite rules.
    rules = run(['git', 'config', '--null', '--get-regexp', r'^url\..*\.(insteadof|pushinsteadof)$'],
                binary=True, check=False)
    if rules.returncode not in (0, 1):
        raise SafetyError('URL_RULES_UNAVAILABLE')
    with tempfile.TemporaryDirectory(prefix='gassar-url-') as temporary:
        folder = Path(temporary)
        run(['git', 'init', '--bare', str(folder)])
        run(['git', 'config', '--file', str(folder / 'config'), 'remote.literal.url', TARGET])
        for entry in rules.stdout.split(b'\0'):
            if entry:
                key, value = entry.decode('utf-8').split('\n', 1)
                run(['git', 'config', '--file', str(folder / 'config'), '--add', key, value])
        for options in (('--all',), ('--push', '--all')):
            expanded = run(['git', 'remote', 'get-url', *options, 'literal'], cwd=folder)
            if expanded.splitlines() != [TARGET]:
                raise SafetyError('UNAUTHORIZED_URL_REWRITE')


def require_source(sha):
    verify_destination()
    if git('branch', '--show-current') != 'main':
        raise SafetyError('MAIN_REQUIRED')
    if git('rev-parse', 'HEAD') != sha:
        raise SafetyError('HEAD_CHANGED')
    if git('status', '--porcelain', '--untracked-files=normal'):
        raise SafetyError('WORKTREE_NOT_COMPLETE')


def scan_tree(ref):
    manifest = {}
    # No symlink can make the snapshot read mutable worktree files or outside secrets.
    for entry in git('ls-tree', '-rz', ref, binary=True).split(b'\0'):
        if not entry:
            continue
        metadata, raw_name = entry.split(b'\t', 1)
        mode, kind, oid = metadata.decode('ascii').split()
        name = raw_name.decode('utf-8', errors='replace')
        if mode not in ('100644', '100755') or kind != 'blob':
            raise SafetyError('NON_REGULAR_SOURCE')
        scan_blob(oid, name)
        manifest[name] = oid
    return manifest


def scan_blob(oid, name=''):
    if BLOCKED.search(name):
        raise SafetyError('SENSITIVE_PATH')
    if int(git('cat-file', '-s', oid)) > 20 * 1024 * 1024:
        raise SafetyError('SOURCE_SIZE_LIMIT')
    if SECRETS.search(git('cat-file', 'blob', oid, binary=True)):
        raise SafetyError('CREDENTIAL_IN_SOURCE')


def scan_outgoing(base, head):
    # Canonical tree paths also catch quoted/newline historical filenames and links.
    for commit in git('rev-list', f'{base}..{head}').splitlines():
        scan_tree(commit)
    # rev-list includes deleted historical blobs, not only the final tree/diff.
    for line in git('rev-list', '--objects', f'{base}..{head}').splitlines():
        oid, _, name = line.partition(' ')
        kind = git('cat-file', '-t', oid)
        if kind == 'blob':
            scan_blob(oid, name)
        elif kind in ('commit', 'tag'):
            if SECRETS.search(git('cat-file', kind, oid, binary=True)):
                raise SafetyError('CREDENTIAL_IN_COMMIT_METADATA')


def status_write(git_dir, state, sha, mode, checks=(), code=None, remote_sha=None):
    value = {'schemaVersion': 1, 'state': state, 'timestamp': datetime.now(timezone.utc).isoformat(),
             'sha': sha, 'mode': mode, 'target': TARGET, 'branch': 'main',
             'checks': list(checks), 'errorCode': code, 'remoteSha': remote_sha}
    temp = git_dir / 'gassar-sync-status.json.tmp'
    temp.write_text(json.dumps(value, indent=2) + '\n', encoding='utf-8')
    os.chmod(temp, 0o600)
    temp.replace(git_dir / 'gassar-sync-status.json')
    # Clear the legacy success-only status: a later failure must not display stale success.
    (git_dir / 'gassar-sync-status.txt').unlink(missing_ok=True)


@contextmanager
def source_snapshot(sha, git_dir):
    with tempfile.TemporaryDirectory(prefix='gassar-check-', dir=git_dir) as temporary:
        snapshot = Path(temporary)
        archive = git('archive', '--format=tar', sha, binary=True)
        with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
            for member in tar.getmembers():
                if not member.isfile() and not member.isdir():
                    raise SafetyError('NON_REGULAR_SOURCE')
                if member.name.startswith('/') or '..' in Path(member.name).parts:
                    raise SafetyError('INVALID_ARCHIVE_PATH')
            tar.extractall(snapshot, filter='data')
        files = [path for path in snapshot.rglob('*') if path.is_file()]
        manifest = scan_tree(sha)
        expected = {name: hashlib.sha256(git('cat-file', 'blob', oid, binary=True)).hexdigest()
                    for name, oid in manifest.items()}
        if {str(path.relative_to(snapshot)) for path in files} != set(expected):
            raise SafetyError('SNAPSHOT_FILE_SET_MISMATCH')
        assert_snapshot(snapshot, expected)
        for path in files:
            # No shared node_modules symlink, no live source tree, no Git hooks inside snapshot.
            path.chmod(0o555 if os.access(path, os.X_OK) else 0o444)
        try:
            yield snapshot, expected
        finally:
            for path in files:
                if path.exists():
                    path.chmod(0o644)


def assert_snapshot(snapshot, expected):
    for name, digest in expected.items():
        path = snapshot / name
        if not path.is_file() or path.is_symlink() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise SafetyError('SNAPSHOT_CHANGED')


def check_snapshot(sha, git_dir, on_check):
    with source_snapshot(sha, git_dir) as (snapshot, expected):
        package = json.loads((snapshot / 'package.json').read_text())
        manager = package.get('packageManager', '')
        if not re.fullmatch(r'pnpm@\d+\.\d+\.\d+', manager):
            raise SafetyError('PINNED_PNPM_REQUIRED')
        if run(['pnpm', '--version']) != manager.split('@')[1]:
            raise SafetyError('PNPM_VERSION_MISMATCH')
        if not (snapshot / 'pnpm-lock.yaml').is_file():
            raise SafetyError('LOCKFILE_REQUIRED')
        # Offline cache only. Missing cache fails closed; never resolves a newer graph or runs postinstall.
        # Native artifacts/postinstall are verified by the separate native release stage, not this JS gate.
        try:
            run(['pnpm', 'install', '--offline', '--frozen-lockfile', '--ignore-scripts'], cwd=snapshot, timeout=300)
        except SafetyError:
            raise SafetyError('LOCKED_OFFLINE_INSTALL_FAILED') from None
        assert_snapshot(snapshot, expected)
        for command in CHECKS:
            print(f'Gassar sync: checking immutable {sha} / {command}', flush=True)
            try:
                run(['pnpm', command], cwd=snapshot, timeout=600)
            except SafetyError:
                raise SafetyError('CHECK_FAILED_' + command.upper().replace(':', '_')) from None
            assert_snapshot(snapshot, expected)
            on_check(command)


def gh_git(*args):
    verify_destination()  # Revalidate all expanded URLs before EVERY network operation.
    return git('-c', 'core.hooksPath=/dev/null', '-c', 'credential.helper=',
               '-c', 'credential.helper=!gh auth git-credential',
               '-c', 'http.followRedirects=false', *args)


def synchronize(mode='sync', preflight_error=None):
    git_dir = Path(git('rev-parse', '--absolute-git-dir'))
    sha = git('rev-parse', 'HEAD')
    if not SHA.fullmatch(sha):
        raise SafetyError('INVALID_SHA')
    with (git_dir / 'gassar-sync.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SafetyError('SYNC_BUSY')
        checks = []
        status_write(git_dir, 'running', sha, mode)
        try:
            if preflight_error:
                raise SafetyError(preflight_error)
            require_source(sha)
            scan_tree(sha)
            if mode == 'verify-only':
                status_write(git_dir, 'validated-local', sha, mode)
                return sha
            def checked(command):
                checks.append(command)
                status_write(git_dir, 'running', sha, mode, checks)
            check_snapshot(sha, git_dir, checked)
            require_source(sha)
            gh_git('fetch', '--no-tags', TARGET, 'refs/heads/main')
            remote_sha = git('rev-parse', 'FETCH_HEAD')
            if not SHA.fullmatch(remote_sha):
                raise SafetyError('INVALID_REMOTE_SHA')
            ancestor = run(['git', 'merge-base', '--is-ancestor', remote_sha, sha], check=False)
            if ancestor.returncode != 0:
                raise SafetyError('REMOTE_CONFLICT_REQUIRES_EXPLICIT_MERGE')
            scan_outgoing(remote_sha, sha)
            require_source(sha)
            if mode == 'dry-run':
                status_write(git_dir, 'validated-not-pushed', sha, mode, checks, remote_sha=remote_sha)
                return sha
            gh_git('push', TARGET, f'{sha}:refs/heads/main')
            response = gh_git('ls-remote', TARGET, 'refs/heads/main').splitlines()
            if len(response) != 1 or response[0].split() != [sha, 'refs/heads/main']:
                raise SafetyError('REMOTE_SHA_MISMATCH')
            # If editing or HEAD changed during transport, do not call the current worktree synchronized.
            require_source(sha)
            status_write(git_dir, 'success', sha, mode, checks, remote_sha=sha)
            print(f'Gassar sync: verified {sha} on authorized main.', flush=True)
            return sha
        except Exception as error:
            code = str(error) if isinstance(error, SafetyError) else 'INTERNAL_FAILURE'
            status_write(git_dir, 'failure', sha, mode, checks, code=code)
            raise SafetyError(code) from None


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--verify-only', action='store_true', help='Local validation only, not a release attestation')
    parser.add_argument('--destination-only', action='store_true', help='Installer destination validation; no status attestation')
    args, unknown = parser.parse_known_args(argv)
    if unknown or sum((args.dry_run, args.verify_only, args.destination_only)) > 1:
        synchronize(preflight_error='UNSUPPORTED_ARGUMENT')  # No --skip-checks bypass or stale success.
        return 1
    if args.destination_only:
        verify_destination()
        return 0
    synchronize('dry-run' if args.dry_run else 'verify-only' if args.verify_only else 'sync')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as error:
        code = str(error) if isinstance(error, SafetyError) else 'INTERNAL_FAILURE'
        print(f'Gassar sync stopped safely: {code}', file=sys.stderr)
        sys.exit(1)
