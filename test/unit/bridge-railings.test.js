import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { Poly } from '../../js/core/util.js';
import { BRIDGE, bridgeInstances, flatBridges } from '../../js/render/bridges.js';
import { STREAM_TILE, mapRoads, roadIndex } from '../../js/render/stream-mesh.js';
import { useTown } from '../helpers/district.js';

const POST = 0.06;

function railingsOf(id) {
  useTown(id);
  const { roads, nodes } = mapRoads(MAP);
  const index = roadIndex(roads, nodes);
  const draw = (list) => [...bridgeInstances(list, index, STREAM_TILE).values()].flat();
  const others = new Set(draw(roads.map((road) => ({ ...road, flat: null }))).map(String));
  return { roads, index, boxes: draw(roads).filter((box) => !others.has(String(box))) };
}

for (const [id, street] of [
  ['bamberg', 'Untere Brücke'],
  ['paderborn', 'Heierswall'],
  ['offenbach', 'Mühlheimer Straße'],
])
  test(`${id}: a bridge at street level has a railing on both sides, and no railing stands on a road`, () => {
    const { roads, index, boxes } = railingsOf(id);
    const posts = boxes.filter(([, , , , length, height]) => length === POST && height === BRIDGE.parapet);
    const lines = new Map();
    const at = (road, x, z) => {
      if (!lines.has(road)) lines.set(road, new Poly(road.pts));
      return lines.get(road).project(x, z);
    };
    const sides = new Map();
    for (const [x, , z] of posts)
      for (const i of index.get(Math.floor(x / STREAM_TILE) + ',' + Math.floor(z / STREAM_TILE)).roads) {
        const road = roads[i];
        const { dist, d, s } = at(road, x, z);
        assert.ok(dist > road.hw + road.sw, `a post stands on ${road.street || road.kind} at ${x}, ${z}`);
        const mine = road.flat?.some(([a, b]) => s >= a - 0.1 && s <= b + 0.1);
        if (mine && dist < road.hw + road.sw + 0.5) sides.set(road, (sides.get(road) || new Set()).add(Math.sign(d)));
      }
    assert.ok(
      [...sides].some(([road, found]) => road.street === street && found.size === 2),
      `${street} needs a railing on both sides`,
    );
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
