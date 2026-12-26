import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { keepRecord, runFile, showTimes } from './logic_tests.js';

const USAGE = `PARTS='[{"file":"menus.test.js","skip":[],"part":0,"parts":1}]' node tools/browser_tests.js [tests at the same time]
  runs browser test files. A part of a file leaves out the tests of the other parts by their titles`;

const literal = (title) => title.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

export const commandFor = ({ file, skip }, titles) => [
  ...skip.map((title) => `--test-skip-pattern=^${literal(title)}$`),
  '--test-reporter=spec',
  '--test-reporter-destination=stdout',
  '--test-reporter=./tools/title_times.js',
  `--test-reporter-destination=${titles}`,
  path.join('test', 'e2e', file),
];

async function main([lanes = '1']) {
  const waiting = JSON.parse(process.env.PARTS || 'null');
  if (!waiting?.length || !(Number(lanes) >= 1)) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-browser-'));
  const failed = [];
  const times = [];
  const lane = async (number) => {
    const titles = path.join(folder, `${number}.json`);
    for (let next; (next = waiting.shift());) {
      const test = `e2e/${next.file}`;
      const result = await runFile(test, commandFor(next, titles), !!process.env.GLOWLANE_RECORDS);
      console.log(`${result.passed ? 'pass' : 'FAIL'}  ${test}\n${result.output}`);
      keepRecord(result, next.part, next.parts);
      if (!result.passed) failed.push(next.file);
      times.push([`\`${test}\``, result.wall]);
      for (const [title, time] of JSON.parse(fs.readFileSync(titles, 'utf8')))
        times.push([`\`${test}\` ${title}`, time]);
    }
  };
  await Promise.all(Array.from({ length: Number(lanes) }, (_, number) => lane(number)));
  fs.rmSync(folder, { recursive: true });
  showTimes(times);
  console.log(failed.length ? `FAILED: ${failed.join(', ')}` : 'All passed');
  if (failed.length) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) await main(process.argv.slice(2));
