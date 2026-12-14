import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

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
        return [part, g];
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
      nrm.push(...(barrel ? [Math.round(x * 127), Math.round(y * 127), 0] : [0, 0, -127]));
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
