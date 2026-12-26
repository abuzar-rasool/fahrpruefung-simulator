import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');

export function modeOf({ event, branch, released }) {
  if (event === 'pull_request') return branch.startsWith('release/') ? 'full' : 'changed';
  if (event === 'workflow_dispatch' && branch.startsWith('wip/')) return 'changed';
  if (event === 'push' && released) return 'every';
  return 'full';
}

export const taggedBefore = (tags, commit) => !!tags.trim() && !tags.includes(commit);

function isReleased() {
  const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const tag = `refs/tags/v${version}`;
  const { status, stdout } = spawnSync('git', ['ls-remote', 'origin', tag, `${tag}^{}`], { encoding: 'utf8' });
  return !status && taggedBefore(stdout, commit);
}

function earlierRun(kept) {
  const tool = path.join(import.meta.dirname, 'same_tree.js');
  const { status, stdout } = spawnSync(process.execPath, [tool, kept], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return status ? '' : stdout.trim();
}

function main({ EVENT, BRANCH, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY }) {
  const mode = modeOf({ event: EVENT, branch: BRANCH, released: EVENT === 'push' && isReleased() });
  const files = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim();
  const kept = `passed-${mode}-${files}`;
  const same = mode === 'changed' ? earlierRun(kept) : '';
  fs.appendFileSync(GITHUB_OUTPUT, `mode=${mode}\nfull=${mode === 'full'}\nkept=${kept}\nsame=${same}\n`);
  if (same)
    fs.appendFileSync(
      GITHUB_STEP_SUMMARY,
      `Nothing runs again: [this earlier run](${same}) passed with exactly the same files.\n`,
    );
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main(process.env);
