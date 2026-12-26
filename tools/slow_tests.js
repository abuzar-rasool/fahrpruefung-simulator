import path from 'node:path';

const SHOWN = 5;
const ROOT = path.join(import.meta.dirname, '..', 'test');
const inTest = (file) => path.relative(ROOT, file).split(path.sep).join('/');

export default async function* slowTests(events) {
  const seconds = new Map();
  for await (const { type, data } of events) {
    if (!data.file) continue;
    const file = `\`${inTest(data.file)}\``;
    if (type === 'test:summary') seconds.set(file, data.duration_ms / 1000);
    if (
      type === 'test:pass' &&
      !data.nesting &&
      !data.skip &&
      data.details.type !== 'suite' &&
      file.startsWith('`e2e/')
    )
      seconds.set(`${file} ${data.name}`, data.details.duration_ms / 1000);
  }
  const slowest = [...seconds].filter(([, time]) => time >= SHOWN).sort((a, b) => b[1] - a[1]);
  yield '### Test files from 5 seconds\n\n| File | Seconds |\n|---|---|\n';
  for (const [name, time] of slowest) yield `| ${name} | ${Math.round(time)} |\n`;
}
