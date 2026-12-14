import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { Buffer } from 'node:buffer';

const root = path.join(import.meta.dirname, '..');
const output = path.join(root, 'assets', 'street');
const source = process.argv[2];
if (!source) throw new Error('Provide the folder of CC0 GLBs named by slug');
const inputs = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'street-assets.json'), 'utf8'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-basis-'));
const basis = path.join(root, 'node_modules/three/examples/jsm/libs/basis/basis_transcoder');
const file = path.join(tmp, 'basis.cjs');
fs.copyFileSync(basis + '.js', file);
const decoder = await createRequire(import.meta.url)(file)({ wasmBinary: fs.readFileSync(basis + '.wasm') });
fs.unlinkSync(file);
fs.rmdirSync(tmp);
decoder.initializeBasis();
fs.mkdirSync(output, { recursive: true });

function webp(bytes, image) {
  const ktx = new decoder.KTX2File(new Uint8Array(bytes));
  if (!ktx.isValid() || !ktx.startTranscoding()) throw new Error(image.name);
  const w = ktx.getWidth();
  const h = ktx.getHeight();
  const raw = new Uint8Array(ktx.getImageTranscodedSizeInBytes(0, 0, 0, 13));
  if (!ktx.transcodeImage(raw, 0, 0, 0, 13, 0, -1, -1)) throw new Error(image.name);
  ktx.close();
  ktx.delete();
  const limit = /color|paint/.test(image.name) ? 1024 : 512;
  const args = [
    '-v',
    'error',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-s',
    w + 'x' + h,
    '-i',
    'pipe:0',
    '-frames:v',
    '1',
  ];
  if (w > limit) args.push('-vf', 'scale=' + limit + ':-1:flags=lanczos');
  const png = execFileSync('ffmpeg', [...args, '-c:v', 'png', '-f', 'image2pipe', 'pipe:1'], {
    input: raw,
    maxBuffer: 16000000,
  });
  return execFileSync('cwebp', ['-quiet', '-q', '87', '-o', '-', '--', '-'], { input: png, maxBuffer: 16000000 });
}

for (const item of inputs) {
  const b = fs.readFileSync(path.join(source, item.slug + '.glb'));
  if (item.license !== 'CC0-1.0' || createHash('sha256').update(b).digest('hex') !== item.sha256)
    throw new Error(item.slug);
  const length = b.readUInt32LE(12);
  const doc = JSON.parse(b.subarray(20, 20 + length));
  const data = b.subarray(28 + length);
  const parts = [];
  let size = 0;
  for (const [i, bv] of doc.bufferViews.entries()) {
    const v = bv.extensions?.EXT_meshopt_compression || bv;
    if (v.buffer !== 0) throw new Error('Unexpected buffer');
    const start = v.byteOffset || 0;
    let chunk = data.subarray(start, start + v.byteLength);
    const im = doc.images.find((x) => x.bufferView === i);
    if (im) {
      chunk = webp(chunk, im);
      im.mimeType = 'image/webp';
    }
    v.byteOffset = size;
    v.byteLength = chunk.length;
    const padding = (4 - (chunk.length % 4)) % 4;
    parts.push(chunk, Buffer.alloc(padding));
    size += chunk.length + padding;
  }
  doc.buffers[0].byteLength = size;
  const text = Buffer.from(JSON.stringify(doc).replaceAll('KHR_texture_basisu', 'EXT_texture_webp'));
  const n = Math.ceil(text.length / 4) * 4;
  const header = Buffer.alloc(28 + n, 32);
  header.write('glTF');
  for (const [i, v] of [
    [4, 2],
    [8, header.length + size],
    [12, n],
    [16, 0x4e4f534a],
    [20 + n, size],
    [24 + n, 0x004e4942],
  ])
    header.writeUInt32LE(v, i);
  text.copy(header, 20);
  fs.writeFileSync(path.join(output, item.slug + '.glb'), Buffer.concat([header, ...parts]));
  console.log(item.slug, size);
}
