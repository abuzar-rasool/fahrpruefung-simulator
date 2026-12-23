import fs from 'node:fs';
import path from 'node:path';
import { e2eFiles, readTimes, planShards } from './e2e_shards.js';

export const MAX_SHARDS = 10;
export const LOGIC_SHARDS = 4;
export const LOGIC_LANES = 3;

const ROOT = path.join(import.meta.dirname, '..');
const LOGIC_TIMES = path.join(ROOT, 'test', 'durations.json');
const QUICK_FILE = 3;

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
      /^tools\/(add_city|botdrive|city_check|testbot|drivelog|htreplay|ht_e2e|graphics-bench|build_signs|phrases|fingerprint|views|fidelity|slow_tests)\.js$/.test(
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

export function matrix(files, times = readTimes(), max = MAX_SHARDS) {
  const count = Math.min(max, files.length);
  if (!count) return [];
  return planShards(files, times, count).map((s, i) => ({
    shard: `${i + 1}/${count}`,
    files: s.files.map((f) => `test/e2e/${f}`).join(' '),
  }));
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

export function logicPlan(files = logicFiles(), times = logicTimes()) {
  return planShards(files, times, LOGIC_SHARDS, QUICK_FILE).map((s) => {
    const longest = Math.max(...s.files.map((f) => times[f] ?? QUICK_FILE));
    return { files: s.files, seconds: Math.max(longest, s.seconds / LOGIC_LANES) };
  });
}

export function logicMatrix() {
  return logicPlan().map((s, i) => ({
    shard: `${i + 1}/${LOGIC_SHARDS}`,
    files: s.files.map((f) => `test/${f}`).join(' '),
  }));
}

function summary(plan, why) {
  const lines = [`### Browser tests in this run`, '', why, ''];
  lines.push(
    `- Browser tests: **${plan.everything ? 'all' : plan.e2e.length ? plan.e2e.join(', ') : 'none'}** (${plan.e2e.length} files)`,
  );
  if (plan.reasons.length) {
    lines.push('', '| Changed file | Browser tests | Why |', '|---|---|---|');
    for (const r of plan.reasons) lines.push(`| \`${r.file}\` | ${r.e2e} | ${r.why} |`);
  }
  return lines.join('\n') + '\n';
}

function main() {
  const [mode, listFile] = process.argv.slice(2);
  let plan;
  let why;
  if (mode === 'changed' && listFile) {
    const changed = fs.readFileSync(listFile, 'utf8').split('\n').filter(Boolean);
    plan = planChanges(changed);
    why = `Pull request: picked from the ${changed.length} changed files.`;
  } else {
    plan = fullPlan();
    why = 'Push to main, release pull request or started by hand: everything runs.';
  }
  const out = {
    browser: String(plan.e2e.length > 0),
    matrix: JSON.stringify({ include: matrix(plan.e2e) }),
    logic: JSON.stringify({ include: logicMatrix() }),
  };
  const text = summary(plan, why);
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

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main();
