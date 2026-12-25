import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { decodeBuildingTile } from '../../js/core/tiles.js';
import { MAP } from '../../js/core/map.js';
import { pierFootings } from '../../js/render/bridges.js';
import { GeoB } from '../../js/render/lod2mesh.js';
import { RIVER, RIVER_ORDER, bridgeDecks, decksOf, riverMeshes, riverPieces } from '../../js/render/river.js';
import { ripples } from '../../js/render/river-water.js';
import { PROP_FIELDS, TREE_FIELDS, LAMP_TOPS, tileGround } from '../../js/render/stream-detail.js';
import {
  STREAM_TILE,
  buildingTilesFor,
  mapRoads,
  meshTile,
  roadIndex,
  tileParts,
} from '../../js/render/stream-mesh.js';
import { useTown } from '../helpers/district.js';

const everywhere = () => true;
const pairsOf = (list) => Array.from({ length: list.length / 2 }, (_, k) => [list[2 * k], list[2 * k + 1]]);
const meshesOf = (water, more = {}) => {
  const plain = new GeoB();
  const river = riverPieces(water);
  const [bed, surface, lid] = riverMeshes(river, { plain, inTile: everywhere, ...more });
  return { river, plain, bed: bed.g, surface: surface.g, lid: lid.g };
};
const points = ({ pos }) => Array.from({ length: pos.length / 3 }, (_, k) => pos.slice(3 * k, 3 * k + 3));
const lowest = (g) => points(g).filter(([, y]) => y < RIVER.deep);

const WEST = [100, 20, 256, 20, 256, 60, 100, 60];
const EAST = [256, 20, 400, 20, 400, 60, 256, 60];

test('the water of a river lies almost two metres below the street, a small pond is shallow', () => {
  assert.ok(points(meshesOf([WEST]).surface).every(([, y]) => y === RIVER.deep) && RIVER.deep < -1.5);
  const pond = [10, 10, 30, 10, 30, 30, 10, 30];
  assert.ok(points(meshesOf([pond]).surface).every(([, y]) => y === RIVER.shallow));
});

test('a small piece that belongs to a river is as deep as the river', () => {
  const small = [100, 60, 110, 60, 110, 70, 100, 70];
  const next = [100, 70, 110, 70, 110, 80, 100, 80];
  const { pieces } = riverPieces([next, small, WEST]);
  assert.deepEqual(
    pieces.map((piece) => piece.deep),
    [true, true, true],
  );
});

test('a river goes on in the next map tile: no wall across it, and both banks meet', () => {
  const [west, east] = [WEST, EAST].map((water) => lowest(meshesOf([water]).bed));
  const across = [...west, ...east].filter(([x, , z]) => Math.abs(x - 256) < 0.1 && z > 23 && z < 57);
  assert.deepEqual(across, []);
  const ends = (list) =>
    [
      ...new Set(
        list.filter(([x, , z]) => Math.abs(x - 256) < 0.01 && z > 20 && z < 60).map(([, , z]) => z.toFixed(2)),
      ),
    ].sort();
  assert.ok(ends(west).length === 2);
  assert.deepEqual(ends(west), ends(east));
});

test('the bank around an island that hangs on the outline by a line has no gap', () => {
  const island = [140, 30, 140, 45, 160, 45, 160, 30];
  const outline = [100, 20, 140, 20, ...island, 140, 30, 140, 20, 220, 20, 220, 60, 100, 60];
  const bed = lowest(meshesOf([outline]).bed);
  const feet = new Set(
    bed.filter(([x, , z]) => Math.hypot(x - 140, z - 30) < 3).map(([x, , z]) => x.toFixed(2) + ' ' + z.toFixed(2)),
  );
  feet.delete('140.00 30.00');
  const corner = [...feet].filter((at) => at.split(' ').every((v, k) => Math.abs(Number(v) - [140, 30][k]) > 0.05));
  assert.equal(corner.length, 1, [...feet].join(' | '));
});

test('a bank that runs 10 cm beside the tile border is drawn', () => {
  const { bed } = meshesOf([[256, 20, 256, 30, 256.1, 30.6, 256.5, 31.6, 260, 60, 320, 60, 320, 20]]);
  const near = points(bed).filter(([x, y, z]) => y > -0.1 && Math.abs(x - 256) < 0.12 && z > 29.9 && z < 30.7);
  assert.ok(near.length >= 2, `${near.length}`);
});

test('the lid hides the ground over the whole river and is drawn after the bed, before everything else', () => {
  const { surface, lid } = meshesOf([WEST]);
  const flat = (g) => points(g).map(([x, , z]) => [x, z]);
  assert.deepEqual(flat(lid), flat(surface));
  assert.ok(points(lid).every(([, y]) => y > -0.06 + 0.02 && y < -0.02));
  assert.ok(RIVER_ORDER.bed < RIVER_ORDER.lid && RIVER_ORDER.lid < 0);
});

test('beside houses stands a quay wall with an edge stone, in the fields a green slope', () => {
  const house = ['r', [130, 10, 8, 6, 0], [], []];
  const town = meshesOf([WEST], { parts: [house] });
  const field = meshesOf([WEST]);
  assert.ok(town.plain.n > 0);
  assert.equal(field.plain.n, 0);
  const inset = (g) =>
    Math.min(
      ...lowest(g)
        .filter(([x, , z]) => Math.abs(x - 130) < 3 && z < 40)
        .map(([, , z]) => z - 20),
    );
  assert.ok(inset(town.bed) < 0.5 && inset(field.bed) > 1);
});

test('a bank never crosses a narrow stream', () => {
  const { bed } = meshesOf([[0, 0, 60, 0, 60, 2, 0, 2]]);
  for (const [x, , z] of points(bed)) if (x > 2 && x < 58) assert.ok(z < 0.9 || z > 1.1, `${z}`);
});

test('piers stand in the water and not above it', () => {
  const pier = [5, 2.4, 7, 0.3, 0.9, 4.8, 0.9, 0xc2beb5];
  const [below] = pierFootings([pier, [5, 5, 7, 0, 9, 0.8, 1.2, 0xc2beb5], [1, 0.4, 1, 0, 4, 0.8, 0.1, 0x8f959b]]);
  assert.equal(pierFootings([pier]).length, 1);
  assert.ok(below[1] + below[5] / 2 >= 0 && below[1] - below[5] / 2 < RIVER.deep);
});

const DECK = [150, 20, 190, 20, 190, 60, 150, 60];
const road = (x, more) => ({ hw: 3, sw: 0, pts: [0, 80].map((z) => ({ x, z })), ...more });
const TWO_ROADS = [road(158, { flat: [[5, 75]] }), road(182, { flat: [[5, 75]] })];

test('a deck closes the gap between two roads of a bridge, and the river goes on below it', () => {
  const decks = bridgeDecks(decksOf([{ ground: { decks: [DECK] } }], TWO_ROADS, [0, 0, 256, 256]), [0, 0, 256, 256]);
  assert.deepEqual(decks, [DECK]);
  const open = meshesOf([WEST]);
  const { river, bed, surface } = meshesOf([WEST], { decks });
  const top = points(bed).filter(([, y]) => y === -0.05);
  for (const [x, z] of pairsOf(DECK)) assert.ok(top.some((p) => p[0] === x && p[2] === z));
  assert.ok(river.inWater(170, 40));
  assert.equal(points(surface).filter(([, y]) => y === RIVER.deep).length, points(open.surface).length);
  assert.ok(points(surface).some(([x, y, z]) => x === 150 && z === 20 && y > RIVER.deep && y < RIVER.deep + 0.1));
});

test('a deck has a side over the water, and no bank runs along it', () => {
  const beside = (g) => lowest(g).filter(([x, , z]) => Math.abs(x - 150) < 3 && z > 25 && z < 55);
  const { bed } = meshesOf([WEST], { decks: [DECK] });
  assert.deepEqual(beside(bed), []);
  const side = points(bed).filter(([x, y]) => x === 150 && y < -0.5 && y > -1);
  assert.ok(side.length > 10 && side.every(([, , z]) => z > 17 && z < 63), `${side.length}`);
});

test('a deck at a map square has no side across the bridge', () => {
  const long = [230, 20, 280, 20, 280, 60, 230, 60];
  const roads = [road(240, { flat: [[5, 75]] })];
  const [piece] = bridgeDecks(decksOf([{ ground: { decks: [long] } }], roads, [0, 0, 256, 256]), [0, 0, 256, 256]);
  const { bed } = meshesOf([WEST], { decks: [piece] });
  assert.ok(!points(bed).some(([x, y, z]) => x === 256 && y < -0.5 && y > -1 && z > 25 && z < 55));
});

test('a bridge at street level gets a deck, also a footbridge; a bridge with a raised street gets none', () => {
  const tiles = [{ ground: { decks: [DECK] } }, { ground: null }];
  const square = [0, 0, 256, 256];
  const raised = road(158, { sections: [{ s0: 5, s1: 75 }] });
  assert.equal(decksOf(tiles, [road(230, { flat: [[5, 75]] })], square).length, 1);
  assert.equal(decksOf(tiles, [road(158), road(182, { flat: [[5, 75]] })], square).length, 1);
  assert.deepEqual(decksOf(tiles, [raised], square), []);
});

test('no edge stone stands on a deck', () => {
  const parts = [
    ['r', [130, 10, 8, 6, 0], [], []],
    ['r', [190, 10, 8, 6, 0], [], []],
  ];
  const wide = [120, 20, 250, 20, 250, 60, 120, 60];
  const on = ({ plain }) => points(plain).filter(([x]) => x > 123 && x < 247);
  assert.ok(on(meshesOf([WEST], { parts })).length > 0);
  assert.deepEqual(on(meshesOf([WEST], { parts, decks: [wide] })), []);
});

test('the waves repeat without a seam and are flat on average', () => {
  const { data, width } = ripples().image;
  let sum = 0;
  let step = 0;
  for (let j = 0; j < width; j++) {
    step = Math.max(step, Math.abs(data[4 * j * width] - data[4 * (j * width + width - 1)]));
    for (let i = 0; i < width; i++) sum += data[4 * (j * width + i)] - 127.5;
  }
  assert.ok(Math.abs(sum / width ** 2) < 2, `${sum / width ** 2}`);
  assert.ok(step < 70, `${step}`);
});

test('in the old town of Bamberg nothing floats over the water: no tree, and a lamp only on a bridge', () => {
  useTown('bamberg');
  const { roads, nodes } = mapRoads(MAP);
  const index = roadIndex(roads, nodes);
  const dir = path.join(import.meta.dirname, '../../public/towns/bamberg/v1');
  const tile = ([a, b]) => {
    const file = path.join(dir, `t_${a}_${b}.bin`);
    return fs.existsSync(file) ? decodeBuildingTile(new Uint8Array(fs.readFileSync(file))) : { parts: [], flags: [] };
  };
  let wet = 0;
  let lamps = 0;
  for (const key of index.keys()) {
    const [i, j] = key.split(',').map(Number);
    const decoded = buildingTilesFor(i, j).map(tile);
    const ground = tileGround(decoded, i * STREAM_TILE, j * STREAM_TILE, (i + 1) * STREAM_TILE, (j + 1) * STREAM_TILE);
    const local = riverPieces(ground.water);
    if (!pairsOf(ground.lamps).some(([x, z]) => local.inWater(x, z))) continue;
    const keys = index.get(i + ',' + j);
    const out = meshTile({ i, j, parts: tileParts(decoded, i, j), roads, nodes, keys, detail: true, decoded });
    const { inWater } = riverPieces(decoded.flatMap(({ ground }) => ground?.water ?? []));
    wet += out.meshes.filter(({ mat }) => mat === 'water').length;
    for (let k = 0; k < out.trees.length; k += TREE_FIELDS)
      assert.ok(!inWater(out.trees[k], out.trees[k + 1]), 'a tree');
    for (const name of Object.keys(LAMP_TOPS))
      for (let k = 0; k < (out.props[name] || []).length; k += PROP_FIELDS) {
        const [x, z] = out.props[name].slice(k, k + 2);
        if (!inWater(x, z)) continue;
        lamps++;
        const beside = [...keys.roads].some((ri) => {
          const road = roads[ri];
          return road.pts.some((p, n) => {
            if (!n) return false;
            const a = road.pts[n - 1];
            const [ex, ez] = [p.x - a.x, p.z - a.z];
            const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1)));
            return Math.hypot(a.x + ex * t - x, a.z + ez * t - z) < road.hw + road.sw + 0.5;
          });
        });
        assert.ok(beside, `a lamp floats at ${x}, ${z}`);
      }
  }
  assert.ok(wet >= 2 && lamps > 0, `${wet} tiles with water, ${lamps} lamps on bridges`);
});
