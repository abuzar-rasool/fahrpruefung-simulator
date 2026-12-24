import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Buffer } from 'node:buffer';

const ROOT = path.join(import.meta.dirname, '..');
const TEX_DIR = path.join(ROOT, 'assets', 'textures');
const MODEL_DIR = path.join(ROOT, 'assets', 'street');
const API = 'https://api.polyhaven.com/files/';

const TEXTURES = [
  ['asphalt_02', 'Diffuse', 'asphalt_weathered_albedo.webp', 1024, 82],
  ['asphalt_02', 'nor_gl', 'asphalt_weathered_normal.webp', 1024, 88],
  ['asphalt_02', 'arm', 'asphalt_weathered_arm.webp', 512, 82],
  ['road_damaged_clean', 'Diffuse', 'asphalt_damage_mask.webp', 512, 80],
  ['square_cobblestone', 'Diffuse', 'gutter_cobble_albedo.webp', 512, 82],
  ['square_cobblestone', 'nor_gl', 'gutter_cobble_normal.webp', 512, 88],
  ['cobblestone_pavement', 'Diffuse', 'road_setts_albedo.webp', 1024, 74],
  ['cobblestone_pavement', 'nor_gl', 'road_setts_normal.webp', 512, 84],
  ['concrete_pavers', 'Diffuse', 'road_blocks_albedo.webp', 512, 82],
  ['concrete_pavers', 'nor_gl', 'road_blocks_normal.webp', 512, 88],
  ['square_concrete_pavers', 'Diffuse', 'pavers_gehweg_albedo.webp', 1024, 82],
  ['square_concrete_pavers', 'nor_gl', 'pavers_gehweg_normal.webp', 1024, 88],
  ['red_sandstone_wall', 'Diffuse', 'sandstone_main_albedo.webp', 1024, 82],
  ['red_sandstone_wall', 'nor_gl', 'sandstone_main_normal.webp', 1024, 88],
  ['plastered_wall_02', 'Diffuse', 'plaster_render_albedo.webp', 1024, 82],
  ['plastered_wall_02', 'nor_gl', 'plaster_render_normal.webp', 1024, 88],
  ['roof_slates_02', 'Diffuse', 'roof_slate_albedo.webp', 1024, 82],
  ['roof_slates_02', 'nor_gl', 'roof_slate_normal.webp', 1024, 88],
  ['leafy_grass', 'Diffuse', 'grass_central_albedo.webp', 1024, 82],
  ['water_manhole_cover', 'Diffuse', 'manhole_cover_albedo.webp', 512, 82],
  ['water_manhole_cover', 'nor_gl', 'manhole_cover_normal.webp', 512, 88],
];

const MODELS = [
  ['utility_box_01', 'utility-box.glb'],
  ['outdoor_table_chair_set_01', 'cafe-seating.glb'],
  ['painted_wooden_bench', 'park-bench.glb'],
];

const manifestCache = new Map();

async function getManifest(id) {
  if (!manifestCache.has(id)) {
    const res = await fetch(API + id);
    if (!res.ok) throw new Error('Manifest failed ' + id + ': ' + res.status);
    manifestCache.set(id, await res.json());
  }
  return manifestCache.get(id);
}

async function fetchBytes(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Download failed ' + url + ': ' + res.status);
  return Buffer.from(await res.arrayBuffer());
}

function toWebp(bytes, maxSize, quality) {
  const png = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      'pipe:0',
      '-vf',
      `scale='min(${maxSize},iw)':'min(${maxSize},ih)':force_original_aspect_ratio=decrease:flags=lanczos`,
      '-frames:v',
      '1',
      '-c:v',
      'png',
      '-f',
      'image2pipe',
      'pipe:1',
    ],
    { input: bytes, maxBuffer: 32000000 },
  );
  return execFileSync('cwebp', ['-quiet', '-q', String(quality), '-o', '-', '--', '-'], {
    input: png,
    maxBuffer: 32000000,
  });
}

function pickTexUrl(entry) {
  const oneK = entry['1k'] || entry['2k'];
  if (!oneK) throw new Error('No 1k/2k entry');
  return (oneK.jpg || oneK.png).url;
}

async function fetchTextures() {
  fs.mkdirSync(TEX_DIR, { recursive: true });
  for (const [id, mapKey, outName, size, quality] of TEXTURES) {
    const dest = path.join(TEX_DIR, outName);
    if (fs.existsSync(dest)) {
      console.log('skip tex', outName);
      continue;
    }
    const manifest = await getManifest(id);
    const url = pickTexUrl(manifest[mapKey]);
    const raw = await fetchBytes(url);
    const webp = toWebp(raw, size, quality);
    fs.writeFileSync(dest, webp);
    console.log('tex', outName, (webp.length / 1024).toFixed(1) + ' KB');
  }
}

async function packModel(id, outName) {
  const dest = path.join(MODEL_DIR, outName);
  if (fs.existsSync(dest)) {
    console.log('skip model', outName);
    return;
  }
  const manifest = await getManifest(id);
  const entry = manifest.gltf['1k'].gltf;
  const doc = JSON.parse((await fetchBytes(entry.url)).toString('utf8'));
  const include = entry.include || {};
  const chunks = [];
  let byteLength = 0;
  const pushChunk = (buf) => {
    const offset = byteLength;
    const pad = (4 - (buf.length % 4)) % 4;
    chunks.push(buf, Buffer.alloc(pad));
    byteLength += buf.length + pad;
    return { byteOffset: offset, byteLength: buf.length };
  };
  const bufOffsets = [];
  for (const b of doc.buffers || []) {
    const inc = include[b.uri];
    if (!inc) throw new Error('Missing buffer ' + b.uri + ' in ' + id);
    const data = await fetchBytes(inc.url);
    bufOffsets.push(pushChunk(data).byteOffset);
  }
  for (const bv of doc.bufferViews || []) {
    bv.byteOffset = (bv.byteOffset || 0) + bufOffsets[bv.buffer || 0];
    bv.buffer = 0;
  }
  doc.bufferViews = doc.bufferViews || [];
  let hasWebp = false;
  for (const im of doc.images || []) {
    if (!im.uri) continue;
    const inc = include[im.uri];
    if (!inc) throw new Error('Missing image ' + im.uri + ' in ' + id);
    const raw = await fetchBytes(inc.url);
    const normal = /nor_|normal/i.test(im.uri);
    const webp = toWebp(raw, 512, normal ? 86 : 80);
    const view = pushChunk(webp);
    const idx = doc.bufferViews.push({ buffer: 0, byteOffset: view.byteOffset, byteLength: view.byteLength }) - 1;
    delete im.uri;
    im.bufferView = idx;
    im.mimeType = 'image/webp';
    hasWebp = true;
  }
  if (hasWebp) {
    doc.extensionsUsed = [...new Set([...(doc.extensionsUsed || []), 'EXT_texture_webp'])];
    for (const tex of doc.textures || []) {
      if (tex.source != null) {
        tex.extensions = { ...(tex.extensions || {}), EXT_texture_webp: { source: tex.source } };
      }
    }
  }
  doc.buffers = [{ byteLength }];
  const jsonText = Buffer.from(JSON.stringify(doc));
  const jsonPad = (4 - (jsonText.length % 4)) % 4;
  const jsonLen = jsonText.length + jsonPad;
  const total = 12 + 8 + jsonLen + 8 + byteLength;
  const header = Buffer.alloc(20 + jsonLen + 8, 0x20);
  header.write('glTF', 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);
  header.writeUInt32LE(jsonLen, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  jsonText.copy(header, 20);
  header.writeUInt32LE(byteLength, 20 + jsonLen);
  header.writeUInt32LE(0x004e4942, 24 + jsonLen);
  fs.mkdirSync(MODEL_DIR, { recursive: true });
  const glb = Buffer.concat([header, ...chunks]);
  fs.writeFileSync(dest, glb);
  console.log('model', outName, (glb.length / 1024).toFixed(1) + ' KB');
}

async function run() {
  await fetchTextures();
  for (const [id, outName] of MODELS) await packModel(id, outName);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
