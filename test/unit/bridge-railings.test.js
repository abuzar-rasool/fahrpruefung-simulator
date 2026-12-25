import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP } from '../../js/core/map.js';
import { decodeBuildingTile } from '../../js/core/tiles.js';
import { Poly } from '../../js/core/util.js';
import { BRIDGE, flatBridges } from '../../js/render/bridges.js';
import { bridgeRails, railMesh } from '../../js/render/railings.js';
import { decksOf } from '../../js/render/river.js';
import { STREAM_TILE, buildingTilesFor, mapRoads, roadIndex } from '../../js/render/stream-mesh.js';
import { useTown } from '../helpers/district.js';
import { townDir } from '../helpers/real-town.js';

const squareOf = (i, j) => [i, j, i + 1, j + 1].map((v) => v * STREAM_TILE);
const inside = ([x0, z0, x1, z1], { x, z }) => x >= x0 && x < x1 && z >= z0 && z < z1;

function railingsOf(id) {
  useTown(id);
  const { roads, nodes } = mapRoads(MAP);
  const index = roadIndex(roads, nodes);
  const tile = ([a, b]) => {
    const file = path.join(townDir(id), `t_${a}_${b}.bin`);
    return fs.existsSync(file)
      ? decodeBuildingTile(new Uint8Array(fs.readFileSync(file)))
      : { parts: [], ground: null };
  };
  const points = [];
  for (const [key, keys] of index) {
    const near = [...keys.roads];
    if (!near.some((i) => roads[i].flat)) continue;
    const [i, j] = key.split(',').map(Number);
    const decoded = buildingTilesFor(i, j).map(tile);
    const square = squareOf(i, j);
    for (const run of bridgeRails({ roads, near, decoded, decks: decksOf(decoded, roads), square }))
      points.push(...run.points.filter((p) => inside(square, p)).map((p) => ({ ...p, near })));
  }
  return { roads, points };
}

for (const [id, street] of [
  ['bamberg', 'Untere Brücke'],
  ['paderborn', 'Heierswall'],
  ['offenbach', 'Mühlheimer Straße'],
])
  test(`${id}: a bridge at street level has a railing on both sides, and no railing stands on a road`, () => {
    const { roads, points } = railingsOf(id);
    const lines = new Map();
    const at = (road, x, z) => {
      if (!lines.has(road)) lines.set(road, new Poly(road.pts));
      return lines.get(road).project(x, z);
    };
    const sides = new Map();
    for (const { x, z, near } of points)
      for (const i of near) {
        const road = roads[i];
        const { dist, d, s } = at(road, x, z);
        assert.ok(dist > road.hw + road.sw, `a railing stands on ${road.street || road.kind} at ${x}, ${z}`);
        const mine = road.flat?.some(([a, b]) => s >= a - 0.1 && s <= b + 0.1);
        if (mine && dist < road.hw + road.sw + 3) sides.set(road, (sides.get(road) || new Set()).add(Math.sign(d)));
      }
    assert.ok(
      [...sides].some(([road, found]) => road.street === street && found.size === 2),
      `${street} needs a railing on both sides`,
    );
  });

const RIVER = [20, 100, 500, 100, 500, 140, 20, 140];
const street = (x, more) => ({
  hw: 3,
  sw: 2,
  kind: 'town',
  pts: [0, 240].map((z) => ({ x, z })),
  flat: [[95, 145]],
  ...more,
});
const deckOver = (x0, x1) => [x0, 100, x1, 100, x1, 140, x0, 140];

function railsAt(roads, ground, { file = [0, 0], tile = file.map((v) => 2 * v) } = {}) {
  const decoded = [{ i: file[0], j: file[1], parts: [], ground: { water: [RIVER], ...ground } }];
  const near = roads.map((_, i) => i);
  const square = squareOf(...tile);
  const runs = bridgeRails({ roads, near, decoded, decks: decksOf(decoded, roads), square });
  return { runs, square, points: runs.flatMap(({ points }) => points) };
}

const columns = (points) => [...new Set(points.map(({ x }) => x.toFixed(1)))].map(Number).sort((a, b) => a - b);

test('the railing stands at the edge of the deck, over the whole length of the bridge', () => {
  const { runs, points } = railsAt([street(100)], { decks: [deckOver(93, 107)] });
  assert.deepEqual(columns(points), [93.1, 106.9]);
  assert.equal(runs.length, 2);
  for (const { points } of runs) assert.deepEqual([points[0].z, points.at(-1).z], [95, 145]);
});

test('a railing far beside the street ends soon behind the water, so it does not cross an open square', () => {
  const { points } = railsAt([street(100, { flat: [[60, 180]] })], { decks: [deckOver(85, 107)] });
  const from = (x) => points.filter((p) => Math.abs(p.x - x) < 0.05).map(({ z }) => z);
  assert.deepEqual([Math.min(...from(85.1)), Math.max(...from(85.1))], [95.5, 144.5]);
  assert.deepEqual([Math.min(...from(106.9)), Math.max(...from(106.9))], [60, 180]);
});

test('without an outline, or with one that is narrower than the pavement, the railing stands at the pavement', () => {
  for (const ground of [{}, { decks: [deckOver(96, 105.1)] }])
    assert.deepEqual(columns(railsAt([street(100)], ground).points), [94.8, 105.2]);
});

test('two roads on one deck have no railing between them', () => {
  const { points } = railsAt([street(100), street(120)], { decks: [deckOver(93, 127)] });
  assert.deepEqual(columns(points), [93.1, 126.9]);
});

test('a part of the deck beyond the road has a railing too, and none stands twice', () => {
  const { points } = railsAt([street(100, { flat: [[95, 120]] })], { decks: [deckOver(93, 107)] });
  for (const x of [93, 107]) {
    const side = points.filter((p) => Math.abs(p.x - x) < 0.2).map(({ z }) => z);
    assert.equal(side.filter((z) => z < 119.5).length, 49);
    for (let z = 95; z <= 140; z += 0.5)
      assert.ok(
        side.some((q) => Math.abs(q - z) < 0.6),
        `${x}, ${z}`,
      );
  }
});

test('a footbridge has a railing on both sides and none across its ends', () => {
  for (const water of [RIVER, [20, 98.5, 500, 98.5, 500, 141.5, 20, 141.5]]) {
    const { runs, points } = railsAt([], { water: [water], decks: [deckOver(200, 203)] });
    assert.equal(runs.length, 2);
    assert.deepEqual(columns(points), [200, 203]);
  }
});

test('a way over water has a railing on both sides, and none crosses another way', () => {
  const way = [100, 60, 100, 180];
  const { runs, points } = railsAt([], { service: [way] });
  assert.deepEqual(columns(points), [97.5, 102.5]);
  assert.equal(runs.length, 2);
  assert.ok(points.every(({ z }) => z > 98 && z < 142));
  const crossed = railsAt([], { service: [way, [20, 120, 180, 120]] }).points;
  assert.ok(crossed.length && crossed.every(({ x, z }) => Math.abs(x - 100) >= 2.3 && Math.abs(z - 120) >= 2.3));
});

test('a bridge that goes on in the next map tile or map file has no gap in the railing and none twice', () => {
  const at = (x) => [x, 60, x + 80, 60, x + 80, 64, x, 64];
  const water = [20, 40, 512, 40, 512, 90, 20, 90];
  const behind = [512, 40, 900, 40, 900, 90, 512, 90];
  const length = ({ runs, square }) => {
    const { pos } = railMesh(runs, square);
    const top = [];
    for (let k = 0; k < pos.length; k += 60) {
      const box = Array.from({ length: 20 }, (_, n) => pos.slice(k + 3 * n, k + 3 * n + 3));
      const xs = box.map(([x]) => x);
      const bar = Math.max(...xs) - Math.min(...xs);
      if (Math.max(...box.map(([, y]) => y)) === BRIDGE.parapet && bar > 0.1) top.push(bar);
    }
    return top.reduce((a, b) => a + b, 0);
  };
  const sum = (...parts) => parts.map(length).reduce((a, b) => a + b);
  const inTile = (tile) => railsAt([], { water: [water], decks: [at(230)] }, { tile });
  assert.ok(Math.abs(sum(inTile([0, 0]), inTile([1, 0])) - 160) < 0.01);
  const west = { water: [water], decks: [[480, 60, 512, 60, 512, 64, 480, 64]] };
  const east = { water: [behind], decks: [[512, 60, 513, 60, 513, 64, 512, 64]] };
  const files = [railsAt([], west, { tile: [1, 0] }), railsAt([], east, { file: [1, 0] })];
  assert.ok(Math.abs(sum(...files) - 66) < 0.01, `${sum(...files)}`);
});

const node = (arms) => ({ arms: Array.from({ length: arms }) });
const road = (more) => ({ na: node(2), nb: node(2), len: 100, trimA: 8, trimB: 8, levels: [[0, 100, 1]], ...more });

test('a railing stops where a junction begins, but not where one road goes on as the next', () => {
  assert.deepEqual(flatBridges(road({}), null), [[0, 100]]);
  assert.deepEqual(flatBridges(road({ nb: node(3) }), null), [[0, 92]]);
  assert.deepEqual(
    flatBridges(road({ na: node(4), levels: [[0, 9, 1]] }), null),
    [],
    'nothing is left of a short bridge',
  );
});

test('a raised bridge and an underpass get no second railing', () => {
  assert.deepEqual(flatBridges(road({}), { levels: [[0, 100, 1]] }), []);
  assert.deepEqual(flatBridges(road({ levels: [[20, 60, -1]] }), null), []);
});
