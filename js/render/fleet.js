import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addAll } from '../core/util.js';

export function decodeFleet(buffer) {
  const size = new DataView(buffer).getUint32(0, true);
  const models = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  let offset = 4 + size + (size % 2);
  for (const model of Object.values(models)) {
    model.levels = model.levels.map((level) =>
      level.map(([part, n, count]) => {
        const g = new THREE.BufferGeometry();
        const p = new Int16Array(buffer, offset, n * 3);
        const c = new Uint8Array(buffer, offset + n * 9, n * 3);
        g.setAttribute(
          'position',
          new THREE.BufferAttribute(
            Float32Array.from(p, (x) => x / 8192),
            3,
          ),
        );
        g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buffer, offset + n * 6, n * 3), 3, true));
        g.setAttribute(
          'color',
          new THREE.BufferAttribute(
            Float32Array.from(c, (x) => (x / 255) ** 2),
            3,
          ),
        );
        g.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer, offset + n * 12, count), 1));
        offset += n * 12 + count * 2;
        g.computeBoundingSphere();
        return [part, part === 'tail' ? lensUv(g) : g];
      }),
    );
  }
  if (offset !== buffer.byteLength) throw new Error('Invalid fleet mesh pack');
  return models;
}

let loading;
export function preloadFleet() {
  return (loading ??= fetch(new URL('../../assets/street/fleet.bin', import.meta.url))
    .then(async (r) => {
      if (!r.ok) throw new Error('Vehicle pack ' + r.status);
      const raw = r.body.pipeThrough(new DecompressionStream('gzip'));
      return decodeFleet(await new Response(raw).arrayBuffer());
    })
    .catch((err) => {
      console.warn('Vehicle pack unavailable', err);
      return {};
    }));
}

const MAIN_LENS = 0.09;
const LIT_STRIP = [0.5, 0.9375];

function lensRoot(position, index) {
  const parent = Array.from({ length: position.count }, (_, i) => i);
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const same = new Map();
  for (let i = 0; i < position.count; i++) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map((n) => n.toFixed(3)).join();
    if (same.has(key)) parent[i] = root(same.get(key));
    else same.set(key, i);
  }
  for (let i = 0; i < index.length; i += 3) {
    parent[root(index[i])] = root(index[i + 1]);
    parent[root(index[i + 1])] = root(index[i + 2]);
  }
  return root;
}

function lensUv(geometry) {
  const { position } = geometry.attributes;
  const root = lensRoot(position, geometry.index.array);
  const outward = (i) => Math.abs(position.getZ(i)) + position.getX(i);
  const boxes = new Map();
  for (let i = 0; i < position.count; i++) {
    const r = root(i);
    if (!boxes.has(r)) boxes.set(r, new THREE.Box2());
    boxes.get(r).expandByPoint(new THREE.Vector2(outward(i), position.getY(i)));
  }
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const { min, max } = boxes.get(root(i));
    const main = max.y - min.y > MAIN_LENS;
    uv[i * 2] = main ? (outward(i) - min.x) / Math.max(0.001, max.x - min.x) : LIT_STRIP[0];
    uv[i * 2 + 1] = main ? (position.getY(i) - min.y) / (max.y - min.y) : LIT_STRIP[1];
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

export function tailCentre(geometry) {
  const { position, uv } = geometry.attributes;
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  const lens = [...geometry.index.array].filter((i) => position.getZ(i) > 0.3 && uv.getY(i) !== LIT_STRIP[1]);
  for (const i of lens.length ? lens : geometry.index.array)
    if (position.getZ(i) > 0.3) box.expandByPoint(point.fromBufferAttribute(position, i));
  return { x: box.min.x, y: (box.min.y + box.max.y) / 2, z: (box.min.z + box.max.z) / 2 };
}

export function lensMap() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  g.fillStyle = '#5a5a5a';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#464646';
  for (let x = 0; x < 128; x += 8) g.fillRect(x, 0, 3, 64);
  g.fillStyle = '#c8c8c8';
  for (const y of [22, 32]) g.fillRect(20, y, 84, 4);
  g.fillStyle = '#303030';
  g.fillRect(20, 42, 84, 9);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 9;
  g.strokeRect(6, 5.5, 116, 53);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function fleetLevel(prev, d2) {
  if (prev === 0 && d2 < 32 ** 2) return 0;
  if (prev === 2 && d2 > 83 ** 2) return 2;
  return d2 < 26 ** 2 ? 0 : d2 > 96 ** 2 ? 2 : 1;
}

function wheelDisc(source, radius, far) {
  source.computeBoundingBox();
  const width = source.boundingBox.max.z;
  const steps = far ? 12 : 20;
  const pos = [];
  const nrm = [];
  const color = [];
  const indices = [];
  const ring = (r, z, shade, barrel = false) => {
    const start = pos.length / 3;
    for (let i = 0; i < steps; i++) {
      const angle = (i * 2 * Math.PI) / steps;
      const x = Math.cos(angle);
      const y = Math.sin(angle);
      pos.push(r * x, r * y, z);
      addAll(nrm, barrel ? [Math.round(x * 127), Math.round(y * 127), 0] : [0, 0, -127]);
      const c = shade === 0 ? (i % 2 ? 0.13 : 0.58) : shade;
      color.push(c, c, c);
    }
    return start;
  };
  const join = (outer, inner) => {
    for (let i = 0; i < steps; i++) {
      const j = (i + 1) % steps;
      indices.push(outer + i, inner + i, inner + j, outer + i, inner + j, outer + j);
    }
  };
  join(ring(radius, width, 0.035, true), ring(radius, -width, 0.035, true));
  const rim = radius * 0.68;
  join(ring(radius, -width, 0.035), ring(rim, -width, 0.035));
  const metal = ring(rim, -width, far ? 0.32 : 0);
  const hub = pos.length / 3;
  pos.push(0, 0, -width);
  nrm.push(0, 0, -127);
  color.push(0.39, 0.39, 0.39);
  for (let i = 0; i < steps; i++) indices.push(hub, metal + ((i + 1) % steps), metal + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Int8BufferAttribute(nrm, 3, true));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(indices);
  return g;
}

export function fleetParts(levels, axles, level) {
  if (!level) return levels[0];
  const source = levels[0].find(([part]) => part === 'wheel')[1];
  const wheel = wheelDisc(source, axles[0][1], level === 2);
  if (level === 1) return levels[1].map(([part, g]) => [part, part === 'wheel' ? wheel : g]);
  const wheels = axles.map(([x, y, z]) =>
    wheel
      .clone()
      .rotateY(z > 0 ? Math.PI : 0)
      .translate(x, y, z),
  );
  return levels[2]
    .filter(([part]) => part !== 'wheel')
    .map(([part, g]) => [part, part === 'trim' ? mergeGeometries([g, ...wheels]) : g]);
}

export function bindFleetBody(meshes) {
  const { paint } = meshes;
  if (!paint.geometry.boundingSphere) paint.geometry.computeBoundingSphere();
  paint.boundingSphere = new THREE.Sphere();
  for (const mesh of Object.values(meshes)) {
    if (mesh === paint) continue;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    paint.geometry.boundingSphere.union(mesh.geometry.boundingSphere);
    mesh.boundingSphere = paint.boundingSphere;
    mesh.instanceMatrix = paint.instanceMatrix;
    mesh.userData.source = paint.userData;
  }
  return meshes;
}
