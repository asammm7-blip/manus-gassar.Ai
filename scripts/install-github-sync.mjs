import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { isAbsolute, resolve } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
try {
  // Shared production validator expands insteadOf/pushInsteadOf and validates explicit transport.
  execFileSync('python3', ['scripts/github-sync.py', '--destination-only'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let existing = '';
  try { existing = git('config', '--get', 'core.hooksPath'); } catch { /* No configured hooksPath. */ }
  const desired = resolve(root, '.githooks');
  if (existing && (isAbsolute(existing) ? existing : resolve(root, existing)) !== desired) {
    throw new Error('EXISTING_HOOKS_PATH');
  }
  if (!existing) {
    const standard = git('rev-parse', '--git-path', 'hooks');
    const hooks = isAbsolute(standard) ? standard : resolve(root, standard);
    if (existsSync(hooks) && readdirSync(hooks).some((name) => !name.endsWith('.sample'))) {
      throw new Error('EXISTING_STANDARD_HOOKS');
    }
  }
  chmodSync(`${root}/.githooks/post-commit`, 0o755);
  git('config', '--local', 'core.hooksPath', '.githooks');
  console.log('Gassar.AI: local commit/checkpoint synchronization enabled; no remotes/global configuration changed.');
} catch {
  // Child process stderr can include remote credentials. Do not print it.
  console.error('Gassar.AI: activation refused. Check the sole authorized destination and preserve/merge existing hooks explicitly.');
  process.exitCode = 1;
}
