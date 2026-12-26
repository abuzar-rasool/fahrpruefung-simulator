import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { decodeCover, speciesTable, treeKey } from '../../js/core/cover.js';
import { levelProfiles } from '../../js/core/levels.js';
import { MAP } from '../../js/core/map.js';
import { GROUND } from '../../js/core/tiles.js';
import { Poly } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { CROWNS } from '../../js/render/crown.js';
import { TREE_FIELDS, farTrees, streetsNear, tileGround } from '../../js/render/stream-detail.js';
import { STREAM_TILE, mapRoads, meshTile, roadIndex } from '../../js/render/stream-mesh.js';
import { TREE_VARS } from '../../js/render/trees.js';
import { realTown, townDir } from '../helpers/real-town.js';
import {
  BAND,
  buildingFiles,
  checkTiles,
  mayHangOverLane,
  raisedLines,
  shapes,
  treesOf,
} from '../helpers/tree-shapes.js';

const TRUNK = 1.2;
const SIGN = 1.3;

test('the rule knows how low, how high and how wide the crown of each tree model is', () => {
  for (const [v, { top, bands }] of shapes.entries()) {
    const real = { low: bands.findIndex((wide) => wide > TRUNK) * BAND, top, radius: Math.max(...bands) };
    const name = `${TREE_VARS[v]}: ${JSON.stringify(CROWNS[v])} in the rule, ${JSON.stringify(real)} in the model`;
    assert.ok(CROWNS[v].low < real.low + BAND && CROWNS[v].low > real.low - BAND, name);
    for (const size of ['top', 'radius'])
      assert.ok(CROWNS[v][size] >= real[size] && CROWNS[v][size] < real[size] + BAND, name);
  }
});

for (const { id } of CITIES)
  test(`${id}: no tree hangs over the lane of a raised road, up to the height of a truck`, () => {
    realTown(id);
    const { roads, nodes } = mapRoads(MAP);
    const { cover } = JSON.parse(fs.readFileSync(path.join(townDir(id), 'index.json'), 'utf8'));
    const { trees } = decodeCover(new Uint8Array(fs.readFileSync(path.join(townDir(id), cover.file))));
    const species = speciesTable(trees);
    const jobs = Array.from(roadIndex(roads, nodes), ([key, keys]) => ({ key, keys, roads, nodes, species }));
    checkTiles(jobs, raisedLines(roads), buildingFiles(id));
  });

const BRIDGE_Z = 128;
const STREET_Z = 30;
const SHORT = [120, BRIDGE_Z + 4.6];
const TALL = [140, BRIDGE_Z + 4.6];

function twoStreets(bridge) {
  const nodes = [];
  const edgeList = [BRIDGE_Z, STREET_Z].map((z, i) => {
    const [na, nb] = [5, 250].map((x) => ({ id: `${x},${z}`, x, z, arms: [] }));
    nodes.push(na, nb);
    const poly = new Poly([na, nb].map((n) => ({ x: n.x, z: n.z })));
    const e = { id: `q${i}`, na, nb, poly, len: poly.len, kind: 'town', hw: 3, sw: 2, lw: 3 };
    na.arms.push({ e, end: 0 });
    nb.arms.push({ e, end: 1 });
    return e;
  });
  if (bridge) levelProfiles(edgeList, [{ c: 'residential', bridge: true, p: [60, BRIDGE_Z, 190, BRIDGE_Z] }]);
  const { roads, nodes: at } = mapRoads({ info: { city: true }, nodeList: nodes, edgeList });
  const ground = Object.fromEntries([...Object.values(GROUND).flat(), 'shops'].map((kind) => [kind, []]));
  for (const z of [STREET_Z, BRIDGE_Z])
    for (const off of [-16, -11, -7, 7, 11, 16]) for (let x = 12; x < 250; x += 9) ground.trees.push(x, z + off);
  ground.trees.push(...SHORT, ...TALL);
  ground.wood = [[0, 140, 256, 140, 256, 200, 0, 200]];
  const species = { [treeKey(...SHORT)]: [4, 45, 30], [treeKey(...TALL)]: [0, 160, 100] };
  const keys = roadIndex(roads, at).get('0,0');
  const decoded = [{ parts: [], ground }];
  const { trees } = meshTile({ i: 0, j: 0, parts: [], roads, nodes: at, keys, species, detail: true, decoded });
  const square = [0, 0, STREAM_TILE, STREAM_TILE];
  const far = farTrees({
    ground: tileGround(decoded, ...square),
    streets: streetsNear(roads, keys),
    roads,
    species,
    square,
  });
  return { roads, trees, far };
}

const placeOf = (x, z) => `${Math.fround(x)},${Math.fround(z)}`;
const nearPlaces = ({ trees }) => treesOf(trees).map(({ x, z }) => placeOf(x, z));
const farPlaces = ({ far }) => Array.from({ length: far.length / 3 }, (_, k) => placeOf(far[3 * k], far[3 * k + 1]));

test('a tree is there from far away and from close by, or in neither view', () => {
  const town = twoStreets(true);
  assert.deepEqual(nearPlaces(town).sort(), farPlaces(town).sort());
});

test('a bridge takes away only trees that reach its road; all others stay as they were', () => {
  const [flat, raised] = [twoStreets(false), twoStreets(true)];
  const rows = ({ trees }) =>
    Array.from({ length: trees.length / TREE_FIELDS }, (_, k) =>
      trees.slice(k * TREE_FIELDS, (k + 1) * TREE_FIELDS).join(),
    );
  const [before, after] = [rows(flat), rows(raised)];
  const lines = raisedLines(raised.roads);
  const [stay, reach] = [[], []];
  treesOf(flat.trees).forEach((tree, k) => (mayHangOverLane(tree, lines[0]) ? reach : stay).push(before[k]));
  assert.ok(reach.length > 20, `${reach.length} trees reach the road`);
  assert.deepEqual(
    after.filter((row) => reach.includes(row)),
    [],
  );
  assert.deepEqual(
    after,
    before.filter((row) => after.includes(row)),
  );
  const street = (list) => list.filter((row) => Math.abs(row.split(',')[1] - STREET_Z) < 40);
  assert.ok(street(before).length > 100);
  assert.deepEqual(street(after), street(before));
});

test('no crown hides the place beside a bridge road where signs and traffic lights stand', () => {
  const { roads, trees } = twoStreets(true);
  const [line] = raisedLines(roads);
  const hides = treesOf(trees).filter((tree) => mayHangOverLane(tree, { ...line, hw: line.hw + SIGN }));
  assert.deepEqual(hides, []);
});

test('a small tree below a high bridge stays, a tall one at the same bridge goes', () => {
  const places = nearPlaces(twoStreets(true));
  assert.ok(places.includes(placeOf(...SHORT)));
  assert.ok(!places.includes(placeOf(...TALL)));
  assert.ok(nearPlaces(twoStreets(false)).includes(placeOf(...TALL)));
});
