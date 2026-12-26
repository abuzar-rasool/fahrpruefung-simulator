import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  logicTests,
  logicMatrix,
  logicPlan,
  logicTimes,
  machines,
  nightPlan,
  pickTests,
  withoutTime,
} from '../../tools/ci_plan.js';
import { e2eFiles } from '../../tools/e2e_shards.js';
import { modeOf, taggedBefore } from '../../tools/ci_mode.js';
import { candidates, trusted } from '../../tools/same_tree.js';
import { middle, timesIn } from '../../tools/test_times.js';
import { LAYOUT_TESTS } from '../../tools/layout_tests.js';

const LONGEST_JOB = 480;
const LONGEST_WIP_JOB = 900;
const wip = (run) => machines({ GITHUB_REF: 'refs/heads/wip/a', GITHUB_RUN_NUMBER: String(run) });

const ALL = e2eFiles();
const names = (job) => job.parts.map((part) => part.name);
test('CI: browser jobs are capped, never empty, and run every test of each picked file', () => {
  assert.deepEqual(browserPlan([]), []);
  const name = () => 'one';
  assert.deepEqual(browserMatrix(browserPlan(['landing.test.js']), name), [
    { shard: '1/1', parts: '[{"file":"landing.test.js","skip":[],"part":0,"parts":1}]', machine: 'one' },
  ]);
  for (const { browser, lanes, plain } of Object.values(SIZES)) {
    const jobs = browserPlan(ALL, { max: browser, lanes, plain });
    assert.ok(jobs.length <= browser);
    assert.ok(jobs.every((job) => job.parts.length));
    const parts = jobs.flatMap((job) => job.parts);
    assert.deepEqual([...new Set(parts.map((part) => part.name))].sort(), ALL);
  }
});

test('CI: main and every release run all tests, and only pull requests and unfinished branches choose', () => {
  const mode = (event, branch, released = true) => modeOf({ event, branch, released });
  assert.equal(mode('push', 'main'), 'every');
  assert.equal(mode('push', 'main', false), 'full', 'a version that is not out yet also draws the 3D picture');
  for (const [event, branch] of [
    ['pull_request', 'release/v3.0.0'],
    ['schedule', 'main'],
    ['workflow_dispatch', 'main'],
    ['workflow_dispatch', 'v3.0.0'],
    ['something_new', 'main'],
  ])
    assert.equal(mode(event, branch), 'full', `${event} ${branch}`);
  assert.equal(mode('pull_request', 'fix/lights'), 'changed');
  assert.equal(mode('workflow_dispatch', 'wip/fix-lights'), 'changed');
});

test('CI: a version tag that comes right after the merge does not make the run of the release smaller', () => {
  const tag = 'aaa1\trefs/tags/v3.0.0\nbbb2\trefs/tags/v3.0.0^{}\n';
  assert.equal(taggedBefore('', 'bbb2'), false, 'no tag yet');
  assert.equal(taggedBefore(tag, 'bbb2'), false, 'the tag is for this commit');
  assert.equal(taggedBefore(tag, 'ccc3'), true, 'the version came out with an earlier commit');
});

test('CI: deep checks, city checks and the night plan their jobs on a computer without installed packages', () => {
  const noPackages = `import { isBuiltin, registerHooks } from 'node:module';
    registerHooks({ resolve(name, context, next) {
      if (!isBuiltin(name) && !/^(\\.|\\/|file:|data:)/.test(name)) throw new Error('needs the package ' + name);
      return next(name, context);
    } });`;
  const plan = (mode) =>
    execFileSync(
      process.execPath,
      ['--import', `data:text/javascript,${encodeURIComponent(noPackages)}`, 'tools/ci_plan.js', mode],
      {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '', GITHUB_RUN_NUMBER: '1' },
      },
    );
  assert.match(plan('deep'), /city_drives/);
  assert.match(plan('cities'), /offenbach/);
  assert.match(plan('night'), /city_drives/);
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

test('CI: every logic test, the stored drives and the map check run in exactly one job', () => {
  for (const { logic } of Object.values(SIZES)) {
    const jobs = logicMatrix(logicPlan({ max: logic }), () => 'one');
    assert.deepEqual(jobs.flatMap((job) => job.files.split(' ')).sort(), logicTests().sort());
  }
  for (const f of Object.keys(logicTimes())) assert.ok(logicFiles().includes(f), `${f} no longer exists`);
  assert.ok(logicTests().includes('checks/city-drives') && logicTests().includes('checks/map-fidelity'));
});

test('CI: the picked tests go to the logic jobs and the browser jobs, and nothing to do means no job', () => {
  const needed = ['unit/a.test.js', 'e2e/b.test.js', 'checks/city-drives'].map((name) => ({ test: name }));
  assert.deepEqual(pickTests(needed), { logic: ['unit/a.test.js', 'checks/city-drives'], browser: ['b.test.js'] });
  assert.deepEqual(logicPlan({ files: [] }), []);
  assert.deepEqual(browserPlan([]), []);
});

test('CI: all parts of a split browser test file are counted, so a missing part is no pass', () => {
  const jobs = browserMatrix(browserPlan(ALL, { max: 4 }), () => 'one').flatMap((job) => JSON.parse(job.parts));
  for (const { file, parts } of jobs)
    assert.deepEqual(
      jobs
        .filter((job) => job.file === file)
        .map((job) => job.part)
        .sort(),
      Array.from({ length: parts }, (_, i) => i),
    );
  assert.ok(jobs.some((job) => job.parts > 1));
});

test('CI: no job is planned too long, so a slow new test has to be split', () => {
  for (const [size, longest] of [
    ['full', LONGEST_JOB],
    ['pull', LONGEST_JOB],
    ['wip', LONGEST_WIP_JOB],
  ])
    for (const job of [
      ...logicPlan({ max: SIZES[size].logic }),
      ...browserPlan(ALL, { ...SIZES[size], max: SIZES[size].browser }),
    ])
      assert.ok(job.seconds <= longest, `${size}, ${Math.round(job.seconds)} s: ${names(job).join(' ')}`);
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

test('CI: a release goes live with a full run of exactly the same files, and never with a run that left something out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-'));
  const pages = fs.readFileSync(new URL('../../.github/workflows/pages.yml', import.meta.url), 'utf8');
  const job = pages.match(/same_tree\.js "passed-full-\$files" '([^']+)'/)[1];
  const ci = fs.readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.ok(ci.includes(`name: ${job}\n`), 'the deploy asks for a job that exists');
  const proof = (files, { conclusion = 'success', every = 'success', head = 1 } = {}) => {
    const answers = {
      'artifacts?per_page=30&name=passed-full-abc': {
        artifacts: [{ expired: false, workflow_run: { id: 7, repository_id: 1, head_repository_id: head } }],
      },
      'runs/7': { path: '.github/workflows/ci.yml', status: 'completed', conclusion, html_url: 'the run' },
      'runs/7/jobs?per_page=100': { jobs: [{ name: job, conclusion: every }] },
    };
    fs.writeFileSync(
      path.join(dir, 'gh'),
      `#!${process.execPath}
const answers = ${JSON.stringify(answers)};
console.log(JSON.stringify(answers[process.argv[3].replace('repos/me/game/actions/', '')] || { artifacts: [] }));`,
      { mode: 0o755 },
    );
    return execFileSync(process.execPath, ['tools/same_tree.js', `passed-full-${files}`, job], {
      encoding: 'utf8',
      env: { PATH: dir, GITHUB_REPOSITORY: 'me/game', GITHUB_RUN_ID: '9' },
    }).trim();
  };
  try {
    assert.equal(proof('abc'), 'the run');
    assert.equal(proof('other'), '', 'other files need their own run');
    assert.equal(proof('abc', { every: 'skipped' }), '');
    assert.equal(proof('abc', { conclusion: 'failure' }), '');
    assert.equal(proof('abc', { head: 2 }), '', 'a fork proves nothing');
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test('CI: the stored times are the middle of several runs, and the parts of a split file are added up', () => {
  const log = (a, b) =>
    `| \`e2e/x.test.js\` | ${a} |\n| \`e2e/x.test.js\` | ${b} |\n| \`e2e/x.test.js\` one (de) | ${a} |`;
  const runs = [log(10, 20), log(50, 60), log(11, 22)].map(timesIn);
  assert.deepEqual([...middle(runs.map((run) => run.files))], [['e2e/x.test.js', 33]]);
  assert.deepEqual([...middle(runs.map((run) => run.titles))], [['e2e/x.test.js one (de)', 11]]);
});
