import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const files = new Map();
let loading = null;

export async function unpackModels(buffer) {
  await MeshoptDecoder.ready;
  const size = new DataView(buffer).getUint32(0, true);
  const lengths = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  let offset = 4 + size;
  for (const [name, length] of Object.entries(lengths)) {
    files.set(name, buffer.slice(offset, offset + length));
    offset += length;
  }
  if (offset !== buffer.byteLength) throw new Error('Invalid model pack');
}

export function fetchModels() {
  return (loading ??= fetch(new URL('../../assets/models.bin', import.meta.url).href)
    .then((answer) => {
      if (!answer.ok) throw new Error('Model pack ' + answer.status);
      return answer.arrayBuffer();
    })
    .then(unpackModels));
}

export const modelNames = (prefix = '') => [...files.keys()].filter((name) => name.startsWith(prefix));

export function modelFile(name) {
  if (!files.has(name)) throw new Error('Model not loaded: ' + name);
  return files.get(name);
}

export function readGlb(buffer) {
  const size = new DataView(buffer).getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, size)));
  const start = 28 + size;
  const views = json.bufferViews.map((view) => {
    const packed = view.extensions?.EXT_meshopt_compression;
    if (!packed) return new Uint8Array(buffer, start + (view.byteOffset || 0), view.byteLength);
    const { count, byteStride, mode, filter } = packed;
    const plain = new Uint8Array(count * byteStride);
    const bytes = new Uint8Array(buffer, start + (packed.byteOffset || 0), packed.byteLength);
    MeshoptDecoder.decodeGltfBuffer(plain, count, byteStride, bytes, mode, filter);
    return plain;
  });
  return { json, views };
}
