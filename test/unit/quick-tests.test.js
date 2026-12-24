import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bothEnds, joinRecords, runFile, setting, whyRun } from '../../tools/logic_tests.js';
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
  for (const name of Object.keys(FILES).filter((f) => !['data/other.json', 'list/x'].includes(f))) {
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
    'folders.mjs': `import { readdirSync } from 'node:fs'; readdirSync(import.meta.dirname, { recursive: true });`,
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
