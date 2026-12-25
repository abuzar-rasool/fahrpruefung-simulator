import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVEL, levelProfiles } from '../../js/core/levels.js';
import { Poly } from '../../js/core/util.js';
import { GROUND } from '../../js/core/tiles.js';
import { LAMP_TOPS, PROP_FIELDS } from '../../js/render/stream-detail.js';
import { mapRoads, meshTile, roadIndex } from '../../js/render/stream-mesh.js';

const COVERED = [100, 160];
const ALONG = 128;
const CROSSING = 200;

function lampsBeside(way, { bridge = false, sw = 2 } = {}) {
  const nodes = new Map();
  const node = (x, z) => {
    const id = `${x},${z}`;
    if (!nodes.has(id)) nodes.set(id, { id, x, z, arms: [] });
    return nodes.get(id);
  };
  const edgeList = [
    [node(5, ALONG), node(250, ALONG), sw],
    [node(130, 10), node(130, 250), 2],
  ]
    .slice(0, bridge ? 2 : 1)
    .map(([na, nb, sw], i) => {
      const poly = new Poly([na, nb].map(({ x, z }) => ({ x, z })));
      const e = { id: `q${i}`, na, nb, poly, len: poly.len, kind: 'town', hw: 3, sw, lw: 3, lit: i === 0 };
      na.arms.push({ e, end: 0 });
      nb.arms.push({ e, end: 1 });
      return e;
    });
  levelProfiles(edgeList, [{ c: 'residential', p: [COVERED[0], ALONG, COVERED[1], ALONG], ...way }]);
  const { roads, nodes: at } = mapRoads({ info: { city: true }, nodeList: [...nodes.values()], edgeList });
  const ground = Object.fromEntries([...Object.values(GROUND).flat(), 'shops'].map((kind) => [kind, []]));
  ground.lamps = [
    [140, ALONG + 4.6],
    [CROSSING, ALONG + 4.6],
  ].flat();
  const { props } = meshTile({
    i: 0,
    j: 0,
    parts: [],
    roads,
    nodes: at,
    keys: roadIndex(roads, at).get('0,0'),
    detail: true,
    decoded: [{ parts: [], ground }],
    worldLamps: [120, CROSSING + 20].map((x) => ({
      x,
      z: ALONG - 4.2,
      y: bridge && x < COVERED[1] ? -LEVEL.height : 0,
      h: 0,
    })),
  });
  return Object.keys(LAMP_TOPS).flatMap((name) =>
    Array.from({ length: (props[name]?.length || 0) / PROP_FIELDS }, (_, k) => props[name][k * PROP_FIELDS]),
  );
}

const inside = (lamps) => lamps.filter((x) => x > COVERED[0] && x < COVERED[1]);

test('no lamp stands inside a road tunnel, and the street before and behind it keeps its lamps', () => {
  for (const [name, way, more] of [
    ['below another street', { tunnel: 'yes' }, { bridge: true }],
    ['below a railway', { tunnel: 'yes' }],
    ['below a railway, without pavement', { tunnel: 'yes' }, { sw: 0 }],
  ]) {
    const lamps = lampsBeside(way, more);
    assert.deepEqual(inside(lamps), [], name);
    assert.ok(lamps.some((x) => x < COVERED[0]) && lamps.some((x) => x > COVERED[1]), `${name}: ${lamps}`);
  }
});

test('a house passage is no tunnel: without a house in the way it has lamps like every street', () => {
  assert.ok(inside(lampsBeside({ tunnel: 'building_passage' })).length > 1);
});
