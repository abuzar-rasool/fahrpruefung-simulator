import test from 'node:test';
import assert from 'node:assert/strict';
import { pointInRing } from '../../tools/build_city.js';
import { cityGround } from '../../tools/build_city_buildings.js';

const at = (x, z) => ({ lat: z, lon: x });
const box = (x, z, w, d) => [at(x, z), at(x + w, z), at(x + w, z + d), at(x, z + d), at(x, z)];
const way = (role, geometry) => ({ type: 'way', role, geometry });
const RIVER = [
  way('outer', [at(100, 0), at(400, 0), at(400, 60)]),
  way('outer', [at(400, 60), at(100, 60), at(100, 0)]),
];
const ISLANDS = [box(150, 20, 30, 10), box(200, 25, 60, 12), box(210, 45, 8, 8)];

function polysOf(members, natural = 'water') {
  const relation = { type: 'relation', id: 1, tags: { type: 'multipolygon', natural }, members };
  return cityGround([relation], (lat, lon) => ({ x: lon, z: lat })).polys.map(({ pts }) => pts);
}
const sizeOf = (pts) =>
  Math.abs(
    pts.reduce((sum, p, k) => {
      const q = pts[(k + 1) % pts.length];
      return sum + (p.x * q.z - q.x * p.z) / 2;
    }, 0),
  );

test('the islands of a river stay dry, and the water around them stays', () => {
  for (const islands of [ISLANDS, ISLANDS.map((ring) => [...ring].reverse())]) {
    const [river, ...more] = polysOf([...RIVER, ...islands.map((ring) => way('inner', ring))]);
    assert.equal(more.length, 0);
    for (const [x, z] of [
      [165, 25],
      [230, 31],
      [214, 49],
    ])
      assert.ok(!pointInRing(river, x, z), `the island at ${x}, ${z} lies in the water`);
    for (const [x, z] of [
      [120, 30],
      [190, 30],
      [230, 42],
      [380, 5],
    ])
      assert.ok(pointInRing(river, x, z), `no water at ${x}, ${z}`);
    assert.equal(sizeOf(river), 300 * 60 - 300 - 720 - 64);
  }
});

test('an island belongs to the water around it, not to the lake beside it', () => {
  const lake = box(500, 0, 50, 50);
  const [river, other] = polysOf([...RIVER, way('outer', lake), way('inner', box(510, 10, 10, 10))]).sort(
    (p, q) => sizeOf(q) - sizeOf(p),
  );
  assert.deepEqual([sizeOf(river), sizeOf(other)], [300 * 60, 50 * 50 - 100]);
});

test('a bridge that ends on an island is drawn over the water and not over the island', () => {
  const plain = (members, tags) => ({ type: 'relation', id: 1, tags: { type: 'multipolygon', ...tags }, members });
  const river = plain([...RIVER, way('inner', ISLANDS[1])], { natural: 'water' });
  const bridge = { type: 'way', id: 2, tags: { man_made: 'bridge' }, geometry: box(220, -10, 10, 40) };
  const { polys } = cityGround([river, bridge], (lat, lon) => ({ x: lon, z: lat }));
  const decks = polys.filter(({ kind }) => kind === 'decks').map(({ pts }) => pts);
  assert.deepEqual(decks.map(sizeOf), [10 * 25]);
  assert.ok(pointInRing(decks[0], 225, 12) && !pointInRing(decks[0], 225, 28));
});
