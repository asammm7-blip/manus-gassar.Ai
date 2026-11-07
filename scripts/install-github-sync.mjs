import { execFileSync } from 'node:child_process';
import { chmodSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const target = 'https://github.com/asammm7-blip/manus-gassar.Ai.git';
if (git('remote', 'get-url', 'github') !== target) throw new Error('The github remote must match the authorized Gassar.AI repository.');
let existing = '';
try { existing = git('config', '--local', '--get', 'core.hooksPath'); } catch {}
if (existing && existing !== '.githooks') throw new Error('Existing hooksPath detected; no hooks were replaced. Merge the hook explicitly.');
chmodSync(`${root}/.githooks/post-commit`, 0o755);
git('config', '--local', 'core.hooksPath', '.githooks');
console.log('Gassar.AI automatic commit/checkpoint sync enabled in this local working copy only.');
