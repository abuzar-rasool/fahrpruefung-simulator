import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { logicFiles, logicTimes } from './ci_plan.js';
import { sharedCores } from './shared_cores.js';
import { digest, envInput, readInput } from './test_inputs.js';

const ROOT = path.join(import.meta.dirname, '..');
const TRACKER = path.join(import.meta.dirname, 'test_inputs.js');
const KEPT_PASSES = 12;
const SLOW_SECONDS = 30;
const HANGS_MS = 30 * 60000;
const USAGE = `node tools/logic_tests.js <command> [test files]
  all     run every logic test and remember what each passed one has read
  quick   run only the tests that read something that changed since they last passed
  list    show what quick would run and why`;

export function sharedFolder() {
  const git = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' }).trim();
  return path.join(path.resolve(ROOT, git), 'glowlane-tests');
}

export function setting() {
  const { type, imports, exports } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const runtime = [
    process.version,
    process.platform,
    process.arch,
    process.env.TZ,
    process.env.LANG,
    process.env.LC_ALL,
  ];
  return digest(JSON.stringify([runtime, type, imports, exports, fs.readFileSync(TRACKER, 'utf8')]));
}

function inputReader() {
  const known = new Map();
  return (input) => {
    if (!known.has(input)) {
      const at = input.indexOf(' ');
      known.set(input, readInput(input.slice(0, at), input.slice(at + 1)));
    }
    return known.get(input);
  };
}

export function changedInput(pass, now, read = inputReader()) {
  if (pass.setting !== now) return 'another Node version or setting';
  if (pass.uncertain.length) return pass.uncertain[0];
  for (const [name, value] of Object.entries(pass.env)) if (envInput(name) !== value) return `setting ${name}`;
  for (const [input, value] of Object.entries(pass.inputs))
    if (read(input) !== value) return input.replace(/^\S+ /, '') + ' changed';
  return null;
}

export function whyRun(passes, now, read) {
  const reasons = passes.map((pass) => changedInput(pass, now, read));
  if (reasons.includes(null)) return null;
  return reasons[0] ?? 'never passed here';
}

export function joinRecords(records, now) {
  const joined = { setting: now, inputs: {}, env: {}, uncertain: [], cpu: 0, memory: 0 };
  let children = 0;
  for (const r of records) {
    for (const [input, value] of Object.entries(r.inputs)) {
      if ((joined.inputs[input] ??= value) !== value) joined.uncertain.push(`${input} changed during the test`);
    }
    Object.assign(joined.env, r.env);
    joined.uncertain = joined.uncertain.concat(r.uncertain);
    children += r.children;
    joined.cpu += r.cpu;
    joined.memory = Math.max(joined.memory, r.memory);
  }
  if (records.length !== children + 1) joined.uncertain.push('starts a program that is not followed');
  return joined;
}

function passStore(folder) {
  fs.mkdirSync(folder, { recursive: true });
  const fileOf = (test) => path.join(folder, test.replace(/\W+/g, '-') + '.json');
  const read = (test) => {
    try {
      return JSON.parse(fs.readFileSync(fileOf(test), 'utf8'));
    } catch {
      return [];
    }
  };
  const add = (test, pass) => {
    const same = JSON.stringify(pass.inputs);
    const passes = [pass, ...read(test).filter((p) => JSON.stringify(p.inputs) !== same)].slice(0, KEPT_PASSES);
    const draft = `${fileOf(test)}.${process.pid}`;
    fs.writeFileSync(draft, JSON.stringify(passes));
    fs.renameSync(draft, fileOf(test));
  };
  return { read, add };
}

export function runFile(test) {
  const records = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-inputs-'));
  const began = Date.now();
  const options = [process.env.NODE_OPTIONS, `--import=${JSON.stringify(TRACKER)}`].filter(Boolean).join(' ');
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.resolve(ROOT, 'test', test)], {
      cwd: ROOT,
      env: { ...process.env, NODE_OPTIONS: options, GLOWLANE_TEST_INPUTS: records },
      timeout: HANGS_MS,
    });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (part) => (output += part));
    child.on('close', (code) => {
      const read = fs.readdirSync(records).map((f) => JSON.parse(fs.readFileSync(path.join(records, f), 'utf8')));
      fs.rmSync(records, { recursive: true });
      resolve({ test, passed: code === 0, output, wall: (Date.now() - began) / 1000, records: read });
    });
  });
}

export function bothEnds(jobs) {
  const waiting = jobs.toSorted((a, b) => b.cost - a.cost);
  let long = false;
  return () => ((long = !long) ? waiting.shift() : waiting.pop());
}

const seconds = (n) => `${n.toFixed(n < 10 ? 1 : 0)} s`;

async function main() {
  const [command, ...names] = process.argv.slice(2);
  if (!['all', 'quick', 'list'].includes(command)) {
    console.error(USAGE);
    process.exit(2);
  }
  const began = Date.now();
  const all = logicFiles();
  const wanted = names.map((n) => n.replace(/^(\.\/)?test\//, ''));
  const unknown = wanted.filter((n) => !all.includes(n));
  if (unknown.length) throw new Error('no such logic test: ' + unknown.join(', '));
  const folder = sharedFolder();
  const store = passStore(path.join(folder, 'passes'));
  const now = setting();
  const read = inputReader();
  const times = logicTimes();
  const fresh = command === 'all' || !!process.env.CI;
  const jobs = [];
  for (const test of wanted.length ? wanted : all) {
    const passes = store.read(test);
    const why = fresh ? 'asked for' : whyRun(passes, now, read);
    if (why) jobs.push({ test, why, cost: passes[0]?.cpu ?? times[test] ?? 1 });
  }
  const total = (wanted.length ? wanted : all).length;
  console.log(`${jobs.length} of ${total} logic test files to run, ${total - jobs.length} read nothing that changed`);
  if (command !== 'all') for (const j of jobs) console.log(`  ${j.test}: ${j.why}`);
  if (command === 'list') return;

  const cores = sharedCores(path.join(folder, 'running'));
  if (cores.others()) console.log(`Sharing the cores with ${cores.others()} other test run(s) on this computer`);
  const slow = [];
  const next = bothEnds(jobs);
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
        const r = await runFile(test);
        done++;
        const pass = joinRecords(r.records, now);
        cpu += pass.cpu;
        if (pass.cpu > SLOW_SECONDS) slow.push({ test, cpu: pass.cpu });
        console.log(`${r.passed ? 'pass' : 'FAIL'}  ${test}  ${seconds(r.wall)}, processor ${seconds(pass.cpu)}`);
        if (r.passed) store.add(test, pass);
        else {
          failed++;
          console.log(r.output);
        }
      }),
    ),
  );
  clearTimeout(minute);
  cores.leave();
  for (const s of slow.sort((a, b) => b.cpu - a.cpu))
    console.log(`Slow: ${s.test} needs ${seconds(s.cpu)}, the limit is ${SLOW_SECONDS} s. Split it or start nearer.`);
  const load = os.loadavg()[0].toFixed(0);
  console.log(
    `${failed ? `${failed} test file(s) FAILED` : 'All passed'} in ${seconds((Date.now() - began) / 1000)}, processor ${seconds(cpu)}, load ${load}`,
  );
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) await main();
