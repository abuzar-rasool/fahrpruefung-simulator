import fs from 'node:fs';
import path from 'node:path';
import { CITIES } from '../js/data/cities.js';
import { LAYOUT_TESTS } from './layout_tests.js';
import { e2eFiles, planShards, readTimes, splitFiles, titleTimes } from './e2e_shards.js';

export const LOGIC_LANES = 3;
export const SIZES = {
  full: { logic: 6, browser: 12, lanes: 1, plain: false },
  pull: { logic: 8, browser: 10, lanes: 2, plain: true },
  wip: { logic: 4, browser: 4, lanes: 2, plain: true },
};
const SHORT_JOB = 180;
export const WIP_MACHINES = 15;
const OTHER_JOBS = 1;
const CITY_CHECKS = 'city checks';
const CITY_SECONDS = 60;
const WIP_BRANCH = 'refs/heads/wip/';
const DEEP_JOBS = { drives: 1, release: 3, bots: 1 };
const NIGHT = { first: 1000, exam: 20, city: 20, situations: 2 };
export const PLACE_PARTS = 20;
const SITUATIONS = {
  usual: { exam: 1, train: 1, free: 1, places: 1 },
  release: { exam: 5, train: 2, free: 2, places: PLACE_PARTS },
};

const ROOT = path.join(import.meta.dirname, '..');
const LOGIC_TIMES = path.join(ROOT, 'test', 'durations.json');

const SHIPPED_DOCS = ['docs/PUBLISH.md', 'docs/CREDITS.md'];

const RULES = [
  { match: (f) => SHIPPED_DOCS.includes(f), e2e: 'all', why: 'copied into the built game' },
  { match: (f) => /^test\/e2e\/[^/]+\.test\.js$/.test(f), e2e: 'self', why: 'browser test file' },
  {
    match: (f) => ['test/durations.json', 'test/e2e/durations.json'].includes(f),
    e2e: 'none',
    why: 'shard times (checked by a logic test)',
  },
  { match: (f) => /^test\/(unit|integration)\//.test(f), e2e: 'none', why: 'logic test' },
  {
    match: (f) => /^test\/(fingerprints|fidelity)\//.test(f),
    e2e: 'none',
    why: 'stored fingerprints and map fidelity data',
  },
  { match: (f) => /\.md$/.test(f) || f.startsWith('docs/'), e2e: 'none', why: 'documentation' },
  {
    match: (f) =>
      ['.editorconfig', '.gitignore', '.prettierignore', '.prettierrc.json', 'eslint.config.js'].includes(f),

    e2e: 'none',
    why: 'lint and editor settings',
  },
  { match: (f) => /^tools\/.*\.py$/.test(f), e2e: 'none', why: 'Blender and voice scripts' },
  { match: (f) => f.startsWith('tools/ht-recordings/'), e2e: 'none', why: 'head-tracking recordings' },
  {
    match: (f) =>
      /^tools\/(add_city|botdrive|city_check|testbot|drivelog|htreplay|ht_e2e|graphics-bench|build_signs|phrases|fingerprint|views|fidelity|same_tree|slow_tests|logic_tests|shared_cores|test_inputs|online_upload|speed_test|test_online|test_times)\.js$/.test(
        f,
      ),

    e2e: 'none',
    why: 'developer tool, not part of CI or the game',
  },
];

function rule(file) {
  return RULES.find((r) => r.match(file)) || { e2e: 'all', why: 'game code, test helpers, build or CI' };
}

export function planChanges(changed, all = e2eFiles()) {
  let everything = false;
  const picked = new Set();
  const reasons = [];
  for (const file of changed) {
    const r = rule(file);
    if (r.e2e === 'all') everything = true;
    if (r.e2e === 'self') {
      const name = path.basename(file);
      if (all.includes(name)) picked.add(name);
    }
    reasons.push({ file, e2e: r.e2e, why: r.why });
  }
  const files = everything ? all : all.filter((f) => picked.has(f));
  return { e2e: files, everything, reasons };
}

export function fullPlan(all = e2eFiles()) {
  return { e2e: all, everything: true, reasons: [] };
}

const NEW_LOGIC_FILE = 10;
const NEW_BROWSER_FILE = 120;

const balance = (parts, max, lanes) => {
  const total = parts.reduce((sum, part) => sum + part.seconds, 0) / lanes;
  const longest = Math.max(SHORT_JOB, ...parts.map((part) => part.seconds));
  const count = Math.min(max, parts.length, Math.ceil(total / longest));
  return planShards(parts, count).map((shard) => ({
    parts: shard.parts,
    seconds: Math.max(...shard.parts.map((part) => part.seconds), shard.seconds / lanes),
  }));
};

export const withoutTime = (files, times) => files.filter((file) => !(file in times));

export function browserPlan(
  files,
  { times = readTimes(), titles = titleTimes(), max = SIZES.full.browser, lanes = SIZES.full.lanes } = {},
) {
  if (!files.length) return [];
  return balance(splitFiles(files, times, titles, NEW_BROWSER_FILE), max, lanes);
}

export function logicFiles() {
  return ['unit', 'integration'].flatMap((dir) =>
    fs
      .readdirSync(path.join(ROOT, 'test', dir))
      .filter((f) => f.endsWith('.test.js'))
      .sort()
      .map((f) => `${dir}/${f}`),
  );
}

export const logicTimes = () => JSON.parse(fs.readFileSync(LOGIC_TIMES, 'utf8'));

export function logicPlan({ files = logicFiles(), times = logicTimes(), max = SIZES.full.logic } = {}) {
  const drives = { name: CITY_CHECKS, seconds: CITY_SECONDS * LOGIC_LANES };
  const parts = files.map((file) => ({ name: file, seconds: times[file] ?? NEW_LOGIC_FILE }));
  return balance([...parts, drives], max, LOGIC_LANES).map(({ parts: own, seconds }) => ({
    files: own.filter((part) => part !== drives).map((part) => part.name),
    city: own.includes(drives),
    seconds,
  }));
}

export function machines({ GITHUB_REF = '', GITHUB_RUN_ID = '0', GITHUB_RUN_NUMBER = '0' } = {}) {
  const wip = GITHUB_REF.startsWith(WIP_BRANCH);
  const jobs = OTHER_JOBS + SIZES.wip.logic + SIZES.wip.browser;
  let taken = 0;
  return () => {
    const n = taken++;
    return wip ? `wip-${(Number(GITHUB_RUN_NUMBER) * jobs + n) % WIP_MACHINES}` : `run-${GITHUB_RUN_ID}-${n}`;
  };
}

export const logicMatrix = (jobs, machine) =>
  jobs.map(({ files, city }, i) => ({
    shard: `${i + 1}/${jobs.length}`,
    files: files.map((file) => `test/${file}`).join(' '),
    machine: machine(),
    ...(city && { city }),
  }));

export const browserMatrix = (jobs, machine) =>
  jobs.map(({ parts }, i) => ({
    shard: `${i + 1}/${jobs.length}`,
    parts: JSON.stringify(parts.map(({ name, skip }) => ({ file: name, skip }))),
    machine: machine(),
  }));

function summary(plan, why, size) {
  const lines = [`### Browser tests in this run`, '', why, ''];
  if (size.plain)
    lines.push(
      'Tests of menus, texts and rules do not draw the 3D picture here. On `main` and for a release they do.',
      '',
    );
  const untimed = [
    ...withoutTime(plan.e2e, readTimes()).map((file) => `e2e/${file}`),
    ...withoutTime(logicFiles(), logicTimes()),
  ];
  if (untimed.length)
    lines.push(`No stored time yet, so the split uses a guess: ${untimed.join(', ')}. This is not a fault.`, '');
  lines.push(
    `- Browser tests: **${plan.everything ? 'all' : plan.e2e.length ? plan.e2e.join(', ') : 'none'}** (${plan.e2e.length} files)`,
  );
  if (plan.reasons.length) {
    lines.push('', '| Changed file | Browser tests | Why |', '|---|---|---|');
    for (const r of plan.reasons) lines.push(`| \`${r.file}\` | ${r.e2e} | ${r.why} |`);
  }
  return lines.join('\n') + '\n';
}

const range = (from, count) => Array.from({ length: count }, (_, i) => from + i);
const spread = (list, jobs) => range(0, jobs).map((j) => list.filter((_, i) => i % jobs === j));

const situationDrives = (seed, kind) => `tools/situation_drives.js ${seed} ${kind} 1`;

export const isRelease = ({ GITHUB_HEAD_REF = '' }) => GITHUB_HEAD_REF.startsWith('release/');

export function deepPlan(machine, release = false) {
  const drives = [
    'tools/city_routes.js city 1-40',
    ...range(1, 11).map((seed) => `tools/city_drives.js exam ${seed}`),
    ...range(1, 14).map((seed) => `tools/city_drives.js city ${seed}`),
    'tools/city_routes.js exam 1-10',
    ...Object.entries(release ? SITUATIONS.release : SITUATIONS.usual).flatMap(([kind, count]) =>
      range(1, count).map((seed) => situationDrives(seed, kind)),
    ),
  ];
  const jobs = (list, count) =>
    spread(list, count).map((part, i) => ({
      part: `${i + 1}/${count}`,
      commands: part.join('\n'),
      machine: machine(),
    }));
  return {
    drives: jobs(drives, release ? DEEP_JOBS.release : DEEP_JOBS.drives),
    bots: jobs(
      range(1, 10).map((seed) => `tools/botdrive.js ${seed}`),
      DEEP_JOBS.bots,
    ),
  };
}

export function nightPlan(night) {
  const numbers = (kind) => range(NIGHT.first + night * NIGHT[kind], NIGHT[kind]);
  return [
    ...['exam', 'city'].flatMap((kind) => numbers(kind).map((seed) => `tools/city_drives.js ${kind} ${seed}`)),
    ...numbers('situations').map((seed) => situationDrives(seed, 'exam')),
  ];
}

export const cityPlan = (cities, machine) => cities.map(({ id }) => ({ city: id, machine: machine() }));

const include = (list) => JSON.stringify({ include: list });

function write(out, text) {
  console.log(text);
  console.log(out);
  if (process.env.GITHUB_OUTPUT)
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      Object.entries(out)
        .map(([k, v]) => `${k}=${v}\n`)
        .join(''),
    );
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
}

function main() {
  const [mode, listFile] = process.argv.slice(2);
  const machine = machines(process.env);
  if (mode === 'deep') {
    const { drives, bots } = deepPlan(machine, isRelease(process.env));
    write({ drives: include(drives), bots: include(bots) }, '');
    return;
  }
  if (mode === 'night') {
    console.log(nightPlan(Number(process.env.GITHUB_RUN_NUMBER)).join('\n'));
    return;
  }
  if (mode === 'cities') {
    write({ cities: include(cityPlan(CITIES, machine)) }, '');
    return;
  }
  let plan = fullPlan();
  let why = 'Push to main, release pull request or started by hand: everything runs.';
  if (mode === 'changed' && listFile) {
    const changed = fs.readFileSync(listFile, 'utf8').split('\n').filter(Boolean);
    plan = planChanges(changed);
    why = `Picked from the ${changed.length} files that are different from main.`;
  }
  const wip = (process.env.GITHUB_REF || '').startsWith(WIP_BRANCH);
  const size = wip ? SIZES.wip : mode === 'changed' ? SIZES.pull : SIZES.full;
  write(
    {
      logic: include(logicMatrix(logicPlan({ max: size.logic }), machine)),
      browser: String(plan.e2e.length > 0),
      lanes: String(size.lanes),
      plain: size.plain ? '1' : '',
      layout: String(plan.e2e.some((file) => file in LAYOUT_TESTS)),
      windows: machine(),
      matrix: include(browserMatrix(browserPlan(plan.e2e, { max: size.browser, lanes: size.lanes }), machine)),
    },
    summary(plan, why, size),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main();
