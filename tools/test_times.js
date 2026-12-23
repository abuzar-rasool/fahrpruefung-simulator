import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { e2eFiles } from './e2e_shards.js';
import { logicFiles } from './ci_plan.js';

const USAGE = `node tools/test_times.js <number of a CI run>
  takes the time of every test file from that run into test/durations.json and test/e2e/durations.json`;
const TEST = path.join(import.meta.dirname, '..', 'test');
const ROW = /\| `((?:unit|integration|e2e)\/[\w.-]+)` \| (\d+) \|/g;

const run = process.argv[2];
if (!/^\d+$/.test(run || '')) {
  console.log(USAGE);
  process.exit(2);
}
const log = execFileSync('gh', ['run', 'view', run, '--log'], { encoding: 'utf8', maxBuffer: 1 << 28 });
const measured = Object.fromEntries([...log.matchAll(ROW)].map(([, file, seconds]) => [file, Number(seconds)]));

function update(file, prefix, known, keepOld) {
  const old = JSON.parse(fs.readFileSync(file, 'utf8'));
  const times = known.map((name) => [name, measured[prefix + name] ?? (keepOld ? old[name] : undefined)]);
  fs.writeFileSync(file, JSON.stringify(Object.fromEntries(times.filter(([, time]) => time)), null, 2) + '\n');
}
update(path.join(TEST, 'durations.json'), '', logicFiles(), false);
update(path.join(TEST, 'e2e', 'durations.json'), 'e2e/', e2eFiles(), true);
console.log(`${Object.keys(measured).length} test files measured`);
