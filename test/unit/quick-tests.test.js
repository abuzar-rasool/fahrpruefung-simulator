import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { changedPart, functionsIn, neverRan, partsOf } from '../../tools/code_parts.js';
import { bothEnds, runFile } from '../../tools/logic_tests.js';
import { innermost, pageInputs, segmentsOf, sourceMapper } from '../../tools/page_parts.js';
import { joinRecords, namedIdle, neededTests, passStore, setting, whyRun } from '../../tools/passes.js';
import { mayStart } from '../../tools/shared_cores.js';

function sandbox(files) {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-quick-')));
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  };
  for (const [name, text] of Object.entries(files)) write(name, text);
  const pass = async (name = 'a.test.mjs') => {
    const { passed, records, output } = await runFile(path.join(folder, name));
    return { passed, output, pass: joinRecords(records, setting()) };
  };
  return { folder, write, pass, remove: (name) => fs.rmSync(path.join(folder, name)) };
}

const FILES = {
  'a.test.mjs': `
    import fs, { existsSync, readdirSync } from 'node:fs';
    import { readFile } from 'node:fs/promises';
    import { execFileSync } from 'node:child_process';
    import test from 'node:test';
    import { one } from './lib/one.mjs';
    const here = (name) => new URL(name, import.meta.url);
    test('reads in every way', async () => {
      const { late } = await import('./lib/late.mjs');
      fs.readFileSync(here('data/sync.json'), 'utf8');
      await readFile(here('data/async.json'));
      existsSync(here('data/absent.json'));
      readdirSync(here('list'));
      readdirSync(here('tree'), { recursive: true });
      fs.cpSync(here('copied'), here('data/').pathname + 'copy', { recursive: true });
      fs.rmSync(here('data/').pathname + 'copy', { recursive: true });
      execFileSync(process.execPath, [new URL('child.mjs', import.meta.url).pathname]);
      const own = fs.mkdtempSync(here('data/').pathname + 'own-');
      fs.writeFileSync(own + '/draft', String(one + late));
      fs.readFileSync(own + '/draft');
      fs.rmSync(own, { recursive: true });
    });`,
  'lib/one.mjs': `export { one } from './deep.mjs';`,
  'lib/deep.mjs': 'export const one = 1;',
  'lib/late.mjs': 'export const late = 2;',
  'child.mjs': `import fs from 'node:fs'; fs.readFileSync(new URL('data/child.json', import.meta.url));`,
  'data/sync.json': '1',
  'data/async.json': '2',
  'data/child.json': '3',
  'data/other.json': '4',
  'list/x': '',
  'tree/a/x': '',
  'copied/a/x': '',
};

test('quick run: a test that passed is left out until something it has read changes, however it was read', async () => {
  const box = sandbox(FILES);
  const { passed, output, pass } = await box.pass();
  assert.ok(passed, output);
  assert.deepEqual(pass.uncertain, []);
  const why = () => whyRun([pass], setting());
  assert.equal(why(), null, 'nothing changed');
  box.write('data/other.json', 'never read');
  assert.equal(why(), null, 'a file it does not read');
  for (const name of Object.keys(FILES).filter((f) => !['data/other.json', 'list/x', 'tree/a/x'].includes(f))) {
    box.write(name, FILES[name] + '\n');
    assert.match(why() ?? 'left out', /changed$/, name);
    box.write(name, FILES[name]);
    assert.equal(why(), null, `${name} is back`);
  }
  box.write('data/absent.json', '{}');
  assert.match(why(), /absent\.json changed/, 'a file it looked for in vain');
  box.remove('data/absent.json');
  box.write('list/y', '');
  assert.match(why(), /list changed/, 'a new file in a folder it lists');
  box.remove('list/y');
  assert.equal(why(), null);
  box.write('tree/a/y', '');
  assert.match(why(), /tree.a changed/, 'a new file deep in a folder it lists with all its folders');
  box.remove('tree/a/y');
  assert.equal(why(), null);
  assert.ok(whyRun([pass], 'another Node version'));
  assert.ok(whyRun([], setting()));
  fs.rmSync(box.folder, { recursive: true });
});

test('quick run: a test always runs when its inputs cannot be followed', async () => {
  const always = {
    'program.mjs': `import { spawnSync } from 'node:child_process'; spawnSync('git', ['--version']);`,
    'shell.mjs': `import { execSync } from 'node:child_process'; execSync('true');`,
    'promise.mjs': `import { promisify } from 'node:util'; import cp from 'node:child_process'; await promisify(cp.execFile)('true');`,
    'blind.mjs': `import { execFileSync } from 'node:child_process'; execFileSync(process.execPath, ['-e', ''], { env: {} });`,
    'worker.mjs': `import { Worker } from 'node:worker_threads'; new Worker('', { eval: true });`,
    'network.mjs': `import net from 'node:net'; net.connect(9, '127.0.0.1').on('error', () => {});`,
    'pattern.mjs': `import { globSync } from 'node:fs'; globSync('*.js');`,
  };
  const box = sandbox(always);
  for (const name of Object.keys(always)) {
    const { pass, output } = await box.pass(name);
    assert.ok(pass.uncertain.length, `${name} counted as safe ${output}`);
    assert.ok(whyRun([pass], setting()), name);
  }
  fs.rmSync(box.folder, { recursive: true });
});

test('test runs on one computer share its cores: one alone takes all, two take half each', () => {
  const run = (running, waiting = false) => ({ running, waiting });
  assert.ok(mayStart(run(7), [], 8));
  assert.ok(!mayStart(run(8), [], 8));
  assert.ok(!mayStart(run(0), [run(8)], 8), 'waits until a core is free');
  assert.ok(mayStart(run(3), [run(4, true)], 8));
  assert.ok(!mayStart(run(4), [run(3, true)], 8), 'leaves the free core to the other run');
  assert.ok(mayStart(run(6), [run(1)], 8), 'takes what the other run does not want');
});

test('quick run: short tests and long drives start side by side, so the first answers do not wait', () => {
  const next = bothEnds([3, 50, 1, 20].map((cost) => ({ test: `${cost} s`, cost })));
  assert.deepEqual(
    [next(), next(), next(), next()].map((job) => job.test),
    ['50 s', '1 s', '20 s', '3 s'],
  );
});

const CODE = `import { base } from './base.js';
const SPEED = 50;
export function limit(town) {
  return town ? SPEED : base();
}
export const rare = (a) => a.map((x) => x + 1);
function unused() {}
export const car = { stop() { return 0; }, go: async () => 1 };
`;

function afterUse(ran) {
  const { functions } = functionsIn(CODE);
  const idle = functions.filter((fn) => !ran.includes(fn.id)).map((fn) => [fn.start, fn.end]);
  const names = new Set([...neverRan(functions, idle)].map((fn) => fn.id));
  return (from, to) => {
    assert.ok(CODE.includes(from), from);
    return changedPart(partsOf(CODE), partsOf(CODE.replace(from, to)), names);
  };
}

test('chosen tests: a change inside a function runs only the tests that called this function', () => {
  const change = afterUse(['limit']);
  assert.equal(change('return town ? SPEED', 'return !town ? SPEED'), 'limit');
  assert.equal(change('x + 1', 'x + 2'), null);
  assert.equal(change('return 0', 'return 9'), null);
  assert.equal(change('function unused() {}', 'function unused() {}\nfunction added() {}'), null);
  assert.equal(change('export const rare', 'const more = () => 3;\nexport const rare'), null);
  assert.equal(
    change('function unused', "const SLOW = { town: [-3, 'a'], land: new Set([1]) };\nfunction unused"),
    null,
  );
  assert.equal(change('function unused', 'let turns = 0;\nfunction unused'), null);
  assert.equal(change('{ base }', '{ base, more }'), null);
});

test('chosen tests: a change outside of functions, or one that every user of the file feels, runs them all', () => {
  const change = afterUse(['limit']);
  for (const [from, to] of [
    ['SPEED = 50', 'SPEED = 30'],
    ["'./base.js'", "'./other.js'"],
    ["'./base.js';", "'./base.js';\nimport { more } from './more.js';"],
    ['{ base }', '{ other as base }'],
    ['{ base }', '{ base, fetch }'],
    ['const SPEED = 50;', 'const SPEED = 50;\nconst START = performance.now();'],
    ['const SPEED = 50;', 'const SPEED = 50;\nconst name = 1;'],
    ['go: async', 'leave: async'],
    ['stop()', 'halt()'],
    ['export function limit', 'function limit'],
    ['function unused() {}', ''],
    ['function unused() {}', 'function fetch() {}'],
    ['const SPEED = 50;\n', ''],
  ])
    assert.ok(change(from, to), `${from} to ${to}`);
  const moved = CODE.replace('const SPEED = 50;\n', '') + 'const SPEED = 50;\n';
  const { functions } = functionsIn(CODE);
  assert.ok(changedPart(partsOf(CODE), partsOf(moved), new Set(functions.map((fn) => fn.id))), 'another order');
});

test('chosen tests: V8 says which functions of a real test never ran, in every process of the test', async () => {
  const { passed, records, output } = await runFile('unit/bounds.test.js');
  assert.ok(passed, output);
  const pass = namedIdle(joinRecords(records, setting()));
  assert.deepEqual(pass.uncertain, []);
  const [file, names] = Object.entries(pass.idle).find(([, never]) => never.size);
  assert.ok(file.startsWith('js/'));
  const { functions } = functionsIn(fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
  assert.ok(names.size < functions.length + 1);
  const record = (idle) => ({ inputs: { 'code js/a.js': 'x' }, env: {}, uncertain: [], children: 0, idle });
  const both = [
    { ...record({ 'js/a.js': [['1-5', '7-9']] }), children: 1 },
    record({ 'js/a.js': [['7-9'], ['7-9', '1-5']] }),
  ];
  assert.deepEqual([...joinRecords(both, '').idle['js/a.js']], ['7-9']);
  assert.deepEqual(
    [...joinRecords([both[0], record({})], '').idle['js/a.js']],
    [],
    'no answer means that it may have run',
  );
});

test('chosen tests: a function of the built page counts as unused only when none of its pieces ever ran', () => {
  const text = 'function a() { return 1; }\nfunction b() { return 2; }\nfunction c() { return 3; }\n';
  const code = 'function x(){return 1}function y(){return 2+3}';
  const map = { sources: ['js/sim/made-up.js'], sourcesContent: [text], mappings: 'AAAA,aACE,sBACA,EACA' };
  const at = segmentsOf(map.mappings).map(({ column, from }) => [column, ...from]);
  assert.deepEqual(at, [
    [0, 0, 0],
    [13, 1, 2],
    [35, 2, 2],
    [37, 3, 2],
  ]);
  const pieces = 'AAAA,uBCAA';
  assert.equal(segmentsOf(pieces)[1].source, 1);
  const real = { ...map, mappings: 'AAAA,sBACA,aAAA,EACA' };
  const used = (idle) => [...sourceMapper({ code, map: real, folder: process.cwd() })([idle]).get('js/sim/made-up.js')];
  const second = [22, code.length];
  assert.deepEqual(used([[0, 22], second]), ['a', 'b', 'c']);
  assert.deepEqual(used([second]), ['b', 'c']);
  assert.deepEqual(used([[0, 22]]), ['a'], 'c was put into b, so it ran with b');
  const holder = innermost([
    { start: 0, end: 10 },
    { start: 2, end: 5 },
  ]);
  assert.deepEqual([holder(1).end, holder(3).end, holder(5).end, holder(12)], [10, 5, 10, null]);
});

test('chosen tests: a browser test runs always when its pages cannot be followed or a file has no single source', () => {
  const pass = { inputs: {}, idle: {}, uncertain: [], env: { HOME: 'x' } };
  const page = { uncertain: [], scripts: [] };
  const why = (inputs, pages = [page]) => pageInputs({ ...pass, inputs }, pages, new Map()).uncertain;
  assert.deepEqual(why({ 'content index.html': 'x', 'content node_modules/a/b.js': 'y' }), []);
  const parts = new Map([
    [
      'dist/assets/a.js',
      {
        own: ['js/app/main.js', 'js/data/towns.js'],
        all: ['js/app/main.js', 'js/data/towns.js', 'js/core/util.js', 'js/core/state.js'],
      },
    ],
    ['dist/assets/b.js', { own: ['js/core/util.js'], all: ['js/core/util.js'] }],
  ]);
  const both = { 'content dist/assets/a.js': 'x', 'content dist/assets/b.js': 'y' };
  const files = Object.keys(pageInputs({ ...pass, inputs: both }, [page], parts).inputs).filter((f) => / js/.test(f));
  assert.deepEqual(
    files.sort(),
    ['code js/app/main.js', 'code js/core/util.js', 'content js/core/state.js', 'content js/data/towns.js'],
    'the whole file counts only when no loaded part holds its code',
  );
  assert.equal(why({}, []).length, 1);
  assert.equal(why({}, [page, { uncertain: ['a page crashed'], scripts: [] }]).length, 1);
  assert.equal(why({ 'content dist/sw.js': 'x' }).length, 1);
  assert.equal(why({ 'content dist/assets/new.js': 'x' }).length, 1);
  assert.deepEqual(why({ 'content dist/boot.js': 'x' }), []);
  assert.ok(
    'content public/boot.js' in
      pageInputs({ ...pass, inputs: { 'content dist/boot.js': 'x' } }, [page], new Map()).inputs,
  );
});

test('chosen tests: what one run stored is found again, together with older runs, and an unknown test runs', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-store-'));
  const pass = (value) => ({
    setting: setting(),
    inputs: { 'content package.json': value },
    idle: {},
    env: {},
    uncertain: [],
  });
  const today = passStore(path.join(folder, 'today'), 4);
  const older = passStore(path.join(folder, 'older'), 4);
  const real = JSON.parse(JSON.stringify(pass('')));
  real.inputs = { 'kind js': 'folder' };
  older.add('unit/a.test.js', real);
  today.add('unit/a.test.js', pass('another'));
  const needed = (...stores) =>
    neededTests(
      ['unit/a.test.js', 'unit/b.test.js'],
      stores.map((s) => s.folder),
    ).map((n) => n.test);
  assert.deepEqual(
    needed(passStore(path.join(folder, 'missing'), 4)),
    ['unit/a.test.js', 'unit/b.test.js'],
    'no notes',
  );
  assert.deepEqual(needed(today), ['unit/a.test.js', 'unit/b.test.js']);
  assert.deepEqual(needed(today, older), ['unit/b.test.js']);
  today.take(older);
  assert.deepEqual(needed(today), ['unit/b.test.js']);
  fs.rmSync(folder, { recursive: true });
});
