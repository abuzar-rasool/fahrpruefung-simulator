import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CHECKS, LOGIC_LANES, logicFiles, logicTimes } from './ci_plan.js';
import { sharedCores } from './shared_cores.js';
import { inputReader, joinRecords, namedIdle, passStore, setting, whyRun } from './passes.js';

const ROOT = path.join(import.meta.dirname, '..');
const TRACKER = path.join(import.meta.dirname, 'test_inputs.js');
const KEPT_PASSES = 12;
const SLOW_SECONDS = 30;
const SHOWN_SECONDS = 5;
const HANGS_MS = 30 * 60000;
const USAGE = `node tools/logic_tests.js <command> [test files]
  all     run every logic test and remember what each passed one has read
  quick   run only the tests that read something that changed since they last passed
  list    show what quick would run and why
  online  run the named tests in CI and keep what they read in the folder GLOWLANE_RECORDS`;

export function sharedFolder() {
  const git = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' }).trim();
  return path.join(path.resolve(ROOT, git), 'glowlane-tests');
}

export function runFile(test, args = CHECKS[test] ?? [path.resolve(ROOT, 'test', test)], followed = true) {
  const records = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-inputs-'));
  const began = Date.now();
  const options = [process.env.NODE_OPTIONS, `--import=${JSON.stringify(TRACKER)}`].filter(Boolean).join(' ');
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd: ROOT,
      env: followed ? { ...process.env, NODE_OPTIONS: options, GLOWLANE_TEST_INPUTS: records } : process.env,
      timeout: HANGS_MS,
    });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (part) => (output += part));
    child.on('close', (code) => {
      const read = (start) =>
        fs
          .readdirSync(records)
          .filter((name) => name.startsWith('page-') === start)
          .map((name) => JSON.parse(fs.readFileSync(path.join(records, name), 'utf8')));
      const result = { test, passed: code === 0, output, records: read(false), pages: read(true) };
      fs.rmSync(records, { recursive: true });
      resolve({ ...result, wall: (Date.now() - began) / 1000 });
    });
  });
}

export function keepRecord({ test, passed, records, pages }, part = 0, parts = 1) {
  const folder = process.env.GLOWLANE_RECORDS;
  if (!folder || !passed) return;
  fs.mkdirSync(folder, { recursive: true });
  const name = `${test.replace(/\W+/g, '-')}-${part}.json`;
  fs.writeFileSync(
    path.join(folder, name),
    JSON.stringify({ test, part, parts, setting: setting(test), records, pages }),
  );
}

export function showTimes(rows) {
  const slow = rows.filter(([, time]) => time >= SHOWN_SECONDS).sort((a, b) => b[1] - a[1]);
  const table = ['### Test files from 5 seconds', '', '| File | Seconds |', '|---|---|'];
  const text = [...table, ...slow.map(([name, time]) => `| ${name} | ${Math.round(time)} |`), ''].join('\n');
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
}

export function bothEnds(jobs) {
  const waiting = jobs.toSorted((a, b) => b.cost - a.cost);
  let long = false;
  return () => ((long = !long) ? waiting.shift() : waiting.pop());
}

export function longestFirst(jobs) {
  const waiting = jobs.toSorted((a, b) => b.cost - a.cost);
  return () => waiting.shift();
}

const seconds = (n) => `${n.toFixed(n < 10 ? 1 : 0)} s`;

async function main() {
  const [command, ...names] = process.argv.slice(2);
  if (!['all', 'quick', 'list', 'online'].includes(command)) {
    console.error(USAGE);
    process.exit(2);
  }
  const began = Date.now();
  const online = command === 'online';
  const all = [...logicFiles(), ...(online ? Object.keys(CHECKS) : [])];
  const wanted = names.map((n) => n.replace(/^(\.\/)?test\//, ''));
  const unknown = wanted.filter((n) => !all.includes(n));
  if (unknown.length) throw new Error('no such logic test: ' + unknown.join(', '));
  const folder = sharedFolder();
  const store = passStore(path.join(folder, 'known'), KEPT_PASSES);
  const now = setting();
  const read = inputReader();
  const times = logicTimes();
  const fresh = command !== 'quick' && command !== 'list';
  const jobs = [];
  for (const test of wanted.length ? wanted : all) {
    const passes = store.read(test);
    const why = fresh ? 'asked for' : whyRun(passes, now, { read, codeOf: store.codeOf });
    if (why) jobs.push({ test, why, cost: passes[0]?.cpu ?? times[test] ?? 1 });
  }
  const total = (wanted.length ? wanted : all).length;
  console.log(`${jobs.length} of ${total} logic test files to run, ${total - jobs.length} read nothing that changed`);
  if (command !== 'all') for (const j of jobs) console.log(`  ${j.test}: ${j.why}`);
  if (command === 'list') return;

  const cores = sharedCores(path.join(folder, 'running'), online ? LOGIC_LANES : undefined);
  if (cores.others()) console.log(`Sharing the cores with ${cores.others()} other test run(s) on this computer`);
  const slow = [];
  const walls = [];
  const next = online ? longestFirst(jobs) : bothEnds(jobs);
  let done = 0;
  let failed = 0;
  let cpu = 0;
  const minute = setTimeout(
    () => console.log(`After one minute: ${done} of ${jobs.length} files have an answer, ${failed} failed`),
    60000,
  );
  await Promise.all(
    jobs.map(() =>
      cores.run(async () => {
        const { test } = next();
        const r = await runFile(test, undefined, !online || !!process.env.GLOWLANE_RECORDS);
        done++;
        const pass = joinRecords(r.records, now);
        walls.push([`\`${test}\``, r.wall]);
        cpu += pass.cpu;
        if (pass.cpu > SLOW_SECONDS) slow.push({ test, cpu: pass.cpu });
        console.log(`${r.passed ? 'pass' : 'FAIL'}  ${test}  ${seconds(r.wall)}, processor ${seconds(pass.cpu)}`);
        if (online) keepRecord(r);
        if (r.passed && !online) store.add(test, namedIdle(pass));
        if (r.passed) return;
        failed++;
        console.log(r.output);
      }),
    ),
  );
  clearTimeout(minute);
  cores.leave();
  if (online) showTimes(walls);
  for (const s of slow.sort((a, b) => b.cpu - a.cpu))
    console.log(`Slow: ${s.test} needs ${seconds(s.cpu)}, the limit is ${SLOW_SECONDS} s. Split it or start nearer.`);
  const load = os.loadavg()[0].toFixed(0);
  console.log(
    `${failed ? `${failed} test file(s) FAILED` : 'All passed'} in ${seconds((Date.now() - began) / 1000)}, processor ${seconds(cpu)}, load ${load}`,
  );
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) await main();
