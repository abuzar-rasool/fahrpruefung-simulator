import fs from 'node:fs';
import path from 'node:path';

const MAGIC = Buffer.from('GLUI', 'ascii');

export function packUiAudio(entries) {
  const index = [];
  const chunks = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    index.push([name, offset, buf.length]);
    chunks.push(buf);
    offset += buf.length;
  }
  const head = Buffer.from(JSON.stringify(index), 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32LE(head.length, 0);
  return Buffer.concat([MAGIC, len, head, ...chunks]);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] || 'public/audio/ui';
  const out = process.argv[3] || 'public/audio/ui.bin';
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.m4a'))
    .sort();
  if (!files.length) throw new Error('No .m4a files found in ' + dir);
  const entries = files.map((f) => [f.slice(0, -4), fs.readFileSync(path.join(dir, f))]);
  const packed = packUiAudio(entries);
  fs.writeFileSync(out, packed);
  console.log(`${entries.length} clips -> ${out} (${(packed.length / 1024).toFixed(1)} KB)`);
}
