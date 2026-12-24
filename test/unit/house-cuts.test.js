import test from 'node:test';
import assert from 'node:assert/strict';
import { cutPart } from '../../js/core/house-cuts.js';
import {
  ON_ROAD,
  decodeBuildingTile,
  encodeBuildingTile,
  hasLooks,
  tileSources,
  withCodes,
  withGround,
  facadeFlags,
} from '../../js/core/tiles.js';
import { STATES } from '../../tools/city_sources.js';
import { combineBuildings, stripBuildings } from '../../tools/district_geometry.js';

const corners = [
  [-50, -40],
  [50, -40],
  [50, 40],
  [-50, 40],
];
function house(top) {
  const walls = corners.map(([x, z], i) => {
    const [bx, bz] = corners[(i + 1) % 4];
    return [x, -3, z, x, top, z, bx, top, bz, bx, -3, bz];
  });
  return ['r', [20, 30, 5, 4, 0], walls, [corners.toReversed().flatMap(([x, z]) => [x, top, z])]];
}
const foot = corners.map(([x, z]) => ({ x: 20 + x / 10, z: 30 + z / 10 }));
const xs = (rings) => rings.flat().filter((_, i) => i % 3 === 0);
const roadAt = (x, reach) => [x, 0, x, 60, reach];

function closed(rings) {
  const edges = new Map();
  for (const ring of rings)
    for (let i = 0; i < ring.length; i += 3) {
      const [a, b] = [
        ring.slice(i, i + 3).join(),
        (ring[i + 3] === undefined ? ring.slice(0, 3) : ring.slice(i + 3, i + 6)).join(),
      ];
      if (a === b) continue;
      const key = [a, b].sort().join('|');
      edges.set(key, (edges.get(key) || 0) + (a < b ? 1 : -1));
    }
  return [...edges].filter(([key, n]) => n !== 0 && !key.split('|').every((p) => p.split(',')[1] === '-3'));
}

test('a low house ends where the road begins and gets a new wall there', () => {
  const [, , walls, roofs] = cutPart(house(40), [roadAt(25, 2)]);
  assert.equal(Math.max(...xs(walls), ...xs(roofs)), 30);
  assert.deepEqual(closed([...walls, ...roofs]), [], 'no hole and no wall that is turned the wrong way');
});

test('a high house keeps its upper floors over the road and leaves a passage', () => {
  const [, , walls, roofs] = cutPart(house(120), [roadAt(20, 2)]);
  assert.equal(Math.max(...xs(roofs)), 50);
  const low = walls.filter(
    (ring) => ring.every((h, i) => i % 3 !== 1 || h <= 48) && ring.some((h, i) => i % 3 === 1 && h < 0),
  );
  assert.ok(low.length >= 8);
  for (const x of xs(low)) assert.ok(Math.abs(x) >= 20, `a wall at ${x} stands on the road`);
  assert.ok(
    walls.some((ring) => ring.every((h, i) => i % 3 !== 1 || h === 48)),
    'the passage has a ceiling',
  );
});

test('a low house that stands on the road as a whole is gone', () => {
  assert.equal(cutPart(house(30), [roadAt(20, 9)]), null);
});

test('a tile keeps the official shape as it is and holds floors, colours and cuts in a table of its own', () => {
  const parts = [house(40), house(30), house(40)];
  const flag = facadeFlags(2, 0xaabbcc) + ON_ROAD;
  const look = [
    { k: 0, flag, strips: [roadAt(25, 2)] },
    { k: 1, strips: [roadAt(20, 9)] },
  ];
  const plain = encodeBuildingTile(0, 0, parts);
  const bytes = encodeBuildingTile(0, 0, parts, [], null, look);
  assert.deepEqual(decodeBuildingTile(plain).parts, parts);
  const shapes = new DataView(plain.buffer).getUint32(20, true);
  const [from, to] = [plain, bytes].map((b) => 20 + 4 * new DataView(b.buffer).getUint16(6, true));
  assert.deepEqual(bytes.slice(to, to + shapes), plain.slice(from, from + shapes));
  const back = decodeBuildingTile(bytes);
  assert.deepEqual(back.flags, [flag, 0]);
  assert.deepEqual(back.parts, [cutPart(parts[0], [roadAt(25, 2)]), parts[2]]);
});

test('building ages get a table of their own beside official shapes and cuts, and a second build replaces them', () => {
  const parts = [house(30), house(40), house(40)];
  const look = [
    { k: 0, strips: [roadAt(20, 9)] },
    { k: 1, strips: [roadAt(25, 2)] },
  ];
  const cut = encodeBuildingTile(0, 0, parts, [], null, look);
  const { left, whole } = decodeBuildingTile(cut);
  assert.deepEqual([left, whole], [[1, 2], 3]);
  const aged = withCodes(cut, [0, 17, 4]);
  const back = decodeBuildingTile(aged);
  assert.deepEqual(back.parts, [
    [...cutPart(parts[1], [roadAt(25, 2)]), 17],
    [...parts[2], 4],
  ]);
  const streams = (b) => new DataView(b.buffer).getUint16(6, true);
  const body = (b) => b.slice(20 + 4 * streams(b));
  assert.deepEqual(body(aged).slice(0, body(cut).length), body(cut));
  assert.deepEqual(withCodes(aged, [0, 17, 4]), aged);
  assert.deepEqual(withCodes(aged, [0, 0, 0]), cut);
  const planted = decodeBuildingTile(withGround(aged, { trees: [12, 34.5] }));
  assert.deepEqual([planted.parts, planted.ground.trees], [back.parts, [12, 34.5]]);
  assert.throws(() => withCodes(cut, [1, 2]), /2 codes for 3 houses/);
});

test('the building ages name their source beside the sources of the other tables', () => {
  const credits = [
    ['houses', 'Survey'],
    ['ground', 'Map'],
  ];
  const plain = encodeBuildingTile(0, 0, [house(30)], [], null, [], credits);
  const aged = withCodes(plain, [17], 'Census');
  assert.deepEqual(tileSources(aged), [...credits, ['ages', 'Census']]);
  assert.deepEqual(withCodes(aged, [17], 'Census'), aged);
  assert.deepEqual(withCodes(aged, [0]), plain);
  assert.deepEqual([hasLooks(aged), hasLooks(withCodes(encodeBuildingTile(0, 0, [house(30)]), [17]))], [true, false]);
});

test('Bavaria stays apart: a house that only OpenStreetMap knows stays out and is counted', () => {
  assert.equal(STATES['DE-BY'].buildings.apart, true);
  const official = [{ id: 'a', foot, c: { x: 20, z: 30 }, rec: house(40) }];
  const alone = {
    id: 7,
    foot: foot.map(({ x, z }) => ({ x: x + 100, z })),
    c: { x: 120, z: 30 },
    rec: house(40),
    facade: 0,
  };
  const apart = combineBuildings([alone], official, { fillGaps: false });
  assert.deepEqual([apart.parts.length, apart.missing.length], [1, 1]);
  assert.deepEqual([combineBuildings([alone], official).parts.length], [2]);
});

test('the build cuts only the houses that reach into a road', () => {
  const part = { id: 'a', foot, c: { x: 20, z: 30 }, rec: house(40) };
  const free = { ...part, id: 'b' };
  const strip = roadAt(25, 2);
  const survey = (list) => ({
    blocks: {},
    beside: [],
    pavementOnly: 0,
    issues: list.flatMap((g) => {
      const wide = Math.max(...g.foot.map(({ x }) => x)) - 23;
      return g.id === 'a' && wide > 0.01
        ? [{ part: g, id: 'a', x: 20, z: 30, street: 's', m2: wide * 8, strips: [strip] }]
        : [];
    }),
  });
  const { strips, unresolved, report } = stripBuildings([part, free], survey);
  assert.deepEqual([...strips], [[part, [strip]]]);
  assert.equal(unresolved.size, 0);
  assert.equal(report.adjustments[0].action, 'strip');
});
