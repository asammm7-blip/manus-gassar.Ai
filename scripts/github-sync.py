#!/usr/bin/env python3
"""Synchronize verified commits only to the explicitly authorized Gassar.AI repo."""
import argparse
import fcntl
import os
from pathlib import Path
import re
import subprocess
import sys

TARGET = 'https://github.com/asammm7-blip/manus-gassar.Ai.git'
ROOT = Path(__file__).resolve().parent.parent
BLOCKED = re.compile(r'(^|/)(?:node_modules|\.git|\.manus[^/]*|\.webdev|\.expo)(?:/|$)|(^|/)\.env(?:$|\.(?!example$|sample$))|\.(?:gguf|apk|aab|jks|p12|p8|pem|key|keystore)$', re.I)
SECRETS = re.compile(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|sk-[A-Za-z0-9_-]{32,}|AIza[A-Za-z0-9_-]{35}|AKIA[A-Z0-9]{16})\b')

def run(args, capture=True, timeout=120, check=True):
    result = subprocess.run(args, cwd=ROOT, capture_output=capture, text=True, timeout=timeout)
    if check and result.returncode:
        raise RuntimeError(f'{args[0]} failed (exit {result.returncode})' + (f': {result.stderr.strip()}' if capture else ''))
    return result.stdout.strip() if capture else result.returncode

def git(*args):
    return run(['git', *args])

def scan_tree(ref='HEAD'):
    names = git('ls-tree', '-r', '--name-only', ref).splitlines()
    for name in names:
        if BLOCKED.search(name):
            raise RuntimeError(f'Sensitive/generated file blocked: {name}')
        size = int(git('cat-file', '-s', f'{ref}:{name}'))
        if size > 20 * 1024 * 1024:
            raise RuntimeError(f'Large file blocked: {name}')
        content = subprocess.check_output(['git', 'show', f'{ref}:{name}'], cwd=ROOT)
        if SECRETS.search(content):
            raise RuntimeError(f'Possible credential blocked in {name}; no secret values are printed.')

def verify_destination():
    if git('branch', '--show-current') != 'main':
        raise RuntimeError('Automatic synchronization is restricted to main.')
    if git('remote', 'get-url', 'github') != TARGET or git('remote', 'get-url', '--push', 'github') != TARGET:
        raise RuntimeError('The github remote is not the authorized repository. No remotes were changed.')
    if git('diff', '--name-only') or git('diff', '--cached', '--name-only'):
        raise RuntimeError('Tracked files are still being edited. Commit a complete step before synchronization.')
    scan_tree()

def scan_outgoing(base, head):
    for line in git('rev-list', '--objects', f'{base}..{head}').splitlines():
        parts = line.split(' ', 1)
        oid, name = parts[0], parts[1] if len(parts) > 1 else ''
        if git('cat-file', '-t', oid) != 'blob':
            continue
        if BLOCKED.search(name) or int(git('cat-file', '-s', oid)) > 20 * 1024 * 1024:
            raise RuntimeError(f'Blocked historical file: {name}')
        content = subprocess.check_output(['git', 'cat-file', 'blob', oid], cwd=ROOT)
        if SECRETS.search(content):
            raise RuntimeError(f'Possible credential in outgoing history: {name}')

def gh_git(*args):
    # Use gh's existing authentication only; no token is stored in the repo or remote URL.
    return run(['git', '-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', *args], timeout=180)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dry-run', action='store_true', help='Checks without changing GitHub')
    parser.add_argument('--verify-only', action='store_true', help='Validate committed tree and destination only')
    parser.add_argument('--skip-checks', action='store_true', help='For a commit already checked in this execution')
    args = parser.parse_args()
    os.chdir(ROOT)
    git_dir = Path(git('rev-parse', '--absolute-git-dir'))
    with (git_dir / 'gassar-sync.lock').open('w') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print('A synchronization is already running; this invocation is skipped.')
            return 0
        verify_destination()
        sha = git('rev-parse', 'HEAD')
        if args.verify_only:
            print(f'Verified authorized destination and committed tree: {sha}')
            return 0
        if not args.skip_checks:
            for command in [['pnpm', 'check'], ['pnpm', 'test'], ['pnpm', 'test:sync']]:
                run(command, capture=False, timeout=300)
        # Refuse if a new commit appeared during checks; never push a version not checked.
        if git('rev-parse', 'HEAD') != sha:
            raise RuntimeError('HEAD changed during checks; run synchronization again.')
        gh_git('fetch', 'github', 'main')
        remote_sha = git('rev-parse', 'refs/remotes/github/main')
        result = subprocess.run(['git', 'merge-base', '--is-ancestor', remote_sha, sha], cwd=ROOT)
        if result.returncode:
            raise RuntimeError('GitHub main has changes not present locally; merge them explicitly. Force push is never used.')
        scan_outgoing(remote_sha, sha)
        if args.dry_run:
            print(f'DRY RUN: {sha} would be pushed to the authorized main branch; nothing was uploaded.')
            return 0
        gh_git('push', 'github', f'{sha}:refs/heads/main')
        confirmed = gh_git('ls-remote', 'github', 'refs/heads/main').split()[0]
        if confirmed != sha:
            raise RuntimeError('Remote commit verification failed.')
        status = git_dir / 'gassar-sync-status.txt'
        status.write_text(f'Synced {sha} to {TARGET} main\n', encoding='utf-8')
        print(status.read_text().strip())
    return 0

if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as error:
        print(f'GitHub sync stopped safely: {error}', file=sys.stderr)
        sys.exit(1)
