import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { decodeBuildingTile } from '../../js/core/tiles.js';
import { Poly } from '../../js/core/util.js';
import { BRIDGE, heightLine } from '../../js/render/bridges.js';
import { NEAR_TREES, usualWidth } from '../../js/render/crown.js';
import { propsLoad } from '../../js/render/props.js';
import { TREE_FIELDS } from '../../js/render/stream-detail.js';
import { STREAM_TILE, buildingTilesFor, meshTile, tileParts } from '../../js/render/stream-mesh.js';
import { TREE_VARS } from '../../js/render/trees.js';
import { townDir } from './real-town.js';
import './models.js';

const TRUCK = 4;
export const BAND = 0.5;
const BESIDE = 14;

function widthAtHeight(triangles) {
  const bands = [];
  for (const corners of triangles) {
    const heights = corners.map((p) => Math.max(0, p.y));
    const wide = Math.max(...corners.map((p) => Math.hypot(p.x, p.z)));
    for (let b = Math.floor(Math.min(...heights) / BAND); b <= Math.max(...heights) / BAND; b++)
      bands[b] = Math.max(bands[b] || 0, wide);
  }
  return Array.from(bands, (wide) => wide || 0);
}

function* trianglesOf({ index, attributes: { position } }, matrix, scale = 1) {
  for (let k = 0; k < index.count; k += 3)
    yield [0, 1, 2].map((c) => {
      const p = new Vector3().fromBufferAttribute(position, index.getX(k + c));
      return (matrix ? p.applyMatrix4(matrix) : p).multiplyScalar(scale);
    });
}

async function nearModel(name) {
  const file = fs.readFileSync(new URL(`../../assets/street/${name}.glb`, import.meta.url));
  const end = 20 + file.readUInt32LE(12);
  const doc = JSON.parse(file.toString('utf8', 20, end));
  doc.materials = doc.materials.map(() => ({}));
  file.fill(32, 20, end);
  file.write(JSON.stringify(doc), 20);
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buffer, '');
  scene.updateMatrixWorld(true);
  const meshes = [];
  scene.traverse((o) => o.isMesh && meshes.push(o));
  return { meshes, height: new Box3().setFromObject(scene).max.y };
}

async function treeShapes() {
  const geo = propsLoad();
  const shapes = [];
  for (const [v, name] of TREE_VARS.entries()) {
    const parts = [geo[name + '_leaf'], geo[name + '_wood']];
    const top = Math.max(...parts.map((g) => g.boundingBox.max.y));
    const triangles = parts.flatMap((g) => [...trianglesOf(g)]);
    if (NEAR_TREES[v]) {
      const { meshes, height } = await nearModel(NEAR_TREES[v]);
      for (const o of meshes)
        for (const corners of trianglesOf(o.geometry, o.matrixWorld, top / height)) triangles.push(corners);
    }
    shapes.push({ top, triangles, bands: widthAtHeight(triangles) });
  }
  return shapes;
}
export const shapes = await treeShapes();

export const treesOf = (rows) =>
  Array.from({ length: rows.length / TREE_FIELDS }, (_, i) => {
    const [x, z, k, v, turn, , , , width] = rows.slice(i * TREE_FIELDS, (i + 1) * TREE_FIELDS);
    return { x, z, k, v, turn, width: width || usualWidth(x, z) };
  });

export const raisedLines = (roads) =>
  roads
    .filter((r) => !r.lot && r.pts.some((p) => p.y > BRIDGE.flat))
    .map((r) => {
      const [xs, zs] = [r.pts.map((p) => p.x), r.pts.map((p) => p.z)];
      const box = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
      return { street: r.street, hw: r.hw, poly: new Poly(r.pts), y: heightLine(r), box };
    });

const beside = ({ box, hw }, { x, z }) => {
  const far = hw + BESIDE;
  return x > box[0] - far && x < box[1] + far && z > box[2] - far && z < box[3] + far;
};

export function mayHangOverLane({ x, z, k, v, width }, { hw, poly, y }) {
  const { s, dist } = poly.project(x, z);
  if (dist > hw + BESIDE) return false;
  const { bands } = shapes[v];
  for (let at = Math.max(0, s - BESIDE); at <= Math.min(poly.len, s + BESIDE); at++) {
    const road = y(at);
    if (road <= BRIDGE.flat) continue;
    const p = poly.at(at);
    const along = (x - p.x) * p.dx + (z - p.z) * p.dz;
    const across = Math.abs((z - p.z) * p.dx - (x - p.x) * p.dz) - hw;
    const gap = Math.hypot(along, Math.max(0, across));
    for (let b = Math.floor(road / k / BAND); b * BAND * k < road + TRUCK && b < bands.length; b++)
      if (bands[b] * k * width > gap) return true;
  }
  return false;
}

function leafOverLane({ x, z, k, v, turn, width }, { hw, poly, y }) {
  const [c, s, wide] = [Math.cos(turn), Math.sin(turn), k * width];
  return shapes[v].triangles.some((corners) =>
    [
      [4, 0, 0],
      [0, 4, 0],
      [0, 0, 4],
      [2, 2, 0],
      [0, 2, 2],
      [2, 0, 2],
      [2, 1, 1],
      [1, 2, 1],
      [1, 1, 2],
    ].some((share) => {
      const [px, py, pz] = ['x', 'y', 'z'].map((axis) =>
        corners.reduce((sum, p, i) => sum + (p[axis] * share[i]) / 4, 0),
      );
      const at = poly.project(x + (px * c + pz * s) * wide, z + (pz * c - px * s) * wide);
      const road = y(at.s);
      return at.dist < hw && road > BRIDGE.flat && py * k > road && py * k < road + TRUCK;
    }),
  );
}

export function buildingFiles(id) {
  const files = new Map();
  return (at) => {
    const file = path.join(townDir(id), `t_${at.join('_')}.bin`);
    if (!files.has(file))
      files.set(
        file,
        fs.existsSync(file) ? decodeBuildingTile(new Uint8Array(fs.readFileSync(file))) : { parts: [], flags: [] },
      );
    return files.get(file);
  };
}

export function checkTiles(jobs, lines, tile) {
  const wrong = [];
  let checked = 0;
  for (const { key, roads, nodes, keys, species } of jobs) {
    const [i, j] = key.split(',').map(Number);
    const middle = { x: (i + 0.5) * STREAM_TILE, z: (j + 0.5) * STREAM_TILE };
    const around = lines.filter((line) => beside({ ...line, hw: line.hw + STREAM_TILE / 2 }, middle));
    if (!around.length) continue;
    const decoded = buildingTilesFor(i, j).map(tile);
    const parts = tileParts(decoded, i, j);
    const { trees } = meshTile({ i, j, parts, roads, nodes, keys, species, detail: true, skipRoads: true, decoded });
    for (const tree of treesOf(trees)) {
      const near = around.filter((line) => beside(line, tree));
      if (!near.length) continue;
      checked++;
      const hit = near.find((line) => mayHangOverLane(tree, line) && leafOverLane(tree, line));
      if (hit) wrong.push(`${hit.street} ${Math.round(tree.x)},${Math.round(tree.z)}`);
    }
  }
  assert.ok(checked > 40, `${checked} trees beside raised roads`);
  assert.deepEqual(wrong, []);
}
