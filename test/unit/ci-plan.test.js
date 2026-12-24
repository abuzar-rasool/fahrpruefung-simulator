import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CITIES } from '../../js/data/cities.js';
import {
  SIZES,
  PLACE_PARTS,
  WIP_MACHINES,
  browserPlan,
  cityPlan,
  deepPlan,
  isRelease,
  logicFiles,
  logicPlan,
  logicTimes,
  machines,
  matrix,
  nightPlan,
  planChanges,
} from '../../tools/ci_plan.js';
import { e2eFiles } from '../../tools/e2e_shards.js';
import { LAYOUT_TESTS } from '../../tools/layout_tests.js';

const LONGEST_JOB = 480;
const LONGEST_WIP_JOB = 900;
const wip = (run) => machines({ GITHUB_REF: 'refs/heads/wip/a', GITHUB_RUN_NUMBER: String(run) });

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

test('CI: browser jobs are capped, never empty, and cover each picked file once', () => {
  assert.deepEqual(browserPlan([]), []);
  const name = () => 'one';
  assert.deepEqual(matrix(browserPlan(['touch.test.js']), 'e2e/', name), [
    { shard: '1/1', files: 'test/e2e/touch.test.js', machine: 'one' },
  ]);
  for (const { browser } of Object.values(SIZES)) {
    const jobs = browserPlan(ALL, { max: browser });
    assert.equal(jobs.length, Math.min(browser, ALL.length));
    assert.ok(jobs.every((job) => job.files.length));
    assert.deepEqual(jobs.flatMap((job) => job.files).sort(), ALL);
  }
});

test('CI: every logic test file runs in exactly one job', () => {
  for (const { logic } of Object.values(SIZES))
    assert.deepEqual(
      logicPlan({ max: logic })
        .flatMap((job) => job.files)
        .sort(),
      logicFiles().sort(),
    );
  for (const { logic } of Object.values(SIZES))
    assert.equal(logicPlan({ max: logic }).filter((job) => job.city).length, 1, 'the city drives run in one job');
  for (const f of Object.keys(logicTimes())) assert.ok(logicFiles().includes(f), `${f} no longer exists`);
});

test('CI: no job is planned too long, so a slow new test has to be split', () => {
  for (const [size, longest] of [
    ['full', LONGEST_JOB],
    ['wip', LONGEST_WIP_JOB],
  ])
    for (const job of [
      ...logicPlan({ max: SIZES[size].logic }),
      ...browserPlan(ALL, { max: SIZES[size].browser, lanes: SIZES[size].lanes }),
    ])
      assert.ok(job.seconds <= longest, `${size}, ${Math.round(job.seconds)} s: ${job.files.join(' ')}`);
});

test('CI: unfinished branches share a few machines, so a release always finds free ones', () => {
  const used = new Set();
  for (let run = 1; run <= 30; run++) {
    const machine = wip(run);
    const jobs = Array.from({ length: 1 + SIZES.wip.logic + SIZES.wip.browser }, machine);
    assert.equal(new Set(jobs).size, jobs.length, 'one run never waits for itself');
    for (const job of jobs) used.add(job);
  }
  assert.equal(used.size, WIP_MACHINES);
  const release = machines({ GITHUB_REF: 'refs/pull/7/merge', GITHUB_RUN_ID: '99' });
  const jobs = Array.from({ length: 20 }, release);
  assert.equal(new Set(jobs).size, 20);
  assert.ok(jobs.every((job) => !used.has(job)));
});

test('CI: the deep checks drive every seed once', () => {
  const { drives, bots } = deepPlan(wip(1));
  const seeds = (jobs, start) =>
    jobs
      .flatMap((job) => job.commands.split('\n'))
      .filter((command) => command.startsWith(start))
      .map((command) => Number(command.split(' ').at(-1)))
      .sort((a, b) => a - b);
  const upTo = (n) => Array.from({ length: n }, (_, i) => i + 1);
  assert.deepEqual(seeds(drives, 'tools/city_drives.js exam'), upTo(11));
  assert.deepEqual(seeds(drives, 'tools/city_drives.js city'), upTo(14));
  assert.deepEqual(seeds(bots, 'tools/botdrive.js'), upTo(10));
  assert.ok(drives.some((job) => job.commands.includes('tools/situation_drives.js 1 exam')));
});

test('CI: a release tries every junction where a traffic situation fits, any other deep check a sample', () => {
  const parts = (release) =>
    deepPlan(wip(1), release)
      .drives.flatMap((job) => job.commands.split('\n'))
      .filter((command) => command.includes(' places '))
      .map((command) => Number(command.split(' ')[1]))
      .sort((a, b) => a - b);
  assert.deepEqual(
    parts(true),
    Array.from({ length: PLACE_PARTS }, (_, i) => i + 1),
  );
  assert.deepEqual(parts(false), [1]);
  assert.ok(isRelease({ GITHUB_HEAD_REF: 'release/v9.9.9' }));
  assert.ok(!isRelease({ GITHUB_HEAD_REF: 'fix/release-notes' }));
  assert.ok(!isRelease({}));
});

test('CI: a night never repeats the drives of another night or of the deep checks', () => {
  const nights = [0, 1, 2, 365].flatMap((night) => nightPlan(night));
  assert.equal(new Set(nights).size, nights.length);
  const fixed = deepPlan(wip(1)).drives.flatMap((job) => job.commands.split('\n'));
  assert.ok(nights.every((command) => !fixed.includes(command)));
});

test('CI: every city of the registry gets its own job', () => {
  assert.deepEqual(
    cityPlan(CITIES, wip(1)).map(({ city }) => city),
    CITIES.map(({ id }) => id),
  );
});

test('CI: every layout test that also runs on Windows still exists under its name', () => {
  for (const [file, titles] of Object.entries(LAYOUT_TESTS)) {
    const source = fs.readFileSync(new URL(`../e2e/${file}`, import.meta.url), 'utf8');
    for (const title of titles) assert.ok(source.includes(`'${title}'`), `${file}: ${title}`);
  }
});
