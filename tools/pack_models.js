import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { reorder } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const root = path.join(import.meta.dirname, '..');
const source = path.join(import.meta.dirname, 'glb');
const STEPS = { POSITION: 1 / 16384, NORMAL: 1 / 512, TEXCOORD_0: 1 / 8192 };

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO()
  .setLogger(new Logger(Logger.Verbosity.ERROR))
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

function roundAway(doc) {
  const seen = new Set();
  for (const mesh of doc.getRoot().listMeshes())
    for (const part of mesh.listPrimitives())
      for (const name of part.listSemantics()) {
        const attribute = part.getAttribute(name);
        const values = attribute.getArray();
        if (!STEPS[name] || !(values instanceof Float32Array) || seen.has(attribute)) continue;
        seen.add(attribute);
        attribute.setArray(values.map((v) => Math.round(v / STEPS[name]) * STEPS[name]));
      }
}

function smallerPictures(doc) {
  for (const picture of doc.getRoot().listTextures()) {
    const webp = execFileSync('cwebp', ['-quiet', '-q', '90', '-m', '6', '-o', '-', '--', '-'], {
      input: Buffer.from(picture.getImage()),
      maxBuffer: 16000000,
    });
    picture.setImage(new Uint8Array(webp)).setMimeType('image/webp');
    doc.createExtension(EXTTextureWebP).setRequired(true);
  }
}

async function pack(file) {
  const doc = await io.readBinary(new Uint8Array(fs.readFileSync(path.join(source, file))));
  roundAway(doc);
  smallerPictures(doc);
  await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: 'quantize' });
  return Buffer.from(await io.writeBinary(doc));
}

const files = fs
  .readdirSync(source)
  .filter((file) => file.endsWith('.glb'))
  .sort();
const packed = [];
for (const file of files) packed.push([path.basename(file, '.glb'), await pack(file)]);
const index = Buffer.from(JSON.stringify(Object.fromEntries(packed.map(([name, { length }]) => [name, length]))));
const head = Buffer.alloc(4 + Math.ceil(index.length / 4) * 4, 32);
head.writeUInt32LE(head.length - 4);
index.copy(head, 4);
fs.writeFileSync(path.join(root, 'assets', 'models.bin'), Buffer.concat([head, ...packed.map(([, glb]) => glb)]));
console.log(`${packed.length} models, ${packed.reduce((sum, [, { length }]) => sum + length, 0)} bytes`);
