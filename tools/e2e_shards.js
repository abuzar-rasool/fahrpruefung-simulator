import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');
const E2E = path.join(ROOT, 'test', 'e2e');
export const TIMES_FILE = path.join(E2E, 'durations.json');

export function e2eFiles() {
  return fs
    .readdirSync(E2E)
    .filter((f) => /^[\w.-]+\.test\.js$/.test(f))
    .sort();
}

export function readTimes() {
  return JSON.parse(fs.readFileSync(TIMES_FILE, 'utf8'));
}

export function planShards(files, times, count, unknown = null) {
  const known = files.filter((f) => f in times).map((f) => times[f]);
  const guess = unknown ?? (known.length ? Math.max(...known) : 60);
  const cost = (f) => (f in times ? times[f] : guess);
  const shards = Array.from({ length: count }, () => ({ seconds: 0, files: [] }));
  const byCost = [...files].sort((a, b) => cost(b) - cost(a) || a.localeCompare(b));
  for (const f of byCost) {
    const lightest = shards.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    lightest.files.push(f);
    lightest.seconds += cost(f);
  }
  for (const s of shards) s.files.sort();
  return shards;
}

function main() {
  const [arg = ''] = process.argv.slice(2);
  const m = arg.match(/^(\d+)\/(\d+)$/);
  const count = m ? Number(m[2]) : Number(arg);
  if (!(count >= 1)) {
    console.error('usage: node tools/e2e_shards.js <index>/<count>   (files of one shard)');
    console.error('       node tools/e2e_shards.js <count>           (the whole plan)');
    process.exit(2);
  }
  const shards = planShards(e2eFiles(), readTimes(), count);
  if (!m) {
    shards.forEach((s, i) => console.log(`${i + 1}/${count}  ~${Math.round(s.seconds)} s  ${s.files.join(' ')}`));
    return;
  }
  const index = Number(m[1]);
  if (index < 1 || index > count) {
    console.error(`shard ${index} is not between 1 and ${count}`);
    process.exit(2);
  }
  console.log(shards[index - 1].files.map((f) => path.join('test', 'e2e', f)).join(' '));
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main();
