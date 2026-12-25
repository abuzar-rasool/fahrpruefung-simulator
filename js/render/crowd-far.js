import {
  AnimationMixer,
  BatchedMesh,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Matrix4,
  MeshStandardMaterial,
  SRGBColorSpace,
} from 'three';
import { addAll, smooth01 } from '../core/util.js';
import { rest } from './patient.js';

export const STEPS = 16;
const POSES = STEPS + 2;
const CELL = 256;
const HALF = CELL / 2;
const EDGE = 2;
const SHEET = [1024, 640];

export function packBodies(bodies) {
  const words = [bodies.length];
  for (const parts of bodies) {
    words.push(parts.length);
    for (const { vertices, index } of parts) {
      words.push(vertices, index.length);
      addAll(words, index);
    }
  }
  return new Uint8Array(new Uint16Array(words).buffer);
}

export function unpackBodies(buffer) {
  const words = new Uint16Array(buffer);
  let at = 0;
  return Array.from({ length: words[at++] }, () =>
    Array.from({ length: words[at++] }, () => {
      const vertices = words[at++];
      const count = words[at++];
      at += count;
      return { vertices, index: words.subarray(at - count, at) };
    }),
  );
}

function sheetCell(body, part) {
  if (part === 0) return [(body % 4) * CELL, Math.floor(body / 4) * CELL, CELL];
  if (part === 1) return [2 * CELL + (body % 4) * HALF, CELL + Math.floor(body / 4) * HALF, HALF];
  return [body * HALF, 2 * CELL, HALF];
}

export function skinnedParts(scene) {
  const found = [];
  scene.traverse((o) => {
    if (o.isSkinnedMesh) found.push(o);
  });
  return found;
}

export function layoutBody(meshes, parts, body) {
  const corners = [];
  const index = [];
  const uv = [];
  for (const [k, mesh] of meshes.entries()) {
    const { vertices, index: kept } = parts[k];
    const source = mesh.geometry.attributes;
    if (source.position.count !== vertices) throw new Error('crowd.bin does not match ' + mesh.name);
    const [x, y, size] = sheetCell(body, k);
    const place = new Map();
    for (const i of kept) {
      if (!place.has(i)) {
        place.set(i, corners.length);
        corners.push([mesh, i]);
        const u = Math.min(1, Math.max(0, source.uv.getX(i)));
        const v = Math.min(1, Math.max(0, source.uv.getY(i)));
        uv.push((x + EDGE + u * (size - 2 * EDGE)) / SHEET[0], (y + EDGE + v * (size - 2 * EDGE)) / SHEET[1]);
      }
      index.push(place.get(i));
    }
  }
  return { corners, index: new Uint16Array(index), uv: new Float32Array(uv) };
}

function bakePose(scene, { corners }) {
  scene.updateMatrixWorld(true);
  const position = new Float32Array(corners.length * 3);
  const normal = new Float32Array(corners.length * 3);
  const ready = new Map();
  const bone = new Matrix4();
  for (const [k, [mesh, i]] of corners.entries()) {
    let bones = ready.get(mesh);
    if (!bones) {
      const { skeleton, bindMatrix, bindMatrixInverse, matrixWorld } = mesh;
      const after = new Matrix4().multiplyMatrices(matrixWorld, bindMatrixInverse);
      bones = skeleton.bones.map((b, j) =>
        bone.copy(after).multiply(b.matrixWorld).multiply(skeleton.boneInverses[j]).multiply(bindMatrix).toArray(),
      );
      ready.set(mesh, bones);
    }
    const { position: p, normal: n, skinIndex, skinWeight } = mesh.geometry.attributes;
    const at = [p.getX(i), p.getY(i), p.getZ(i)];
    const up = [n.getX(i), n.getY(i), n.getZ(i)];
    for (let j = 0; j < 4; j++) {
      const w = skinWeight.getComponent(i, j);
      if (!w) continue;
      const m = bones[skinIndex.getComponent(i, j)];
      for (let c = 0; c < 3; c++) {
        position[k * 3 + c] += w * (m[c] * at[0] + m[4 + c] * at[1] + m[8 + c] * at[2] + m[12 + c]);
        normal[k * 3 + c] += w * (m[c] * up[0] + m[4 + c] * up[1] + m[8 + c] * up[2]);
      }
    }
    const l = Math.hypot(normal[k * 3], normal[k * 3 + 1], normal[k * 3 + 2]) || 1;
    for (let c = 0; c < 3; c++) normal[k * 3 + c] /= l;
  }
  return { position, normal };
}

export function bakeBody(scene, walk, stand, layout) {
  const mixer = new AnimationMixer(scene);
  const poses = [];
  for (const [clip, times] of [
    [walk, Array.from({ length: STEPS }, (_, i) => i / STEPS)],
    [stand, [0.1, 0.6]],
  ]) {
    const action = mixer.clipAction(clip).play();
    for (const t of times) {
      action.time = t * clip.duration;
      mixer.update(0);
      const { position, normal } = bakePose(scene, layout);
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(position, 3));
      geometry.setAttribute('normal', new BufferAttribute(normal, 3));
      geometry.setAttribute('uv', new BufferAttribute(layout.uv, 2));
      geometry.setIndex(new BufferAttribute(layout.index, 1));
      poses.push(geometry);
    }
    action.stop();
  }
  mixer.uncacheRoot(scene);
  return poses;
}

async function sheet(people) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = SHEET;
  const g = canvas.getContext('2d');
  for (const [body, meshes] of people.entries())
    for (const [part, mesh] of meshes.entries()) {
      const [x, y, size] = sheetCell(body, part);
      g.drawImage(mesh.material.map.image, x, y, size, size);
      await rest();
    }
  const map = new CanvasTexture(canvas);
  map.flipY = false;
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export async function farCrowd(people, buffer, { capacity, shadow }) {
  const bodies = unpackBodies(buffer);
  const layouts = people.map(({ scene }, i) => layoutBody(skinnedParts(scene), bodies[i], i));
  const vertices = layouts.reduce((n, l) => n + l.corners.length * POSES, 0);
  const indices = layouts.reduce((n, l) => n + l.index.length * POSES, 0);
  const material = new MeshStandardMaterial({
    map: await sheet(people.map(({ scene }) => skinnedParts(scene))),
    alphaTest: 0.4,
    roughness: 0.86,
    envMapIntensity: 0.34,
  });
  const mesh = new BatchedMesh(capacity, vertices, indices, material);
  mesh.name = 'crowd';
  mesh.castShadow = mesh.receiveShadow = shadow;
  mesh.frustumCulled = false;
  mesh.sortObjects = false;
  const first = [];
  for (const [i, { scene, walk, stand }] of people.entries()) {
    first.push(
      bakeBody(scene, walk, stand, layouts[i]).map((geometry) => {
        const id = mesh.addGeometry(geometry);
        geometry.dispose();
        return id;
      }),
    );
    await rest();
  }
  const white = new Color(0xffffff);
  for (let i = 0; i < capacity; i++) {
    mesh.addInstance(first[0][0]);
    mesh.setColorAt(i, white);
    mesh.setVisibleAt(i, false);
  }
  const matrix = new Matrix4();
  let used = 0;
  let shown = 0;
  return {
    mesh,
    start() {
      used = 0;
    },
    add(body, v, y, scale, cycle, tint, at = v) {
      if (used >= capacity) return true;
      const moving = smooth01(v.v / 0.9) > 0.5;
      const pose = moving ? Math.floor((cycle - Math.floor(cycle)) * STEPS) % STEPS : STEPS + (v.id % 2);
      const turn = Math.PI / 2 - at.h;
      const c = Math.cos(turn) * scale;
      const s = Math.sin(turn) * scale;
      matrix.set(c, 0, s, at.x, 0, scale, 0, y, -s, 0, c, at.z, 0, 0, 0, 1);
      mesh.setGeometryIdAt(used, first[body][pose]);
      mesh.setMatrixAt(used, matrix);
      mesh.setColorAt(used, tint);
      if (used >= shown) mesh.setVisibleAt(used, true);
      used++;
      return true;
    },
    end() {
      for (let i = used; i < shown; i++) mesh.setVisibleAt(i, false);
      shown = used;
      mesh.visible = used > 0;
    },
    count: () => used,
  };
}
