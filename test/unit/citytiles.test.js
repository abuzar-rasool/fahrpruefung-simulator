import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { BUILDINGS } from '../../js/data/buildings_offenbach.js';
import { BUILDING_TILE, ON_ROAD, decodeBuildingTile, encodeBuildingTile, tileOf } from '../../js/core/tiles.js';
import { readCity } from '../helpers/fidelity.js';

const DIR = path.join(import.meta.dirname, '..', '..', 'public', 'towns', 'offenbach', 'v1');
const BUDGET = { firstDrive: 1.5e6, nearStart: 1000, city: 4.5e6 };

test('a building tile gives back every wall and roof of the real-building data unchanged', () => {
  const groups = new Map();
  for (const part of BUILDINGS.parts) {
    const key = tileOf(part[1][0], part[1][1]).join(',');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(part);
  }
  for (const [key, parts] of groups) {
    const [i, j] = key.split(',').map(Number);
    const flags = parts.map((p, k) => (k % 3 === 0 ? ON_ROAD : 0));
    const back = decodeBuildingTile(encodeBuildingTile(i, j, parts, flags));
    assert.equal(back.i, i);
    assert.equal(back.j, j);
    assert.deepEqual(back.flags, flags);
    assert.deepEqual(back.parts, parts);
  }
});

test('a building tile is smaller than the same buildings as text', () => {
  const parts = BUILDINGS.parts.filter((p) => tileOf(p[1][0], p[1][1]).join(',') === '1,1');
  assert.ok(parts.length > 100);
  const bin = zlib.gzipSync(encodeBuildingTile(1, 1, parts)).length;
  const text = zlib.gzipSync(JSON.stringify(parts)).length;
  assert.ok(bin < text * 0.8, `binary ${bin} B, text ${text} B`);
});

test('a file that is not a building tile is refused', () => {
  assert.throws(() => decodeBuildingTile(new Uint8Array(16)), /not a building tile/);
});

test('every building tile listed for the city is on disk with the size the index says', () => {
  const index = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));
  assert.equal(index.buildings.size, BUILDING_TILE.size);
  let parts = 0;
  for (const [i, j, n, bytes] of index.buildings.tiles) {
    const data = fs.readFileSync(path.join(DIR, `t_${i}_${j}.bin`));
    assert.equal(data.length, bytes);
    const tile = decodeBuildingTile(new Uint8Array(data));
    assert.equal(tile.parts.length, n);
    for (const p of tile.parts) assert.deepEqual(tileOf(p[1][0], p[1][1]), [i, j]);
    parts += n;
  }
  assert.equal(parts, index.buildings.parts);
});

test('the city download before the first drive stays within the budget', () => {
  const index = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));
  const city = readCity();
  const [sx, sz] = city.start;
  const size = BUILDING_TILE.size;
  const near = index.buildings.tiles.filter(([i, j]) => {
    const dx = Math.max(i * size - sx, 0, sx - (i + 1) * size);
    const dz = Math.max(j * size - sz, 0, sz - (j + 1) * size);
    return Math.hypot(dx, dz) < BUDGET.nearStart;
  });
  const indexGzip = zlib.gzipSync(fs.readFileSync(path.join(DIR, 'index.json'))).length;
  const first = index.graph.gzip + indexGzip + near.reduce((s, t) => s + t[4], 0);
  assert.ok(near.length >= 9, `tiles near the start: ${near.length}`);
  assert.ok(first <= BUDGET.firstDrive, `before the first drive: ${(first / 1e6).toFixed(2)} MB gzip`);
  const all = index.graph.gzip + index.buildings.tiles.reduce((s, t) => s + t[4], 0);
  assert.ok(all <= BUDGET.city, `whole city: ${(all / 1e6).toFixed(2)} MB gzip`);
});

test('the ground in a city tile comes back with every area, line, tree, lamp, stop and shop', () => {
  const ground = {
    parking: [[520.1, 530.2, 540.3, 530.2, 540.3, 545.5]],
    yard: [],
    green: [[600, 600, 610, 600, 610, 610, 600, 610]],
    pitch: [],
    wood: [],
    water: [],
    service: [[515, 515, 560.4, 520.9]],
    lane: [],
    fence: [[700.5, 700, 720, 705.5]],
    wall: [],
    hedge: [],
    trees: [530, 540, 531.5, 541.5],
    lamps: [550.2, 560.1],
    stops: [],
    shops: [600.5, 650.5, 3, 610, 660, -1],
  };
  const back = decodeBuildingTile(encodeBuildingTile(1, 1, [], [], ground));
  assert.deepEqual(back.ground, ground);
  const bridge = { ...ground, decks: [[520, 520, 540, 520, 540, 530.5]] };
  assert.deepEqual(decodeBuildingTile(encodeBuildingTile(1, 1, [], [], bridge)).ground, bridge);
  assert.deepEqual(back.parts, []);
});
