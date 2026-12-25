import test from 'node:test';
import assert from 'node:assert/strict';
import { cityGround, tileGround } from '../../tools/build_city_buildings.js';
import { landmarksIn, skylineOf } from '../../tools/build_skyline.js';
import { withKnownTowers } from '../../tools/known_towers.js';
import { wantedWay } from '../../tools/osm_pbf.js';

const to = (lat, lon) => ({ x: lon, z: lat });
const area = (tags, points) => ({
  type: 'way',
  tags,
  geometry: [...points, points[0]].map(([lon, lat]) => ({ lat, lon })),
});
const box = (x0, x1, z0, z1) => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

test('the part of a bridge over water is kept, and the water below it stays whole', () => {
  const water = area({ natural: 'water' }, box(0, 100, 0, 20));
  const deck = area({ man_made: 'bridge' }, box(40, 60, -5, 25));
  const dry = area({ man_made: 'bridge' }, box(40, 60, 40, 60));
  assert.ok(wantedWay(deck.tags));
  const corners = ([flat]) => flat.flatMap((x, k) => (k % 2 ? [] : [`${x} ${flat[k + 1]}`])).sort();
  const { g } = tileGround(cityGround([water, deck, dry], to)).get('0,0');
  assert.deepEqual(corners(g.water), ['0 0', '0 20', '100 0', '100 20']);
  assert.deepEqual(corners(g.decks), ['40 0', '40 20', '60 0', '60 20']);
  assert.equal(tileGround(cityGround([water, dry], to)).get('0,0').g.decks, undefined);
});

test('a known tower takes the place of the solid block in the official data', () => {
  const map = (lat, lon) => ({ x: (lon - 13.40941) * 67000, z: (52.52082 - lat) * 111000 });
  const block = (x, height) => ({ rec: ['c', [x, 0, 18, 18, 0], [[-180, -3, 0, -180, height * 10, 0]], []] });
  const house = block(2, 14);
  const [kept, tower, ...others] = withKnownTowers([block(0, 229), house], map, (x, z) => Math.hypot(x, z) < 500);
  assert.equal(kept, house);
  assert.equal(others.length, 0);
  const tops = tower.rec[2].flatMap((ring) => ring.filter((_, i) => i % 3 === 1));
  assert.equal(Math.max(...tops), 3680);
  assert.deepEqual(
    withKnownTowers([house], map, () => false),
    [house],
  );
});

test('the skyline shows a known tower with its sphere', () => {
  const rows = landmarksIn((lat) => lat > 52.52);
  assert.equal(rows.length, 3);
  assert.equal(skylineOf([[52.52082, 13.40941, 368, 10, 10, 0, 0]], rows).length, 3);
});
