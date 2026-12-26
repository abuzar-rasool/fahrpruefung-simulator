import fs from 'node:fs';
import path from 'node:path';

const E2E = path.join(import.meta.dirname, '..', 'test', 'e2e');
const LONG_FILE = 90;

export function e2eFiles() {
  return fs
    .readdirSync(E2E)
    .filter((f) => /^[\w.-]+\.test\.js$/.test(f))
    .sort();
}

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(E2E, name), 'utf8'));
export const timesFile = (name, plain) => `${plain ? '' : 'drawn-'}${name}.json`;
export const readTimes = (plain = true) => readJson(timesFile('durations', plain));
export const titleTimes = (plain = true) => readJson(timesFile('title-durations', plain));

export function planShards(parts, count) {
  const shards = Array.from({ length: count }, () => ({ seconds: 0, parts: [] }));
  for (const part of parts.toSorted((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name))) {
    const lightest = shards.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    lightest.parts.push(part);
    lightest.seconds += part.seconds;
  }
  return shards;
}

export function splitFiles(files, times, titles, guess) {
  return files.flatMap((file) => {
    const seconds = times[file] ?? guess;
    const known = Object.entries(titles[file] ?? {}).map(([title, time]) => ({ name: title, seconds: time }));
    const sum = known.reduce((total, title) => total + title.seconds, 0);
    const count = Math.min(known.length, Math.ceil(sum / LONG_FILE));
    if (count < 2) return [{ name: file, seconds, skip: [] }];
    const shards = planShards(known, count);
    return shards.map((shard) => ({
      name: file,
      seconds: shard.seconds,
      skip: shards.filter((other) => other !== shard).flatMap((other) => other.parts.map((part) => part.name)),
    }));
  });
}
