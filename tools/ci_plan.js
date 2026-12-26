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
export const CHECKS = {
  'checks/city-drives': ['tools/fingerprint.js', 'check-city'],
  'checks/map-fidelity': ['tools/fidelity.js', 'city'],
};
const CHECK_SECONDS = { 'checks/city-drives': 60, 'checks/map-fidelity': 12 };
const KNOWN_PASSES = 'test-passes';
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
  {
    max = SIZES.full.browser,
    lanes = SIZES.full.lanes,
    plain = SIZES.full.plain,
    times = readTimes(plain),
    titles = titleTimes(plain),
  } = {},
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

export const logicTests = () => [...logicFiles(), ...Object.keys(CHECKS)];

export function logicPlan({ files = logicTests(), times = logicTimes(), max = SIZES.full.logic } = {}) {
  if (!files.length) return [];
  const known = { ...times, ...CHECK_SECONDS };
  const parts = files.map((file) => ({ name: file, seconds: known[file] ?? NEW_LOGIC_FILE }));
  return balance(parts, max, LOGIC_LANES);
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
  jobs.map(({ parts }, i) => ({
    shard: `${i + 1}/${jobs.length}`,
    files: parts.map((part) => part.name).join(' '),
    machine: machine(),
  }));

export function browserMatrix(jobs, machine) {
  const all = jobs.flatMap((job) => job.parts);
  const describe = (part) => {
    const same = all.filter((other) => other.name === part.name);
    return { file: part.name, skip: part.skip, part: same.indexOf(part), parts: same.length };
  };
  return jobs.map(({ parts }, i) => ({
    shard: `${i + 1}/${jobs.length}`,
    parts: JSON.stringify(parts.map(describe)),
    machine: machine(),
  }));
}

export function pickTests(needed) {
  const names = needed.map(({ test }) => test);
  return {
    logic: names.filter((name) => !name.startsWith('e2e/')),
    browser: names.filter((name) => name.startsWith('e2e/')).map((name) => name.slice('e2e/'.length)),
  };
}

function summary(needed, total, mode) {
  if (mode === 'every')
    return `### Every test runs\n\nAll ${total} tests, and no earlier result is used. Tests of menus, texts and rules do not draw the 3D picture.\n`;
  if (mode === 'full')
    return `### Every test runs\n\nAll ${total} tests, with the 3D picture, and no earlier result is used.\n`;
  const lines = [`### ${needed.length} of ${total} tests run`, ''];
  lines.push('The others passed on `main` and use nothing that changed since then.');
  lines.push(
    'Tests of menus, texts and rules do not draw the 3D picture here. Each night and for a release they do.',
    '',
  );
  const untimed = [
    ...withoutTime(e2eFiles(), readTimes()).map((file) => `e2e/${file}`),
    ...withoutTime(logicFiles(), logicTimes()),
  ];
  lines.push('<details><summary>Why each test runs</summary>', '', '| Test | Why |', '|---|---|');
  for (const { test, why } of needed) lines.push(`| \`${test}\` | ${why.replace(/\|/g, '/')} |`);
  lines.push('', '</details>', '');
  if (untimed.length)
    lines.push(`No stored time yet, so the split uses a guess: ${untimed.join(', ')}. This is not a fault.`, '');
  return lines.join('\n');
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

async function neededNow(tests) {
  const { neededTests } = await import('./passes.js');
  return neededTests(tests, [KNOWN_PASSES]);
}

async function main() {
  const [mode] = process.argv.slice(2);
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
  if (!['full', 'every', 'changed'].includes(mode)) throw new Error('Say full, every, changed, deep, night or cities');
  const full = mode === 'full';
  const tests = [...logicTests(), ...e2eFiles().map((file) => `e2e/${file}`)];
  const needed = mode === 'changed' ? await neededNow(tests) : tests.map((test) => ({ test, why: 'everything runs' }));
  const picked = pickTests(needed);
  const wip = (process.env.GITHUB_REF || '').startsWith(WIP_BRANCH);
  const size = full ? SIZES.full : wip ? SIZES.wip : SIZES.pull;
  const logic = logicMatrix(logicPlan({ files: picked.logic, max: size.logic }), machine);
  const browser = browserMatrix(browserPlan(picked.browser, { ...size, max: size.browser }), machine);
  write(
    {
      logic: include(logic),
      browser: include(browser),
      some_logic: String(logic.length > 0),
      some_browser: String(browser.length > 0),
      lanes: String(size.lanes),
      plain: size.plain ? '1' : '',
      layout: String(picked.browser.some((file) => file in LAYOUT_TESTS)),
      windows: machine(),
    },
    summary(needed, tests.length, mode),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) await main();
