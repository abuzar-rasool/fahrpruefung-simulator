import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import { gzipSync } from 'node:zlib';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshoptSimplifier as simplify } from 'three/addons/libs/meshopt_simplifier.module.js';
const carStyles = {
  sedan: 'family-sedan',
  gt: 'electric-gt',
  hatch: 'hatchback',
  estate: 'estate-car',
  suv: 'suv',
  van: 'family-minivan',
  vanp: 'delivery-van',
};
const unit = new THREE.Color();
function carGeometry(asset) {
  const groups = {};
  const bounds = new THREE.Box3().setFromObject(asset, true);
  const scale = 4.3 / (bounds.max.z - bounds.min.z);
  const v = new THREE.Vector3();
  const centre = bounds.getCenter(new THREE.Vector3());
  centre.y = bounds.min.y;
  const axles = [];
  const wheels = new Map();
  for (const name of ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']) {
    const wheel = asset.getObjectByName(name);
    if (!wheel) throw new Error('Missing wheel ' + name);
    const pos = new THREE.Box3()
      .setFromObject(wheel, true)
      .getCenter(new THREE.Vector3())
      .sub(centre)
      .multiplyScalar(scale);
    axles.push([pos.z, pos.y, -pos.x]);
    wheels.set(wheel, pos);
  }
  asset.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    let parent = o;
    while (parent && !wheels.has(parent)) parent = parent.parent;
    if (parent && parent.name !== 'wheel_FL') return;
    const key = parent
      ? 'wheel'
      : /^paint/.test(m.name)
        ? 'paint'
        : /^glass/.test(m.name)
          ? 'glass'
          : /^light_front/.test(m.name)
            ? 'head'
            : /^(light_rear|lamp_red|lens_red)/.test(m.name)
              ? 'tail'
              : 'trim';
    const g = (groups[key] ??= { positions: [], normals: [], colors: [], indices: [] });
    const offset = g.positions.length / 3;
    const color = ['paint', 'head', 'tail'].includes(key) ? unit : m.color;
    const { position, normal } = o.geometry.attributes;
    const mat = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld).sub(centre).multiplyScalar(scale);
      if (parent) v.sub(wheels.get(parent));
      g.positions.push(v.z, v.y, -v.x);
      v.fromBufferAttribute(normal, i).applyNormalMatrix(mat);
      g.normals.push(v.z, v.y, -v.x);
      g.colors.push(color.r, color.g, color.b);
    }
    const idx = o.geometry.index;
    for (let i = 0; i < (idx?.count ?? position.count); i++) g.indices.push(offset + (idx ? idx.getX(i) : i));
  });
  const parts = Object.entries(groups).map(([key, g]) => {
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position', new THREE.Float32BufferAttribute(g.positions, 3));
    mesh.setAttribute('normal', new THREE.Float32BufferAttribute(g.normals, 3));
    mesh.setAttribute('color', new THREE.Float32BufferAttribute(g.colors, 3));
    mesh.setIndex(g.indices);
    return [key, mesh];
  });
  const lamps = [];
  for (const [role, geometry] of parts) {
    if (role !== 'head' && role !== 'tail') continue;
    const front = role === 'head';
    const pos = geometry.attributes.position;
    for (const side of [-1, 1]) {
      let best = -Infinity;
      let i = 0;
      for (let j = 0; j < pos.count; j++) {
        const score = (front ? 1 : -1) * pos.getX(j) + side * pos.getZ(j) * 0.52;
        if (score > best) {
          i = j;
          best = score;
        }
      }
      lamps.push([
        front ? 'indF' : 'indR',
        pos.getX(i) + (front ? 0.012 : -0.012),
        pos.getY(i),
        side * Math.max(0.5, Math.abs(pos.getZ(i)) - 0.04),
        0.055,
        0.052,
        0.145,
        0,
        0,
      ]);
    }
  }
  return { parts, axles, lamps };
}
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const files = [];
const models = {};
await simplify.ready;
const tiers = [
  { paint: 4300, glass: 1100, trim: 4100, wheel: 920, head: 300, tail: 340 },
  { paint: 1150, glass: 260, trim: 680, wheel: 150, head: 80, tail: 80 },
  { paint: 350, glass: 110, trim: 150, wheel: 42, head: 26, tail: 26 },
];
function pack(g, part, tier) {
  const { position, normal, color } = g.attributes;
  const [idx] = simplify.simplify(
    g.index.array,
    position.array,
    3,
    Math.min(g.index.count, tiers[tier][part] * 3),
    [0.004, 0.024, 0.11][tier],
    ['Permissive', 'Prune'],
  );
  const [remap, n] = simplify.compactMesh(idx);
  if (!n || n > 65535) throw new Error(part + ' vertex count ' + n);
  const bytes = Buffer.alloc(n * 12 + idx.length * 2);
  for (let i = 0; i < remap.length; i++) {
    const j = remap[i];
    if (j >= n) continue;
    for (let k = 0; k < 3; k++) {
      bytes.writeInt16LE(Math.round(position.array[3 * i + k] * 8192), 6 * j + 2 * k);
      bytes.writeInt8(Math.round(normal.array[3 * i + k] * 127), 6 * n + 3 * j + k);
      bytes.writeUInt8(Math.round(255 * Math.sqrt(Math.min(1, color.array[3 * i + k]))), 9 * n + 3 * j + k);
    }
  }
  for (let i = 0; i < idx.length; i++) bytes.writeUInt16LE(idx[i], 12 * n + 2 * i);
  files.push(bytes);
  return [part, n, idx.length];
}
for (const [key, name] of Object.entries(carStyles)) {
  const file = fs.readFileSync(new URL('../assets/street/' + name + '.glb', import.meta.url));
  const end = 20 + file.readUInt32LE(12);
  const doc = JSON.parse(file.toString('utf8', 20, end));
  doc.materials = doc.materials.map(({ name, pbrMetallicRoughness: m }) => ({
    name,
    pbrMetallicRoughness: { baseColorFactor: m?.baseColorFactor },
  }));
  file.fill(32, 20, end);
  file.write(JSON.stringify(doc), 20);
  const asset = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '');
  const { parts, axles, lamps } = carGeometry(asset.scene);
  const levels = tiers.map((_, i) => parts.map(([part, g]) => pack(g, part, i)));
  models[key] = { axles, lamps, levels };
  console.log(
    key,
    levels.map((level) => level.reduce((s, [part, , n]) => s + (n / 3) * (part === 'wheel' ? 4 : 1), 0)),
  );
}
const meta = Buffer.from(JSON.stringify(models));
const header = Buffer.alloc(4 + meta.length + (meta.length % 2));
header.writeUInt32LE(meta.length);
meta.copy(header, 4);
const result = gzipSync(Buffer.concat([header, ...files]), { level: 9 });
fs.writeFileSync(new URL('../assets/street/fleet.bin', import.meta.url), result);
console.log(result.length + ' bytes');
