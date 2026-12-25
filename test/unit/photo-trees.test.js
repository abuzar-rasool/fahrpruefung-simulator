import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FROM_PHOTO, decodeCover } from '../../js/core/cover.js';
import { decodeBuildingTile, tileOf } from '../../js/core/tiles.js';
import { mulberry32 } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { roadIndex } from '../../js/render/carriageways.js';
import { streetProps } from '../../js/render/streetprops.js';
import { cityMap, photoTreesOf, plantApart, withoutTrees } from '../../tools/build_ground_cover.js';
import { cityRecord, packDir, sourcesOf } from '../../tools/city_sources.js';
import { findCrowns, hides, photoSheets, streetTrees, streetsOf } from '../../tools/photo_trees.js';

const PIXEL = 1.25;
const SIZE = 384;

function paint(x0, z0, things) {
  const random = mulberry32(11);
  const pixels = new Uint8Array(SIZE * SIZE * 2);
  for (let j = 0; j < SIZE; j++)
    for (let i = 0; i < SIZE; i++) {
      const [x, z] = [x0 + (i + 0.5) * PIXEL, z0 + (j + 0.5) * PIXEL];
      let [nir, red] = [110, 105];
      for (const t of things) {
        const at = (dx, dz) => Math.hypot(x - t.x - dx, z - t.z - dz) < t.r;
        if (!t.lawn && at(-t.r, -t.r)) [nir, red] = [20, 15];
      }
      for (const t of things)
        if (Math.hypot(x - t.x, z - t.z) < t.r)
          [nir, red] = t.lawn ? [225, 80] : [190 + 40 * random(), 45 + 45 * random()];
      pixels.set([nir, red], 2 * (j * SIZE + i));
    }
  const photo = photoSheets(x0, z0);
  photo.want(x0 + (SIZE * PIXEL) / 2, z0 + (SIZE * PIXEL) / 2, (SIZE * PIXEL) / 2 - 1);
  photo.fill({ w: SIZE, h: SIZE, channels: 2, pixels }, 0, 0);
  return photo;
}

const street = [
  {
    hw: 3,
    p: [
      { x: 0, z: 100 },
      { x: 480, z: 100 },
    ],
  },
];

test('the photo gives large crowns beside the street, no lawn, no shrub and no garden tree', () => {
  const trees = [60, 158, 161 + 14, 300].map((x) => ({ x, z: 106, r: 4 }));
  const others = [
    { x: 220, z: 105, r: 1.6 },
    { x: 260, z: 135, r: 5 },
    { x: 380, z: 112, r: 9, lawn: true },
  ];
  const found = findCrowns(paint(0, 0, [...trees, ...others]), street, []);
  assert.equal(found.length, trees.length);
  for (const t of trees)
    assert.ok(found.some((c) => Math.hypot(c.x - t.x, c.z - t.z) < 1.5 && Math.abs(c.r - t.r) < 1));
  assert.deepEqual(findCrowns(paint(0, 0, [...trees, ...others]), street, []), found);
});

test('a green roof is no tree', () => {
  const roof = [
    [50, 101],
    [70, 101],
    [70, 111],
    [50, 111],
  ];
  assert.equal(findCrowns(paint(0, 0, [{ x: 60, z: 106, r: 4 }]), street, [roof]).length, 0);
});

test('a trunk or a low crown between the driver and a sign hides it, a tree behind it does not', () => {
  const sign = { x: 100, z: 4, h: 0, top: 2.7 };
  const tree = { height: 11, crown: 8 };
  assert.ok(hides({ ...tree, x: 90, z: 3.6 }, sign));
  assert.ok(!hides({ ...tree, x: 104, z: 4 }, sign));
  assert.ok(!hides({ ...tree, x: 90, z: 9 }, sign));
  assert.ok(hides({ height: 6, crown: 6, x: 94, z: 7 }, sign));
  assert.ok(!hides({ ...tree, x: 94, z: 7 }, sign));
});

test('trees from the photo keep off roads, crossings, junctions, signs, lights and mapped trees', () => {
  const dir = packDir('frankfurt-kalbach');
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  const graph = read('graph.json');
  const M = cityMap(dir, graph);
  const tiles = read('index.json').buildings.tiles.map(([i, j]) =>
    decodeBuildingTile(new Uint8Array(fs.readFileSync(path.join(dir, `t_${i}_${j}.bin`)))),
  );
  const things = [];
  const [x0, z0] = [-240, -240];
  for (const { e, hw } of streetsOf(M))
    for (let s = 3; s < e.len; s += 13)
      for (const side of [-1, 1]) {
        const p = e.poly.at(s);
        const off = side * (hw + 1.5);
        things.push({ x: p.x - p.dz * off, z: p.z + p.dx * off, r: 4 });
      }
  const near = things.filter((t) => t.x > x0 && t.x < x0 + 480 && t.z > z0 && t.z < z0 + 480);
  const { trees, left } = streetTrees({ photo: paint(x0, z0, near), M, tiles, points: graph.streetPoints });
  assert.ok(trees.length > 20, `${trees.length} trees`);
  for (const why of ['junction', 'sign or light', 'mapped']) assert.ok(left[why] > 0, why);
  const roads = roadIndex(M);
  const mapped = tiles.flatMap(({ ground }) =>
    Array.from({ length: ground.trees.length / 2 }, (_, k) => ground.trees.slice(2 * k, 2 * k + 2)),
  );
  const { signs, lights } = streetProps(M);
  const faces = [
    ...signs.map((s) => ({ ...s, top: s.height + s.hh })),
    ...lights.flatMap(({ heads }) => heads.map((q) => ({ ...q, top: q.hgt }))),
  ];
  const crossings = graph.streetPoints.filter(([kind]) => kind === 'crossing');
  for (const t of trees) {
    const at = `${t.x}, ${t.z}`;
    assert.ok(roads.gap(t.x, t.z).gap > 0.9, at);
    assert.ok(
      mapped.every(([x, z]) => Math.hypot(x - t.x, z - t.z) >= 5),
      at,
    );
    assert.ok(
      crossings.every(([, x, z]) => Math.hypot(x - t.x, z - t.z) >= 7),
      at,
    );
    assert.ok(
      M.nodeList.every((n) => n.arms.length < 3 || Math.hypot(n.x - t.x, n.z - t.z) >= 5),
      at,
    );
    assert.ok(!faces.some((s) => Math.hypot(s.x - t.x, s.z - t.z) < 45 && hides(t, s)), at);
  }
});

test('building the ground again takes the photo trees out first and keeps the mapped ones', () => {
  const ground = { trees: [1, 2, 3.5, 4, 5, 6], lamps: [1, 1] };
  assert.deepEqual(withoutTrees(ground, new Set(['35,40'])), { trees: [1, 2, 5, 6], lamps: [1, 1] });
});

test('a joined map takes over the photo trees of its small maps and plants none beside a standing tree', () => {
  const [mapped, found, doubled] = [
    [100, 100, 3, 80, 60],
    [300, 200, FROM_PHOTO + 2, 150, 90],
    [410, 200, FROM_PHOTO + 2, 150, 90],
  ];
  const cover = { trees: [...mapped, ...found, ...doubled] };
  const taken = photoTreesOf(cover, [50, 8, 0, 0], [50, 8, 500, -700]);
  assert.deepEqual(
    taken.map(({ x, z, size }) => [x, z, size.kind, size.height, size.crown]),
    [
      [530, -680, FROM_PHOTO + 2, 150, 90],
      [541, -680, FROM_PHOTO + 2, 150, 90],
    ],
  );
  const [i, j] = tileOf(530, -680);
  const tile = { i, j, ground: { trees: [540, -680] } };
  assert.deepEqual(plantApart(taken, [tile]), [taken[0]]);
  assert.deepEqual(tile.ground.trees, [540, -680, 530, -680]);
  assert.deepEqual(plantApart(taken, [{ i: i + 5, j, ground: { trees: [] } }]), []);
});

test('every tree with a size stands in a map tile', () => {
  for (const { id } of CITIES) {
    if (!sourcesOf(cityRecord(id)).aerial) continue;
    const dir = packDir(id);
    const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
    const { trees } = decodeCover(new Uint8Array(fs.readFileSync(path.join(dir, index.cover.file))));
    const inTiles = new Set();
    for (const [i, j] of index.buildings.tiles) {
      const { ground } = decodeBuildingTile(new Uint8Array(fs.readFileSync(path.join(dir, `t_${i}_${j}.bin`))));
      for (let k = 0; ground && k < ground.trees.length; k += 2)
        inTiles.add(Math.round(ground.trees[k] * 10) + ',' + Math.round(ground.trees[k + 1] * 10));
    }
    for (let k = 0; k < trees.length; k += 5) assert.ok(inTiles.has(trees[k] + ',' + trees[k + 1]), id);
  }
});
