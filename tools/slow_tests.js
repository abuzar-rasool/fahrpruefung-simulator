import path from 'node:path';

const SHOWN = 5;
const ROOT = path.join(import.meta.dirname, '..', 'test');

export default async function* slowTests(events) {
  const seconds = new Map();
  for await (const { type, data } of events)
    if (type === 'test:summary' && data.file) seconds.set(path.relative(ROOT, data.file), data.duration_ms / 1000);
  const slowest = [...seconds].filter(([, time]) => time >= SHOWN).sort((a, b) => b[1] - a[1]);
  yield '### Test files from 5 seconds\n\n| File | Seconds |\n|---|---|\n';
  for (const [file, time] of slowest) yield `| \`${file}\` | ${Math.round(time)} |\n`;
}
