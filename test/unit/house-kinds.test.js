import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeBuildingTile, encodeBuildingTile } from '../../js/core/tiles.js';
import { CITIES } from '../../js/data/cities.js';
import { KIND, agedFront, houseCode, houseKind, houseWall, isChurch } from '../../js/render/house-age.js';
import { ROOF_COLOURS, WALL_COLOURS, lod2Set, meshPart } from '../../js/render/lod2mesh.js';
import { styleRow } from '../../js/render/facades.js';
import { carriagewayOf, TREE_FIELDS } from '../../js/render/stream-detail.js';
import { buildingTilesFor, graphRoads, meshTile, roadIndex, tileParts } from '../../js/render/stream-mesh.js';
import {
  CENSUS_CREDIT,
  CHURCH_CREDIT,
  agesOf,
  censusAges,
  cellOf,
  europeGrid,
  shareOut,
} from '../../tools/build_house_kinds.js';
import { isHome, streetWall } from '../../js/render/house-places.js';
import { churchKind } from '../../tools/old_buildings.js';

const folder = ({ id, version }) => `public/towns/${id}/v${version}/`;
const read = (dir, name) => JSON.parse(fs.readFileSync(dir + name, 'utf8'));
const tile = (dir, [i, j]) => decodeBuildingTile(new Uint8Array(fs.readFileSync(`${dir}t_${i}_${j}.bin`)));
const fixed = (value) => () => value;

const house = [
  'r',
  [10, 20, 6, 5, 0],
  [
    [-60, -3, 50, 60, -3, 50, 60, 90, 50, -60, 90, 50],
    [60, -3, -50, -60, -3, -50, -60, 90, -50, 60, 90, -50],
  ],
  [[-60, 90, 50, 60, 90, 50, 60, 90, -50, -60, 90, -50]],
];

test('a map tile keeps the kind of each house, and a tile without kinds stays as it was', () => {
  const code = houseCode(KIND.old, 2);
  assert.deepEqual([houseKind(code), houseWall(code)], [KIND.old, 2]);
  const plain = encodeBuildingTile(0, 0, [house, house], [1, 5]);
  const coded = encodeBuildingTile(0, 0, [house, [...house, code]], [1, 5]);
  assert.deepEqual(decodeBuildingTile(plain).parts, [house, house]);
  assert.deepEqual(decodeBuildingTile(coded).parts, [house, [...house, code]]);
  assert.deepEqual(decodeBuildingTile(coded).flags, [1, 5]);
  assert.ok(coded.length <= plain.length + 16);
});

test('places land in the right cell of the European grid', () => {
  const [x, y] = europeGrid(52, 10);
  assert.ok(Math.abs(x - 4321000) < 0.01 && Math.abs(y - 3210000) < 0.01);
  const [east, north] = europeGrid(50.0913, 8.7689);
  assert.ok(Math.abs(east - 4232950) < 3000 && Math.abs(north - 2998000) < 4000, `${east} ${north}`);
  assert.equal(cellOf(52.00001, 10.00001), '43210,32100');
});

test('the census table is read by its column names and only for the wanted cells', async () => {
  const lines = [
    'id;x_mp_100m;y_mp_100m;Insgesamt_Gebaeude;Vor1919;a1919bis1949;a;b;c;d;e;f;g;h',
    'A;50;50;9;4;–;1;1;–;–;–;3;–;–',
    'B;150;50;9;9;–;–;–;–;–;–;–;–;–',
    'C;250;50;3;–;–;–;–;–;–;–;–;–;–',
  ];
  const ages = await censusAges(lines, new Set(['0,0', '2,0']));
  assert.deepEqual([...ages], [['0,0', [0, 4, 0, 2, 0, 3]]]);
  await assert.rejects(censusAges(['x;y'], new Set()), /Unknown columns/);
});

test('the houses of a cell get the ages the census counts, the old looking ones first', () => {
  assert.deepEqual(shareOut([0, 7, 0, 7], 14), [0, 7, 0, 7]);
  assert.deepEqual(shareOut([0, 1, 1, 1], 4), [0, 2, 1, 1]);
  const homes = [3, 1, 2, 0].map((old, i) => ({ cell: '0,0', house: 'h' + i, old, x: i, z: 0, kind: 0 }));
  homes.push({ ...homes[0], kind: 0 });
  homes.push({ cell: '1,1', house: 'near', old: 0, x: 9, z: 9, kind: 0 });
  homes.push({ cell: '9,9', house: 'far', old: 0, x: 99, z: 99, kind: 0 });
  agesOf(homes, new Map([['0,0', [0, 2, 0, 2, 0, 0]]]));
  assert.deepEqual(
    homes.map((h) => h.kind),
    [KIND.old, KIND.postwar, KIND.old, KIND.postwar, KIND.old, KIND.old, KIND.none],
  );
});

test('the wall that looks to the street is found', () => {
  assert.equal(
    streetWall(house, () => [[-50, 40, 50, 40]]),
    1,
  );
  assert.equal(
    streetWall(house, () => [[-50, 0, 50, 0]]),
    2,
  );
  assert.equal(
    streetWall(house, () => [[-50, 90, 50, 90]]),
    0,
  );
});

test('churches are recognised and keep the roof material that is mapped', () => {
  assert.equal(churchKind({ building: 'church' }), KIND.church);
  assert.equal(churchKind({ building: 'church', 'roof:material': 'copper' }), KIND.copper);
  assert.equal(churchKind({ building: 'church', 'roof:material': 'roof_tiles' }), KIND.tiled);
  assert.equal(churchKind({ building: 'yes', amenity: 'place_of_worship', religion: 'christian' }), KIND.church);
  assert.equal(churchKind({ building: 'yes', amenity: 'place_of_worship', religion: 'muslim' }), 0);
  assert.equal(churchKind({ amenity: 'place_of_worship', religion: 'christian' }), 0);
  const front = agedFront(KIND.church, { top: 26, hash: fixed(0.4) });
  const [r, g, b] = [front.roof >> 16, (front.roof >> 8) & 255, front.roof & 255];
  assert.ok(Math.max(r, g, b) < 90, 'the roof is dark');
});

test('every age has known styles, sensible floors and many colours, and a mapped colour wins', () => {
  for (const kind of [KIND.old, KIND.interwar, KIND.postwar, KIND.late, KIND.recent]) {
    const colours = new Set();
    const roofs = new Set();
    for (let i = 0; i < 400; i++) {
      const hash = (k) => Math.abs(Math.sin(i * 12.9 + k * 78.2) * 43758.5) % 1;
      const top = 4 + (i % 14);
      const front = agedFront(kind, { x: i * 11, z: i * 7, width: 5 + (i % 12), top, fall: 0.9, hash });
      assert.ok(styleRow(front.style) !== undefined && styleRow(front.ground) !== undefined);
      const storey = (top - 0.3) / front.floors;
      assert.ok(storey > 1.8 && storey < 5.6, `${kind}: ${front.floors} floors in ${top} m`);
      colours.add(front.wall);
      roofs.add(front.roof);
      const seen = agedFront(kind, { x: 0, z: 0, width: 9, top, fall: 0, hash, observed: 0x123456 });
      assert.equal(seen.wall, 0x123456);
      assert.ok(!seen.gable && !seen.dormers, 'nothing stands on a flat roof');
    }
    assert.ok(colours.size >= 8 && roofs.size >= 4, `${kind}: ${colours.size} colours, ${roofs.size} roofs`);
  }
  assert.equal(agedFront(KIND.none, { hash: fixed(0) }), null);
});

test('every tool that writes the tiles of a map writes the building ages as well', () => {
  const tools = fs.readdirSync('tools').filter((name) => name.endsWith('.js'));
  const writers = tools
    .map((name) => [name, fs.readFileSync('tools/' + name, 'utf8')])
    .filter(([, text]) => /= writeCityTiles\(/.test(text));
  assert.deepEqual(writers.map(([name]) => name).sort(), ['build_city_buildings.js', 'build_districts.js']);
  for (const [name, text] of writers)
    assert.ok(text.lastIndexOf('await writeHouseKinds(') > text.indexOf('= writeCityTiles('), name);
});

test('recorded facts win over the age of a house', () => {
  const rec = [...house, houseCode(KIND.old, 1)];
  const wall = (frontages) =>
    meshPart(lod2Set(), rec, WALL_COLOURS, ROOF_COLOURS, { detail: true, frontages }).facts.wall;
  assert.equal(wall({ '10,20': { normal: [0, 1], floors: 3, wall: 0x224466 } }), 0x224466);
  assert.notEqual(wall({}), 0x224466);
});

for (const city of CITIES) {
  const dir = folder(city);
  const index = read(dir, 'index.json');

  test(`${city.id}: most homes have an age, streets are not of one colour, and the sources are named`, () => {
    const tiles = index.buildings.tiles.map((t) => tile(dir, t));
    let homes = 0;
    let aged = 0;
    const colours = new Map();
    for (const { parts, flags } of tiles)
      parts.forEach((rec, k) => {
        if (!isHome(rec) || isChurch(houseKind(rec[4] || 0))) return;
        homes++;
        if (!rec[4]) return;
        aged++;
        if (aged % 7) return;
        const { wc } = meshPart(lod2Set(), rec, WALL_COLOURS, ROOF_COLOURS, { detail: false }, flags[k]) || {};
        if (wc !== undefined) colours.set(wc, (colours.get(wc) || 0) + 1);
      });
    assert.ok(aged / homes > 0.75, `${aged} of ${homes} homes have an age`);
    const all = [...colours.values()].reduce((a, b) => a + b, 0);
    assert.ok(Math.max(...colours.values()) / all < 0.2, 'no colour covers a fifth of the city');
    for (const credit of [CENSUS_CREDIT, CHURCH_CREDIT]) assert.ok(index.attribution.includes(credit), credit);
  });

  test(`${city.id}: trees stand where the map has a tree and never on a carriageway`, () => {
    const { roads, nodes } = graphRoads(read(dir, 'graph.json'));
    const keys = roadIndex(roads, nodes);
    const have = new Set(index.buildings.tiles.map(([i, j]) => i + ',' + j));
    const load = ([i, j]) => (have.has(i + ',' + j) ? tile(dir, [i, j]) : { parts: [], flags: [], ground: null });
    let seen = 0;
    for (const key of [...keys.keys()].filter((_, k) => k % 9 === 0).slice(0, 24)) {
      const [i, j] = key.split(',').map(Number);
      const decoded = buildingTilesFor(i, j).map(load);
      const lawns = decoded.map(({ ground }) => ({ ...ground, wood: [], green: [] }));
      const out = meshTile({
        i,
        j,
        parts: tileParts(decoded, i, j),
        roads,
        nodes,
        keys: keys.get(key),
        detail: true,
        decoded: decoded.map((t, k) => ({ ...t, ground: t.ground && lawns[k] })),
        storefronts: {},
        skipRoads: true,
      });
      const mapped = new Set(
        decoded.flatMap(({ ground }) =>
          (ground?.trees || []).flatMap((v, k, all) => (k % 2 ? [] : [Math.fround(v) + ',' + Math.fround(all[k + 1])])),
        ),
      );
      assert.equal(out.props.treeguard, undefined);
      for (let k = 0; k < out.trees.length; k += TREE_FIELDS) {
        if (out.trees[k + 2] < 0.6) continue;
        assert.ok(mapped.has(out.trees[k] + ',' + out.trees[k + 1]), `invented tree in tile ${key}`);
        seen++;
      }
    }
    assert.ok(seen > 20, `${seen} trees`);
  });
}

test('a tree on the pavement stays and a tree on the carriageway goes', () => {
  const street = {
    hw: 3,
    sw: 2,
    bb: [0, 100, 0, 0],
    poly: { project: (x, z) => ({ dist: Math.abs(z) }) },
  };
  const blocked = carriagewayOf([street]);
  assert.equal(blocked(50, 2), true);
  assert.equal(blocked(50, 4), false);
});
