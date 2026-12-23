import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOGIC_SHARDS,
  MAX_SHARDS,
  logicFiles,
  logicMatrix,
  logicPlan,
  logicTimes,
  matrix,
  planChanges,
} from '../../tools/ci_plan.js';
import { e2eFiles, planShards, readTimes } from '../../tools/e2e_shards.js';

const LONGEST_JOB = 300;

const ALL = e2eFiles();
const browserFiles = (changed) => planChanges(changed).e2e;

test('CI: game code, the page, assets, packages, helpers and CI itself run every browser test', () => {
  for (const f of [
    'js/sim/examiner.js',
    'js/render/view.js',
    'index.html',
    'drive.html',
    'privacy.html',
    'public/audio/x.m4a',
    'assets/sky.jpg',
    'package.json',
    'package-lock.json',
    'vite.config.js',
    'tools/make_dist.sh',
    'tools/e2e_shards.js',
    'tools/ci_plan.js',
    'test/helpers/browser.js',
    '.github/workflows/ci.yml',
    'docs/PUBLISH.md',
    'docs/CREDITS.md',
    'something/new.txt',
  ])
    assert.deepEqual(browserFiles([f]), ALL, f);
});

test('CI: docs, logic tests, lint settings and developer tools run no browser test', () => {
  for (const f of [
    'README.md',
    'CHANGELOG.md',
    'docs/ARCHITECTURE.md',
    'test/unit/examiner.test.js',
    'test/integration/demo.test.js',
    'test/e2e/durations.json',
    'eslint.config.js',
    '.prettierrc.json',
    'tools/make_voices.py',
    'tools/botdrive.js',
    'tools/testbot.js',
    'tools/fingerprint.js',
    'test/fingerprints/city-drives.json',
    'tools/fidelity.js',
    'test/fidelity/offenbach-city-baseline.json',
  ])
    assert.deepEqual(browserFiles([f]), [], f);
});

test('CI: a changed browser test file runs only that file; a deleted one runs nothing', () => {
  assert.deepEqual(browserFiles(['test/e2e/touch.test.js', 'README.md']), ['touch.test.js']);
  assert.deepEqual(browserFiles(['test/e2e/touch.test.js', 'test/e2e/game-world.test.js']), [
    'game-world.test.js',
    'touch.test.js',
  ]);
  assert.deepEqual(browserFiles(['test/e2e/removed.test.js']), []);
});

test('CI: one game file among docs still runs every browser test', () => {
  assert.deepEqual(browserFiles(['README.md', 'test/e2e/touch.test.js', 'js/app/main.js']), ALL);
});

test('CI: shards are capped, never empty, and cover each picked file once', () => {
  assert.deepEqual(matrix([]), []);
  const one = matrix(['touch.test.js']);
  assert.deepEqual(one, [{ shard: '1/1', files: 'test/e2e/touch.test.js' }]);
  const all = matrix(ALL);
  assert.equal(all.length, Math.min(MAX_SHARDS, ALL.length));
  for (const s of all) assert.ok(s.files.length > 0, s.shard);
  const files = all.flatMap((s) => s.files.split(' ')).sort();
  assert.deepEqual(
    files,
    ALL.map((f) => 'test/e2e/' + f),
  );
});

test('CI: every logic test file runs in exactly one job', () => {
  const planned = logicMatrix().flatMap((s) => s.files.split(' '));
  assert.equal(logicMatrix().length, LOGIC_SHARDS);
  assert.deepEqual(
    planned.sort(),
    logicFiles()
      .map((f) => 'test/' + f)
      .sort(),
  );
  for (const f of Object.keys(logicTimes())) assert.ok(logicFiles().includes(f), `${f} no longer exists`);
});

test('CI: no job is planned longer than five minutes, so a slow new test has to be split', () => {
  for (const s of logicPlan()) assert.ok(s.seconds <= LONGEST_JOB, `${Math.round(s.seconds)} s: ${s.files.join(' ')}`);
  for (const s of planShards(ALL, readTimes(), MAX_SHARDS))
    assert.ok(s.seconds <= LONGEST_JOB, `${Math.round(s.seconds)} s: ${s.files.join(' ')}`);
});
