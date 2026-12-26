import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');
const SLOWEST_MS = 900000;
const USAGE = `PARTS='[{"file":"menus.test.js","skip":[]}]' node tools/browser_tests.js [tests at the same time] [report]
  runs browser test files. A part of a file leaves out the tests of the other parts by their titles`;

const literal = (title) => title.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

export const commandFor = ({ file, skip }, times) => [
  '--test',
  `--test-timeout=${SLOWEST_MS}`,
  ...skip.map((title) => `--test-skip-pattern=^${literal(title)}$`),
  '--test-reporter=spec',
  '--test-reporter-destination=stdout',
  '--test-reporter=./tools/slow_tests.js',
  `--test-reporter-destination=${times}`,
  path.join('test', 'e2e', file),
];

function run(part, times) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, commandFor(part, times), { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => (output += text));
    child.on('close', (code) => resolve({ passed: code === 0, output }));
  });
}

async function main([lanes = '1', report]) {
  const parts = JSON.parse(process.env.PARTS || 'null');
  if (!parts?.length || !(Number(lanes) >= 1)) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-browser-'));
  const failed = [];
  const waiting = parts.map((part, i) => ({ part, times: path.join(folder, `${i}.md`) }));
  const lane = async () => {
    for (let next; (next = waiting.shift());) {
      const { passed, output } = await run(next.part, next.times);
      console.log(`${passed ? 'pass' : 'FAIL'}  ${next.part.file}\n${output}`);
      if (!passed) failed.push(next.part.file);
      if (report) fs.appendFileSync(report, fs.readFileSync(next.times, 'utf8'));
    }
  };
  await Promise.all(Array.from({ length: Number(lanes) }, lane));
  fs.rmSync(folder, { recursive: true });
  console.log(failed.length ? `FAILED: ${failed.join(', ')}` : `All ${parts.length} parts passed`);
  if (failed.length) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) await main(process.argv.slice(2));
