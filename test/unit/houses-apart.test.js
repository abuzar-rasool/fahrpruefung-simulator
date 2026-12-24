import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Poly } from '../../js/core/util.js';
import { outlineBlocks, packOutlines } from '../../js/core/pavement-houses.js';
import { matchShops, shopGrid, shopNames, shopsAround } from '../../js/core/shop-match.js';
import { decodeBuildingTile, encodeBuildingTile, withCodes } from '../../js/core/tiles.js';
import { KIND, houseKind, houseWall, isChurch, isPalace } from '../../js/render/house-age.js';
import { joinPlaces, openPlaces, segmentsOf } from '../../js/render/house-places.js';
import { graphRoads } from '../../js/render/stream-mesh.js';
import { CITIES } from '../../js/data/cities.js';
import { checkApart } from '../../tools/check_apart.js';
import { OSM_CREDIT, STATES, packDir } from '../../tools/city_sources.js';
import { ageSources } from '../../tools/build_house_kinds.js';
import { storeDirectory, storefrontsOf } from '../../tools/city_shops.js';

const APART = { apart: true, credit: 'LoD2 · Survey, CC BY 4.0' };
const OSM = OSM_CREDIT;
const CREDITS = [
  ['houses', APART.credit],
  ['ground', OSM],
];
const street = {
  hw: 3,
  sw: 2,
  poly: new Poly([
    { x: 0, z: 0 },
    { x: 100, z: 0 },
  ]),
};
const box = (x0, x1, z0, z1) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];
const near = (a, b) => assert.ok(Math.abs(a - b) <= 1, `${a} is not near ${b}`);

test('a house on the pavement closes the pavement along its wall, on its side only', () => {
  const [[side, from, to], ...more] = outlineBlocks(street, packOutlines([box(40, 60, 4, 14)]));
  assert.equal(side, 1);
  near(from, 39.2);
  near(to, 60.8);
  assert.deepEqual(more, []);
  assert.equal(outlineBlocks(street, packOutlines([box(40, 60, -14, -4)]))[0][0], -1);
});

test('a house behind the pavement, or a street without a pavement, closes nothing', () => {
  assert.deepEqual(outlineBlocks(street, packOutlines([box(40, 60, 5.2, 14)])), []);
  assert.deepEqual(outlineBlocks({ ...street, sw: 0 }, packOutlines([box(40, 60, 4, 14)])), []);
});

test('many outlines keep their places, and points on a straight wall are left out', () => {
  const long = [...box(40, 60, 4, 14), { x: 40, z: 9 }];
  const packed = packOutlines([box(-300, -290, 40, 50), long]);
  assert.deepEqual(packed.counts, [3, 3]);
  assert.equal(outlineBlocks(street, packed).length, 1);
});

function pack(t, change = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-apart-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, data) => fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
  write('graph.json', { id: 'a', edges: [] });
  write('index.json', { id: 'a', shopNames: { file: 'shop-names.json' } });
  write('houses.json', { id: 'a', version: 1, source: APART.credit, outlines: [] });
  write('shop-names.json', { id: 'a', version: 1, source: OSM, shops: [] });
  write('old-places.json', { id: 'a', version: 1, source: OSM, places: [] });
  fs.writeFileSync(path.join(dir, 't_0_0.bin'), encodeBuildingTile(0, 0, [], [], null, [], CREDITS));
  change(write, dir);
  return dir;
}
function problems(dir, buildings = APART) {
  const list = [];
  checkApart(dir, buildings, { bad: (what) => list.push(what) });
  return list;
}

test('a city that keeps houses and streets in files of their own passes', (t) => {
  const large = (write) => write('facts_-1_2.json', {});
  assert.deepEqual([...problems(pack(t)), ...problems(pack(t, large))], []);
});

const HOUSE = ['r', [20, 20, 5, 5, 0], [], []];
for (const [what, change, message] of [
  ['blocked pavements in the street map', (w) => w('graph.json', { walkBlocks: {} }), /graph.json mixes .*walkBlocks/],
  ['towers in the street map', (w) => w('graph.json', { skyline: [] }), /graph.json mixes .*skyline/],
  ['shops by house in the index', (w) => w('index.json', { storefronts: {} }), /index.json mixes .*storefronts/],
  [
    'streets beside the houses',
    (w) => w('houses.json', { source: APART.credit, edges: [] }),
    /houses.json mixes .*edges/,
  ],
  ['house shapes beside the shops', (w) => w('shop-names.json', { source: OSM, walls: [] }), /shop-names.json mixes/],
  ['ages beside the old buildings', (w) => w('old-places.json', { source: OSM, ages: [] }), /old-places.json mixes/],
  ['a wrong source', (w) => w('houses.json', { source: OSM }), /houses.json names the wrong source/],
  ['a file nobody knows', (w) => w('more.json', {}), /from which source more.json/],
  ['a lost file', (w, dir) => fs.rmSync(path.join(dir, 'houses.json')), /houses.json missing/],
  [
    'floors in the table of the houses',
    (w, dir) =>
      fs.writeFileSync(path.join(dir, 't_0_0.bin'), encodeBuildingTile(0, 0, [HOUSE], [4], null, [], CREDITS)),
    /1 tiles have floors/,
  ],
  [
    'tiles that do not name their sources',
    (w, dir) => fs.writeFileSync(path.join(dir, 't_0_0.bin'), encodeBuildingTile(0, 0, [HOUSE], [], null, [])),
    /1 tiles do not name the source/,
  ],
  [
    'tiles without a table of their own for floors',
    (w, dir) => fs.writeFileSync(path.join(dir, 't_0_0.bin'), encodeBuildingTile(0, 0, [HOUSE], [])),
    /1 tiles have floors/,
  ],
])
  test(`the check fails on ${what}`, (t) => {
    assert.match(problems(pack(t, change)).join('\n'), message);
  });

const aged = (credit) => (w, dir) =>
  fs.writeFileSync(
    path.join(dir, 't_0_0.bin'),
    withCodes(encodeBuildingTile(0, 0, [HOUSE], [], null, [], CREDITS), [1], credit),
  );

test('the ages of such a city come from the houses and the census only', (t) => {
  const graph = { geo: [50, 10, 0, 0], nodes: [[0, 0]], edges: [[0, 0]] };
  const own = ageSources(APART, graph);
  assert.deepEqual([own.looks, own.graph.edges, own.graph.geo], [false, [], graph.geo]);
  assert.deepEqual(problems(pack(t, aged(own.credit))), []);
  const mixed = ageSources({ credit: 'x' }, graph);
  assert.deepEqual([mixed.looks, mixed.graph], [true, graph]);
  assert.match(problems(pack(t, aged(mixed.credit))).join('\n'), /1 tiles have building ages made with OpenStreetMap/);
});

test('a state that may be mixed has no separate files', (t) => {
  assert.match(problems(pack(t), { credit: 'x' }).join('\n'), /belong to a state/);
});

test('only Bavaria keeps its houses apart today', () => {
  assert.deepEqual(
    Object.keys(STATES).filter((key) => STATES[key].buildings?.apart),
    ['DE-BY'],
  );
});

for (const city of CITIES) {
  const dir = packDir(city.id);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  if (!index.oldPlaces) continue;
  test(`${city.id}: churches and palaces stand in the game, and only there`, () => {
    const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    const { roads } = graphRoads(read('graph.json'));
    const near = segmentsOf(roads.map(({ pts }) => pts.flatMap(({ x, z }) => [x, z])));
    const placeAt = openPlaces(read(index.oldPlaces.file).places);
    const count = { before: 0, church: 0, palace: 0, street: 0 };
    for (const [i, j] of index.buildings.tiles) {
      const { parts } = decodeBuildingTile(fs.readFileSync(path.join(dir, `t_${i}_${j}.bin`)));
      count.before += parts.filter((rec) => houseKind(rec[4] || 0) >= KIND.church).length;
      joinPlaces(parts, placeAt, near);
      for (const [, , , , code = 0] of parts) {
        count.church += isChurch(houseKind(code));
        count.palace += isPalace(houseKind(code));
        count.street += houseWall(code) > 0;
      }
    }
    assert.equal(count.before, 0);
    assert.ok(count.church > 10 && count.palace > 5, JSON.stringify(count));
    assert.ok(count.street > index.buildings.kinds.aged / 2, JSON.stringify(count));
  });
}

test('shops matched tile by tile while loading are the shops matched by the tool', (t) => {
  const { id } = CITIES.find((c) => c.id === 'offenbach');
  const from = packDir(id);
  const index = JSON.parse(fs.readFileSync(path.join(from, 'index.json'), 'utf8'));
  const rows = Object.values(index.storefronts).flat();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-shops-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [i, j] of index.buildings.tiles)
    fs.copyFileSync(path.join(from, `t_${i}_${j}.bin`), path.join(dir, `t_${i}_${j}.bin`));
  const bare = { ...index };
  delete bare.storefronts;
  storeDirectory(dir, bare, shopNames({ shops: rows }), { apart: true });
  assert.equal(bare.storefronts, undefined);
  const whole = storefrontsOf(dir, bare);
  const grid = shopGrid(shopNames({ shops: rows }));
  const tiles = index.buildings.tiles.map(([i, j]) =>
    decodeBuildingTile(fs.readFileSync(path.join(dir, `t_${i}_${j}.bin`))),
  );
  const loaded = Object.assign({}, ...tiles.map((tile) => matchShops(shopsAround(grid, tile), tile.parts)));
  const count = (list) => Object.values(list).flat().length;
  const same = Object.keys(whole).filter((key) => JSON.stringify(whole[key]) === JSON.stringify(loaded[key])).length;
  assert.ok(same >= Object.keys(whole).length * 0.98);
  assert.ok(count(loaded) <= count(whole) * 1.02);
});
