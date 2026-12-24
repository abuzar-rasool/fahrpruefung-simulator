import test from 'node:test';
import assert from 'node:assert/strict';
import { KIND, agedFront, churchRows, houseCode, houseKind, isPalace } from '../../js/render/house-age.js';
import { FACADES, styleRow } from '../../js/render/facades.js';
import { joinPlaces, openPlaces, packPlace, segmentsOf } from '../../js/render/house-places.js';
import { ROOF_COLOURS, WALL_COLOURS, lod2Set, meshPart } from '../../js/render/lod2mesh.js';
import { houseCodes } from '../../tools/build_house_kinds.js';
import { churchKind, oldKind, oldPlaces, usefulPlaces, usualRoof, yearOf } from '../../tools/old_buildings.js';

const half = () => 0.5;
const to = (lat, lon) => ({ x: lon, z: lat });
const box = (x, z, r) =>
  [
    [-r, -r],
    [r, -r],
    [r, r],
    [-r, r],
    [-r, -r],
  ].map(([dx, dz]) => ({ lat: z + dz, lon: x + dx }));
const way = (tags, x, z, r) => ({ type: 'way', tags, geometry: box(x, z, r) });

const block = (use, height, x = 0, z = 0) => [
  use,
  [x, z, 30, 10, 0],
  [
    [-300, -3, 100, 300, -3, 100, 300, height * 10, 100, -300, height * 10, 100],
    [300, -3, -100, -300, -3, -100, -300, height * 10, -100, 300, height * 10, -100],
  ],
  [
    [-300, height * 10, 100, 300, height * 10, 100, 300, height * 10 + 50, 0, -300, height * 10 + 50, 0],
    [300, height * 10, -100, -300, height * 10, -100, -300, height * 10 + 50, 0, 300, height * 10 + 50, 0],
  ],
];

test('a year is read from every usual way to write it', () => {
  assert.deepEqual(
    ['1845', '~1600', 'C15', 'C18..C19', '1731-1739', '1873..1880', '2012-10', '', undefined].map(yearOf),
    [1845, 1600, 1450, 1750, 1731, 1873, 2012, 0, 0],
  );
});

test('palaces, monasteries, old town halls and old museums are found, new ones are not', () => {
  const palace = (tags, options) => isPalace(oldKind(tags, options));
  assert.ok(palace({ building: 'castle' }));
  assert.ok(palace({ building: 'public', historic: 'castle' }));
  assert.ok(palace({ building: 'monastery', start_date: '1245' }));
  assert.ok(palace({ building: 'yes', amenity: 'monastery' }));
  assert.ok(palace({ building: 'yes', historic: 'yes', tourism: 'museum' }));
  assert.ok(palace({ building: 'yes', heritage: '4', amenity: 'townhall' }));
  assert.ok(!palace({ building: 'yes', amenity: 'townhall' }), 'a town hall without an age');
  assert.ok(!palace({ building: 'yes', tourism: 'museum', heritage: '4', start_date: '1990' }));
  assert.ok(!palace({ building: 'garage', historic: 'castle' }));
  assert.equal(oldKind({ building: 'school', heritage: '4' }), KIND.old);
  assert.equal(oldKind({ building: 'school', heritage: '4', start_date: '1967' }), 0);
  assert.equal(oldKind({ building: 'yes', historic: 'ruins' }), 0);
  assert.equal(oldKind({ building: 'church', historic: 'church' }), churchKind({ building: 'church' }));
});

test('the roof of a palace is the mapped one, or the usual one of the old houses in the city', () => {
  const kind = (tags, usual) => oldKind({ building: 'castle', ...tags }, { usualRoof: usual });
  assert.equal(kind({ 'roof:material': 'copper' }, 'tiled'), KIND.palaceCopper);
  assert.equal(kind({}, 'tiled'), KIND.palaceTiled);
  assert.equal(kind({}, 'slate'), KIND.palace);
  const houses = (n, material, more = {}) =>
    Array.from({ length: n }, () => ({ tags: { building: 'yes', 'roof:material': material, ...more } }));
  assert.equal(usualRoof(houses(12, 'roof_tiles')), 'tiled');
  assert.equal(usualRoof([...houses(12, 'roof_tiles'), ...houses(4, 'slate', { heritage: '4' })]), 'slate');
  assert.equal(usualRoof(houses(2, 'roof_tiles')), 'slate');
});

test('a house on the ground of a palace belongs to it, a new house there does not', () => {
  const places = oldPlaces(
    [
      way({ historic: 'castle' }, 0, 0, 60),
      way({ building: 'yes' }, -30, 0, 10),
      way({ building: 'yes', start_date: '1995' }, 30, 0, 10),
      way({ building: 'garage' }, 0, 40, 5),
    ],
    to,
  );
  const at = (x, z) => places.find(({ ring }) => ring.some((p) => Math.abs(p[0] - x) < 11 && Math.abs(p[1] - z) < 11));
  assert.ok(isPalace(at(-30, 0).kind));
  assert.equal(at(30, 0).kind, 0);
  assert.ok(!isPalace(at(0, 40).kind));
});

test('a large house in an old town is old, a factory or a flat roof there is not', () => {
  const graph = { geo: [50, 10, 0, 0], nodes: [], edges: [] };
  const flat = block('c', 14);
  flat[3] = [[-300, 140, 100, 300, 140, 100, 300, 140, -100, -300, 140, -100]];
  const tiles = [{ parts: [block('c', 14), block('i', 14), flat], flags: [0, 0, 0] }];
  const kinds = (counts) => {
    const ages = { get: () => counts, has: () => true };
    return houseCodes(tiles, graph, ages, [])[0].map(houseKind);
  };
  assert.deepEqual(kinds([0, 9, 1, 0, 0, 0]), [KIND.old, 0, 0]);
  assert.deepEqual(kinds([0, 3, 7, 0, 0, 0]), [0, 0, 0]);
});

test('a palace has few high floors and wide spaces, and no metal roof', () => {
  const front = agedFront(KIND.palace, { x: 0, z: 0, width: 60, top: 20.8, hash: half });
  assert.equal(front.floors, 4);
  assert.ok(60 / front.axes >= 3.3);
  assert.equal(agedFront(KIND.palace, { width: 60, top: 14, levels: 2, hash: half }).floors, 2);
  const part = (code) =>
    meshPart(lod2Set(), [...block('p', 33), code], WALL_COLOURS, ROOF_COLOURS, { detail: true })?.fronts[0];
  const palace = part(houseCode(KIND.palaceTiled, 1));
  assert.ok(palace.floors <= 7 && palace.fh > 4.5, `${palace.floors} floors of ${palace.fh} m`);
});

test('the game itself joins houses with old buildings from a separate file', () => {
  const places = oldPlaces(
    [
      way({ building: 'castle' }, 0, 0, 40),
      way({ building: 'church' }, 200, 0, 40),
      way({ building: 'yes', heritage: '4' }, 400, 0, 40),
      way({ building: 'yes' }, 600, 0, 40),
      way({ historic: 'castle' }, 800, 0, 60),
      way({ building: 'yes', start_date: '1995' }, 800, 0, 40),
    ],
    to,
  );
  const rows = usefulPlaces(places).map(packPlace);
  assert.equal(rows.length, 5, 'a plain house outside every palace is left out');
  const parts = [0, 200, 400, 600, 800].map((x) => [...block('p', 14, x), KIND.late]);
  parts.push(block('g', 2.5));
  joinPlaces(parts, openPlaces(rows), segmentsOf([[-100, 20, 1000, 20]]));
  assert.deepEqual(
    parts.map((rec) => rec[4]),
    [
      houseCode(KIND.palace, 1),
      KIND.church,
      houseCode(KIND.old, 1),
      houseCode(KIND.late, 1),
      houseCode(KIND.late, 1),
      undefined,
    ],
  );
});

test('a church has high narrow windows and no shop, house door or row of floors', () => {
  assert.deepEqual([4, 12, 24, 52].map(churchRows), [1, 1, 2, 4]);
  const [half, low, high] = FACADES.church[0];
  const G = lod2Set();
  const part = meshPart(G, [...block('p', 24), KIND.church], WALL_COLOURS, ROOF_COLOURS, { detail: true });
  assert.deepEqual(part.fronts, []);
  assert.deepEqual([...new Set(G.win.st.filter((_, i) => i % 4 === 0))], [styleRow('church')]);
  const [bay, storey] = [part.facts.bay, 24 / churchRows(24)];
  assert.ok(((high - low) * storey) / (2 * half * bay) > 4, 'the windows are more than four times as high as wide');
});
