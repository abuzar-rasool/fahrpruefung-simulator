import path from 'node:path';

const SHOWN = 5;
const ROOT = path.join(import.meta.dirname, '..', 'test');

export default async function* slowTests(events) {
  const seconds = new Map();
  for await (const { type, data } of events) {
    if ((type !== 'test:pass' && type !== 'test:fail') || data.nesting !== 0 || !data.file) continue;
    const file = path.relative(ROOT, data.file);
    seconds.set(file, (seconds.get(file) || 0) + data.details.duration_ms / 1000);
  }
  const slowest = [...seconds].filter(([, time]) => time >= SHOWN).sort((a, b) => b[1] - a[1]);
  yield '### Test files from 5 seconds\n\n| File | Seconds |\n|---|---|\n';
  for (const [file, time] of slowest) yield `| \`${file}\` | ${Math.round(time)} |\n`;
}
