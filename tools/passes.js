import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { changedPart, functionsIn, neverRan, partsOf } from './code_parts.js';
import { digest, envInput, rangesOf, readInput } from './test_inputs.js';

const ROOT = path.join(import.meta.dirname, '..');
const OWN_FILES = [
  'tools/test_inputs.js',
  'tools/code_parts.js',
  'tools/passes.js',
  'tools/logic_tests.js',
  'tools/browser_tests.js',
  'tools/ci_plan.js',
  'tools/ci_mode.js',
  'tools/e2e_shards.js',
  '.github/workflows/ci.yml',
  'package-lock.json',
];
const PAGE_FILES = ['tools/page_parts.js', 'test/helpers/page-code.js'];
const CHROME = '/usr/bin/google-chrome';
const KEPT_ONLINE = 4;
const USAGE = `node tools/passes.js keep <records> <new store> [older stores]
  adds the tests that passed in a CI run to what is known from earlier runs`;

export const isBrowserTest = (test) => test.startsWith('e2e/');
const readText = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const cached = (read) => {
  const known = new Map();
  return (key) => {
    if (!known.has(key)) known.set(key, read(key));
    return known.get(key);
  };
};

export function setting(test = '') {
  const { type, imports, exports } = JSON.parse(readText('package.json'));
  const { env } = process;
  const runtime = [process.version, process.platform, process.arch, env.TZ, env.LANG, env.LC_ALL];
  const files = isBrowserTest(test) ? [...OWN_FILES, ...PAGE_FILES] : OWN_FILES;
  const browser =
    isBrowserTest(test) && fs.existsSync(CHROME) ? execFileSync(CHROME, ['--version'], { encoding: 'utf8' }) : '';
  return digest(JSON.stringify([runtime, type, imports, exports, browser, ...files.map(readText)]));
}

export function inputReader() {
  return cached((input) => {
    const at = input.indexOf(' ');
    return readInput(input.slice(0, at), input.slice(at + 1));
  });
}

const functionsOfFile = cached((file) => functionsIn(readText(file)).functions);
const partsOfFile = cached((file) => (fs.existsSync(path.join(ROOT, file)) ? partsOf(readText(file)) : {}));

export function changedInput(pass, now, { read = inputReader(), codeOf = () => null, partsNow = partsOfFile } = {}) {
  if (pass.setting !== now) return 'another Node version or setting';
  if (pass.uncertain.length) return pass.uncertain[0];
  for (const [name, value] of Object.entries(pass.env)) if (envInput(name) !== value) return `setting ${name}`;
  for (const [input, value] of Object.entries(pass.inputs)) {
    if (read(input) === value) continue;
    const file = input.replace(/^\S+ /, '');
    const before = input.startsWith('code ') && pass.idle?.[file] && codeOf(value);
    if (!before) return `${file} changed`;
    const names = Object.keys(before);
    const part = changedPart(before, partsNow(file), new Set(pass.idle[file].map((at) => names[at])));
    if (part) return `${file} changed: ${part}`;
  }
  return null;
}

export function whyRun(passes, now, tools) {
  const reasons = passes.map((pass) => changedInput(pass, now, tools));
  if (reasons.includes(null)) return null;
  return reasons[0] ?? 'never passed here';
}

export function joinRecords(records, now) {
  const joined = { setting: now, inputs: {}, env: {}, uncertain: [], idle: {}, cpu: 0, memory: 0 };
  let children = 0;
  for (const r of records) {
    for (const [input, value] of Object.entries(r.inputs)) {
      if ((joined.inputs[input] ??= value) !== value) joined.uncertain.push(`${input} changed during the test`);
      if (!input.startsWith('code ')) continue;
      const file = input.slice('code '.length);
      for (const never of r.idle?.[file] ?? [[]])
        joined.idle[file] = joined.idle[file] ? joined.idle[file].intersection(new Set(never)) : new Set(never);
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

export function namedIdle(pass) {
  const idle = {};
  for (const [file, list] of Object.entries(pass.idle)) {
    const same = pass.inputs[`code ${file}`] === readInput('code', file);
    idle[file] = same ? new Set([...neverRan(functionsOfFile(file), rangesOf(list))].map((fn) => fn.id)) : new Set();
    if (!same) pass.uncertain.push(`${file} changed during the test`);
  }
  return { ...pass, idle };
}

export function passStore(folder, kept) {
  const at = (...parts) => path.join(folder, ...parts);
  for (const part of ['passes', 'code']) fs.mkdirSync(at(part), { recursive: true });
  const fileOf = (test) => at('passes', test.replace(/\W+/g, '-') + '.json');
  const readJson = (file, otherwise) => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return otherwise;
    }
  };
  const write = (file, value) => {
    const draft = `${file}.${process.pid}`;
    fs.writeFileSync(draft, JSON.stringify(value));
    fs.renameSync(draft, file);
  };
  const read = (test) => readJson(fileOf(test), []);
  const codeOf = cached((hash) => readJson(at('code', `${hash}.json`), null));
  const keepCode = (hash, parts) => {
    if (parts && !fs.existsSync(at('code', `${hash}.json`))) write(at('code', `${hash}.json`), parts);
  };
  const keep = (test, passes) => {
    const seen = new Set();
    const different = passes.filter(({ setting: under, inputs, idle }) => {
      const key = JSON.stringify([under, inputs, idle]);
      return !seen.has(key) && seen.add(key);
    });
    write(fileOf(test), different.slice(0, kept));
  };
  const add = (test, pass) => {
    const idle = {};
    for (const [file, names] of Object.entries(pass.idle)) {
      const parts = partsOfFile(file);
      keepCode(pass.inputs[`code ${file}`], parts);
      idle[file] = Object.keys(parts).flatMap((id, i) => (names.has(id) ? [i] : []));
    }
    keep(test, [{ ...pass, idle }, ...read(test)]);
  };
  const take = (other) => {
    for (const name of fs.readdirSync(path.join(other.folder, 'passes'))) {
      const passes = readJson(path.join(other.folder, 'passes', name), []);
      for (const pass of passes)
        for (const file of Object.keys(pass.idle ?? {})) {
          const hash = pass.inputs[`code ${file}`];
          keepCode(hash, other.codeOf(hash));
        }
      keep(name.slice(0, -'.json'.length), [...read(name.slice(0, -'.json'.length)), ...passes]);
    }
  };
  const tidy = () => {
    const used = new Set();
    for (const name of fs.readdirSync(at('passes')))
      for (const pass of readJson(at('passes', name), []))
        for (const file of Object.keys(pass.idle ?? {})) used.add(`${pass.inputs[`code ${file}`]}.json`);
    for (const name of fs.readdirSync(at('code'))) if (!used.has(name)) fs.rmSync(at('code', name));
  };
  return { folder, read, codeOf, add, take, tidy };
}

export function neededTests(tests, folders) {
  const stores = folders.filter((folder) => fs.existsSync(folder)).map((folder) => passStore(folder, KEPT_ONLINE));
  const codeOf = (hash) => stores.map((store) => store.codeOf(hash)).find(Boolean);
  const read = inputReader();
  const settingOf = cached((browser) => setting(browser ? 'e2e/' : ''));
  return tests.flatMap((test) => {
    const passes = stores.flatMap((store) => store.read(test));
    const why = whyRun(passes, settingOf(isBrowserTest(test)), { read, codeOf });
    return why ? [{ test, why }] : [];
  });
}

const allParts = (records) => {
  const [{ parts }] = records;
  return records.length === parts && new Set(records.map((record) => record.part)).size === parts;
};

async function keepRun(records, target, older) {
  const store = passStore(target, KEPT_ONLINE);
  const byTest = new Map();
  for (const name of fs.existsSync(records) ? fs.readdirSync(records, { recursive: true }) : []) {
    if (!name.endsWith('.json')) continue;
    const record = JSON.parse(fs.readFileSync(path.join(records, name), 'utf8'));
    byTest.set(record.test, [...(byTest.get(record.test) ?? []), record]);
  }
  const complete = [...byTest].filter(([, list]) => allParts(list));
  const pages = complete.some(([test]) => isBrowserTest(test)) ? await import('./page_parts.js') : null;
  const built = pages && (await pages.builtFiles());
  let always = 0;
  for (const [test, list] of complete) {
    const joined = list.map((record) => joinRecords(record.records, record.setting));
    let pass = joinParts(joined);
    if (isBrowserTest(test))
      pass = pages.pageInputs(
        pass,
        list.flatMap((record) => record.pages),
        built,
      );
    if (pass.uncertain.length) {
      always++;
      console.log(`runs always: ${test}, because it ${pass.uncertain[0]}`);
    }
    store.add(test, pass);
  }
  for (const folder of older.filter((name) => fs.existsSync(path.join(name, 'passes'))))
    store.take(passStore(folder, KEPT_ONLINE));
  store.tidy();
  console.log(`${complete.length} tests passed in this run and are noted, ${always} of them run always`);
}

function joinParts(parts) {
  const [first, ...others] = parts;
  const joined = joinRecords(
    parts.map(({ inputs, env, uncertain, idle, cpu, memory }) => ({
      inputs,
      env,
      uncertain,
      cpu,
      memory,
      children: 0,
      idle: Object.fromEntries(Object.entries(idle).map(([file, list]) => [file, [[...list]]])),
    })),
    first.setting,
  );
  joined.uncertain = parts.flatMap((part) => part.uncertain);
  if (others.some((part) => part.setting !== first.setting)) joined.uncertain.push('ran on different machines');
  return namedIdle(joined);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const [command, records, target, ...older] = process.argv.slice(2);
  if (command !== 'keep' || !target) {
    console.error(USAGE);
    process.exitCode = 2;
  } else await keepRun(records, target, older);
}
