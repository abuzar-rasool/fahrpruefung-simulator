import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { graphRoads } from '../../js/render/stream-mesh.js';
import { fileURLToPath } from 'node:url';
import { decodeCover, encodeCover, greenCell, measuredTree, rowModel, speciesTable } from '../../js/core/cover.js';
import { Poly, mulberry32 } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { coverWindow } from '../../js/render/ground-cover.js';
import { rowOf } from '../../js/render/stream-detail.js';
import { smooth, spread } from '../../tools/build_ground_cover.js';
import { cityRecord, sourcesOf } from '../../tools/city_sources.js';
import { treeKind } from '../../tools/city_trees.js';

const TOWNS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'towns');

function randomCover(w, h) {
  const random = mulberry32(7);
  const green = new Uint8Array(w * h);
  let on = 0;
  for (let i = 0; i < green.length; i++) {
    if (random() < 0.06) on = 1 - on;
    green[i] = on;
  }
  return { cell: 2.5, x0: -310, z0: 45, w, h, green, trees: [] };
}

test('the ground cover of a town comes back cell for cell and tree for tree', () => {
  const cover = randomCover(203, 91);
  cover.trees = [
    [-3120, 510, 4, 185, 92],
    [-3100, 498, 0, 60, 30],
    [240, 3000, 7, 350, 220],
  ];
  const back = decodeCover(encodeCover(cover));
  for (let j = 0; j < cover.h; j++)
    for (let i = 0; i < cover.w; i++) assert.equal(greenCell(back, i, j), cover.green[j * cover.w + i], `${i},${j}`);
  assert.deepEqual([...back.trees], cover.trees.flat());
  assert.deepEqual([back.cell, back.x0, back.z0, back.w, back.h], [2.5, -310, 45, 203, 91]);
  assert.equal(greenCell(back, -1, 0), 1);
  assert.deepEqual(speciesTable(back.trees)['-3120,510'], [4, 185, 92]);
});

test('a damaged ground cover file is refused', () => {
  assert.throws(() => decodeCover(new Uint8Array(64)), /not a ground cover file/);
  const bytes = encodeCover(randomCover(40, 40));
  assert.throws(() => decodeCover(bytes.slice(0, -1)), /incomplete/);
  const trees = [[10, 20, 4, 185, 92]];
  assert.throws(() => decodeCover(encodeCover({ ...randomCover(40, 40), trees }).slice(0, -2)), /incomplete/);
  new DataView(bytes.buffer).setUint32(16, 41, true);
  assert.throws(() => decodeCover(bytes), /incomplete/);
});

test('driving on never fills the whole ground window in one frame, and it ends up exact', () => {
  const cover = decodeCover(encodeCover(randomCover(1600, 1400)));
  const view = coverWindow(cover);
  assert.equal(view.follow(1500, 1500), true);
  const first = view.map.image.data;
  const start = { ...view.at.value };
  assert.equal(view.follow(1600, 1500), false);
  let steps = 1;
  while (!view.follow(1500 + 262 + steps * 0.8, 1500)) {
    assert.equal(view.map.image.data, first);
    assert.equal(view.at.value.x, start.x);
    steps++;
    assert.ok(steps < 60);
  }
  assert.ok(steps >= 16, `finished in ${steps} frames`);
  assert.notEqual(view.at.value.x, start.x);
  const i0 = Math.round((view.at.value.x - cover.x0) / cover.cell);
  const j0 = Math.round((view.at.value.y - cover.z0) / cover.cell);
  for (let k = 0; k < 4000; k++) {
    const [i, j] = [(k * 37) % 1024, (k * 101) % 1024];
    assert.equal(view.map.image.data[j * 1024 + i], greenCell(cover, i0 + i, j0 + j) * 255);
  }
  assert.equal(view.follow(-300, 60), true);
});

test('a small town fits into one ground window that is filled once and never again', () => {
  const cover = decodeCover(encodeCover(randomCover(300, 200)));
  const view = coverWindow(cover);
  assert.equal(view.follow(0, 100), true);
  const version = view.map.version;
  for (let x = 0; x < 2000; x += 40) assert.equal(view.follow(x, 100), false);
  assert.equal(view.map.version, version);
  const i0 = Math.round((view.at.value.x - cover.x0) / cover.cell);
  const j0 = Math.round((view.at.value.y - cover.z0) / cover.cell);
  for (const [i, j] of [
    [0, 0],
    [299, 199],
    [140, 77],
  ])
    assert.equal(view.map.image.data[(j - j0) * 1024 + i - i0], greenCell(cover, i, j) * 255);
});

test('a finished ground window waits for a frame without other uploads', () => {
  const cover = decodeCover(encodeCover(randomCover(1600, 1400)));
  const view = coverWindow(cover);
  view.follow(1500, 1500);
  for (let i = 0; i < 80; i++) assert.equal(view.follow(1800, 1500, true), false);
  assert.equal(view.follow(1800, 1500, false), true);
});

const COVER_BUDGET = { base: 40_000, perKm2: 10_000 };
const SQUARE = 100;

function streetArea(graph) {
  const squares = new Set();
  for (const { pts } of graphRoads(graph).roads)
    for (let k = 1; k < pts.length; k++) {
      const [a, b] = [pts[k - 1], pts[k]];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 40));
      for (let q = 0; q <= steps; q++) {
        const at = (from, to) => Math.floor((from + ((to - from) * q) / steps) / SQUARE);
        squares.add(at(a.x, b.x) + ',' + at(a.z, b.z));
      }
    }
  return (squares.size * SQUARE ** 2) / 1e6;
}

test('every town with aerial photographs ships its ground cover, within the download budget', () => {
  for (const { id } of CITIES) {
    const dir = path.join(TOWNS, id, 'v1');
    const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
    const { aerial, trees } = sourcesOf(cityRecord(id));
    assert.equal(!!index.cover, !!aerial, `${id}: run npm run city:add -- ${id}`);
    if (!aerial) continue;
    const bytes = fs.readFileSync(path.join(dir, index.cover.file));
    assert.equal(bytes.length, index.cover.bytes, id);
    const size = zlib.gzipSync(bytes).length;
    const area = streetArea(JSON.parse(fs.readFileSync(path.join(dir, 'graph.json'), 'utf8')));
    const limit = COVER_BUDGET.base + COVER_BUDGET.perKm2 * area;
    assert.ok(size < limit, `${id}: ${size} bytes for ${area.toFixed(1)} km², the limit is ${Math.round(limit)}`);
    assert.ok(index.attribution.includes(aerial.credit), id);
    const cover = decodeCover(new Uint8Array(bytes));
    const green = cover.green.reduce((n, byte) => n + byte.toString(2).replaceAll('0', '').length, 0);
    const share = green / (cover.w * cover.h);
    assert.ok(share > 0.08 && share < 0.97, `${id}: ${share.toFixed(2)} green`);
    if (trees) assert.ok(cover.trees.length > 500 * 5, id);
  }
});

test('ground hidden under trees takes the value around it, and single stray cells disappear', () => {
  const w = 7;
  const state = new Uint8Array(w * 7).fill(1);
  for (const i of [23, 24, 25, 17, 31]) state[i] = 2;
  assert.ok(spread(state, w, 7).every((v) => v === 1));
  state[24] = 0;
  assert.equal(smooth(state, w, 7)[24], 1);
});

test('a tree from the cadastre keeps its height and crown, and its kind follows the species', () => {
  assert.equal(treeKind('Betula pendula'), 2);
  assert.equal(treeKind('Platanus x hispanica'), 4);
  assert.equal(treeKind('Populus nigra Italica'), 6);
  assert.equal(treeKind('Picea abies'), 7);
  assert.equal(treeKind('Tilia cordata'), 0);
  const small = measuredTree(4, 60, 40, false);
  const large = measuredTree(4, 220, 160, false);
  assert.ok(large.k > small.k * 2);
  assert.ok(measuredTree(4, 150, 200, false).width > measuredTree(4, 150, 60, false).width);
});

test('the trees of one street are one kind, and streets differ', () => {
  const streets = ['Ahornweg', 'Tulpenhofstraße', 'Buchrainweg', 'Waldstraße', 'Friedensstraße', 'Bachstraße', ''];
  const models = streets.map(rowModel);
  assert.deepEqual(models, streets.map(rowModel));
  assert.ok(new Set(models).size > 2, models.join());
  const row = (street, z) => ({
    street,
    hw: 3,
    bb: [0, 100, z, z],
    poly: new Poly([
      { x: 0, z },
      { x: 100, z },
    ]),
  });
  const model = rowOf([row('Tulpenhofstraße', 0), row('Buchrainweg', 40)]);
  for (const x of [5, 40, 90]) for (const z of [-5, 4, 8]) assert.equal(model(x, z), rowModel('Tulpenhofstraße'));
  assert.equal(model(50, 35), rowModel('Buchrainweg'));
  assert.equal(model(50, 20), null);
});
