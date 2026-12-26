import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CITIES } from '../../js/data/cities.js';
import {
  SIZES,
  PLACE_PARTS,
  WIP_MACHINES,
  browserMatrix,
  browserPlan,
  cityPlan,
  deepPlan,
  isRelease,
  logicFiles,
  logicMatrix,
  logicPlan,
  logicTimes,
  machines,
  nightPlan,
  planChanges,
  withoutTime,
} from '../../tools/ci_plan.js';
import { e2eFiles } from '../../tools/e2e_shards.js';
import { candidates, trusted } from '../../tools/same_tree.js';
import { middle, timesIn } from '../../tools/test_times.js';
import { LAYOUT_TESTS } from '../../tools/layout_tests.js';

const LONGEST_JOB = 480;
const LONGEST_WIP_JOB = 900;
const wip = (run) => machines({ GITHUB_REF: 'refs/heads/wip/a', GITHUB_RUN_NUMBER: String(run) });

const ALL = e2eFiles();
const names = (job) => job.parts.map((part) => part.name);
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
    'tools/browser_tests.js',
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

test('CI: browser jobs are capped, never empty, and run every test of each picked file', () => {
  assert.deepEqual(browserPlan([]), []);
  const name = () => 'one';
  assert.deepEqual(browserMatrix(browserPlan(['landing.test.js']), name), [
    { shard: '1/1', parts: '[{"file":"landing.test.js","skip":[]}]', machine: 'one' },
  ]);
  for (const { browser, lanes } of Object.values(SIZES)) {
    const jobs = browserPlan(ALL, { max: browser, lanes });
    assert.ok(jobs.length <= browser);
    assert.ok(jobs.every((job) => job.parts.length));
    const parts = jobs.flatMap((job) => job.parts);
    assert.deepEqual([...new Set(parts.map((part) => part.name))].sort(), ALL);
  }
});

test('CI: a small change needs few jobs', () => {
  const times = { 'a.test.js': 60, 'b.test.js': 50, 'c.test.js': 40 };
  assert.equal(browserPlan(Object.keys(times), { times, titles: {} }).length, 1);
  assert.equal(logicPlan({ files: ['unit/a.test.js'], times: {} }).length, 1);
});

test('CI: a test file without a stored time gets a guess and never stops the run', () => {
  const [job] = browserPlan(['new.test.js'], { times: {}, titles: {} });
  assert.deepEqual(names(job), ['new.test.js']);
  assert.ok(job.seconds > 0 && job.seconds <= LONGEST_JOB);
  assert.deepEqual(withoutTime(['new.test.js', 'old.test.js'], { 'old.test.js': 3 }), ['new.test.js']);
});

test('CI: every logic test file runs in exactly one job', () => {
  for (const { logic } of Object.values(SIZES))
    assert.deepEqual(
      logicPlan({ max: logic })
        .flatMap((job) => job.files)
        .sort(),
      logicFiles().sort(),
    );
  for (const { logic } of Object.values(SIZES)) {
    const jobs = logicMatrix(logicPlan({ max: logic }), () => 'one');
    assert.equal(jobs.filter((job) => job.city).length, 1, 'the city drives run in one job');
  }
  for (const f of Object.keys(logicTimes())) assert.ok(logicFiles().includes(f), `${f} no longer exists`);
});

test('CI: no job is planned too long, so a slow new test has to be split', () => {
  for (const [size, longest] of [
    ['full', LONGEST_JOB],
    ['pull', LONGEST_JOB],
    ['wip', LONGEST_WIP_JOB],
  ])
    for (const job of [
      ...logicPlan({ max: SIZES[size].logic }),
      ...browserPlan(ALL, { max: SIZES[size].browser, lanes: SIZES[size].lanes }),
    ])
      assert.ok(
        job.seconds <= longest,
        `${size}, ${Math.round(job.seconds)} s: ${JSON.stringify(job.files ?? names(job))}`,
      );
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

test('CI: only a finished green run of this project counts as proof for the same files, never one of a fork', () => {
  const run = (id, head, own = 1) => ({ workflow_run: { id, repository_id: own, head_repository_id: head } });
  assert.deepEqual(candidates([run(7, 1), run(8, 2), run(9, 1), { ...run(10, 1), expired: true }], '9'), [7]);
  const good = { path: '.github/workflows/ci.yml', status: 'completed', conclusion: 'success' };
  assert.ok(trusted(good));
  assert.ok(!trusted({ ...good, conclusion: 'failure' }));
  assert.ok(!trusted({ ...good, conclusion: null, status: 'in_progress' }));
  assert.ok(!trusted({ ...good, path: '.github/workflows/other.yml' }));
});

test('CI: the stored times are the middle of several runs, and the parts of a split file are added up', () => {
  const log = (a, b) =>
    `| \`e2e/x.test.js\` | ${a} |\n| \`e2e/x.test.js\` | ${b} |\n| \`e2e/x.test.js\` one (de) | ${a} |`;
  const runs = [log(10, 20), log(50, 60), log(11, 22)].map(timesIn);
  assert.deepEqual([...middle(runs.map((run) => run.files))], [['e2e/x.test.js', 33]]);
  assert.deepEqual([...middle(runs.map((run) => run.titles))], [['e2e/x.test.js one (de)', 11]]);
});
