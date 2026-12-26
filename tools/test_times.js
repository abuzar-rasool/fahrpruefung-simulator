import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { e2eFiles } from './e2e_shards.js';
import { logicFiles } from './ci_plan.js';

const USAGE = `node tools/test_times.js <number of a CI run> [more runs]
  writes the middle time of every test file in these runs into test/durations.json and test/e2e/durations.json,
  and of every browser test into test/e2e/title-durations.json. The machines differ, so take three runs or more`;
const TEST = path.join(import.meta.dirname, '..', 'test');
const ROW = /\| `((?:unit|integration|e2e)\/[\w.-]+)`(?: (.+?))? \| (\d+) \|/g;

export function timesIn(log) {
  const files = new Map();
  const titles = new Map();
  for (const [, file, title, seconds] of log.matchAll(ROW)) {
    if (title) titles.set(`${file} ${title}`, Number(seconds));
    else files.set(file, (files.get(file) ?? 0) + Number(seconds));
  }
  return { files, titles };
}

export function middle(runs) {
  const all = new Map();
  for (const run of runs) for (const [name, seconds] of run) all.set(name, [...(all.get(name) ?? []), seconds]);
  return new Map([...all].map(([name, list]) => [name, list.sort((a, b) => a - b)[Math.floor(list.length / 2)]]));
}

function main(runs) {
  if (!runs.length || !runs.every((run) => /^\d+$/.test(run))) {
    console.log(USAGE);
    process.exitCode = 2;
    return;
  }
  const measured = runs.map((run) =>
    timesIn(execFileSync('gh', ['run', 'view', run, '--log'], { encoding: 'utf8', maxBuffer: 1 << 29 })),
  );
  const files = middle(measured.map((run) => run.files));
  const titles = middle(measured.map((run) => run.titles));
  const write = (name, value) => fs.writeFileSync(path.join(TEST, name), JSON.stringify(value, null, 2) + '\n');
  const update = (name, known, prefix, wanted) => {
    const old = JSON.parse(fs.readFileSync(path.join(TEST, name), 'utf8'));
    write(
      name,
      Object.fromEntries(
        wanted.flatMap((f) => ((files.get(prefix + f) ?? old[f]) ? [[f, files.get(prefix + f) ?? old[f]]] : [])),
      ),
    );
  };
  update('durations.json', files, '', logicFiles());
  update('e2e/durations.json', files, 'e2e/', e2eFiles());
  const old = JSON.parse(fs.readFileSync(path.join(TEST, 'e2e/title-durations.json'), 'utf8'));
  const titlesOf = (file) => {
    const start = `e2e/${file} `;
    const own = [...titles].filter(([name]) => name.startsWith(start));
    return own.length
      ? Object.fromEntries(own.map(([name, seconds]) => [name.slice(start.length), seconds]))
      : old[file];
  };
  write(
    'e2e/title-durations.json',
    Object.fromEntries(e2eFiles().flatMap((file) => (titlesOf(file) ? [[file, titlesOf(file)]] : []))),
  );
  console.log(`${files.size} test files and ${titles.size} browser tests measured`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main(process.argv.slice(2));
