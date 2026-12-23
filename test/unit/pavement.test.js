import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP } from '../../js/core/map.js';
import { levelAt } from '../../js/core/levels.js';
import { decodeBuildingTile } from '../../js/core/tiles.js';
import { streetOf } from '../../js/render/stream-detail.js';
import { buildingTilesFor, graphRoads, meshTile, roadIndex, tileParts } from '../../js/render/stream-mesh.js';
import { pavementWalkers } from '../../js/render/walkers.js';
import { REAL_TOWNS, realTown, townDir } from '../helpers/real-town.js';

const LANE_HALF = 0.9;
const NOBODY_PARKS = new Map();

function peopleNear(x, z) {
  const seen = [];
  for (let k = 0; k < 24; k++)
    pavementWalkers(MAP, NOBODY_PARKS, { x, z }, k * 9, (p) => seen.push({ x: p.x, z: p.z }));
  return seen;
}

const inLaneOf = (p) =>
  MAP.edgeList.find((e) => {
    const b = e.bb;
    if (e.noAI || e.lot || p.x < b[0] || p.x > b[1] || p.z < b[2] || p.z > b[3]) return false;
    const at = e.poly.project(p.x, p.z);
    if (at.dist > e.hw - 0.4 || at.s < 1 || at.s > e.len - 1 || levelAt(e, at.s)) return false;
    return e.lane.some((lane) => lane && lane.project(p.x, p.z).dist < LANE_HALF);
  });

const TIGHT_SPOTS = {
  offenbach: 400,
  frankfurt: 250,
  'frankfurt-kalbach': 250,
  'frankfurt-rebstock': 250,
};

for (const id of REAL_TOWNS)
  test(`${id}: nobody on the pavement walks in the lane of the road next to it`, () => {
    realTown(id);
    const step = TIGHT_SPOTS[id];
    const inLane = new Set();
    let people = 0;
    const nodes = MAP.nodeList.filter((n) => n.conns?.length);
    const visited = new Set();
    for (const n of nodes) {
      const cell = `${Math.round(n.x / step)},${Math.round(n.z / step)}`;
      if (visited.has(cell)) continue;
      visited.add(cell);
      for (const p of peopleNear(n.x, n.z)) {
        people++;
        const e = inLaneOf(p);
        if (e) inLane.add(e.id);
      }
    }
    assert.ok(people > 500, `${people} people`);
    assert.deepEqual([...inLane], []);
  });

test('bins, tree guards and lamps stay off the lanes of the road next to them', () => {
  const dir = townDir('frankfurt');
  const graph = JSON.parse(fs.readFileSync(path.join(dir, 'graph.json'), 'utf8'));
  const { roads, nodes } = graphRoads(graph);
  const index = roadIndex(roads, nodes);
  const tile = ([a, b]) => {
    const file = path.join(dir, `t_${a}_${b}.bin`);
    return fs.existsSync(file) ? decodeBuildingTile(new Uint8Array(fs.readFileSync(file))) : { parts: [], flags: [] };
  };
  const onRoad = [];
  for (const [i, j] of [
    [-1, 0],
    [-1, -3],
    [-3, 3],
  ]) {
    const keys = index.get(i + ',' + j);
    const decoded = buildingTilesFor(i, j).map(tile);
    const { props } = meshTile({ i, j, parts: tileParts(decoded, i, j), roads, nodes, keys, detail: true, decoded });
    const near = [...keys.roads].map((ri) => streetOf(roads, ri));
    for (const [name, list] of Object.entries(props))
      for (let k = 0; k < list.length; k += 8) {
        const on = near.some((e) => {
          const at = e.poly.project(list[k], list[k + 1]);
          return at.dist < e.hw - 0.3 && at.s > e.trimA && at.s < e.len - e.trimB;
        });
        if (on && list[k + 3] < 1) onRoad.push(`${name} ${Math.round(list[k])},${Math.round(list[k + 1])}`);
      }
  }
  assert.deepEqual(onRoad, []);
});
