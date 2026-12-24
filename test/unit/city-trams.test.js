import test from 'node:test';
import assert from 'node:assert/strict';
import { tramPoints, tramTracks } from '../../tools/city_trams.js';
import { wantedNode, wantedRelation, wantedWay } from '../../tools/osm_pbf.js';

const to = (lat, lon) => ({ x: lon, z: lat });
const everywhere = () => true;
const isRoad = (tags) => tags.highway === 'residential';
const line = (...flat) => flat.flatMap((x, i) => (i % 2 ? [] : [{ lon: x, lat: flat[i + 1] }]));
const way = (id, tags, ...flat) => ({ type: 'way', id, tags, geometry: line(...flat) });
const node = (id, x, z, tags) => ({ type: 'node', id, lat: z, lon: x, tags });
const track = way(1, { railway: 'tram' }, 0, 0, 200, 0);

test('tram lines run in the direction of travel, and tunnels are left out', () => {
  const flat = (tags) => tramTracks([way(1, { railway: 'tram', ...tags }, 0, 0, 200, 4)], to, everywhere);
  assert.deepEqual(flat({}), [[0, 0, 200, 4]]);
  assert.deepEqual(flat({ 'railway:preferred_direction': 'forward' }), [[0, 0, 200, 4]]);
  assert.deepEqual(flat({ 'railway:preferred_direction': 'backward' }), [[200, 4, 0, 0]]);
  assert.deepEqual(flat({ oneway: '-1' }), [[200, 4, 0, 0]]);
  assert.deepEqual(flat({ tunnel: 'yes' }), []);
});

test('only a marked road crossing of a tram track gets a St Andrew’s cross', () => {
  const elements = [
    track,
    node(2, 20, 0, { railway: 'tram_level_crossing', 'crossing:saltire': 'yes' }),
    node(3, 40, 0, { railway: 'level_crossing', traffic_sign: 'DE:201-51' }),
    node(4, 60, 0, { railway: 'tram_level_crossing' }),
    node(5, 80, 0, { railway: 'tram_level_crossing', 'crossing:saltire': 'no' }),
    node(6, 90, 0, { railway: 'tram_crossing', 'crossing:saltire': 'yes' }),
    node(7, 100, 60, { railway: 'level_crossing', 'crossing:saltire': 'yes' }),
    node(8, 120, 0, { railway: 'level_crossing', traffic_sign: 'DE:274-201' }),
  ];
  assert.deepEqual(tramPoints(elements, to, everywhere, isRoad), [
    ['cross', 20, 0],
    ['cross', 40, 0],
  ]);
  assert.deepEqual(
    tramPoints(elements, to, (x) => x < 30, isRoad),
    [['cross', 20, 0]],
  );
});

test('a stop with the platform at the track differs from one where people cross a lane', () => {
  const elements = [
    track,
    way(2, { highway: 'residential' }, 90, 0, 200, 0),
    way(3, { railway: 'platform' }, 20, 2, 50, 2),
    way(4, { railway: 'platform' }, 100, 7, 130, 7),
    node(5, 35, 0, { railway: 'tram_stop' }),
    node(6, 115, 0, { railway: 'tram_stop' }),
    node(7, 180, 0, { railway: 'tram_stop' }),
  ];
  assert.deepEqual(tramPoints(elements, to, everywhere, isRoad), [
    ['platform', 35, 0],
    ['street', 115, 0],
  ]);
  const area = { type: 'relation', id: 8, tags: { railway: 'platform' }, members: [way(9, {}, 175, 2, 190, 2)] };
  assert.deepEqual(tramPoints([...elements, area], to, everywhere, isRoad).at(-1), ['platform', 180, 0]);
});

test('the extract keeps what the trams need', () => {
  for (const railway of ['tram_stop', 'level_crossing', 'tram_level_crossing']) assert.ok(wantedNode({ railway }));
  assert.ok(wantedWay({ railway: 'platform' }) && wantedWay({ railway: 'tram' }) && !wantedWay({ railway: 'rail' }));
  assert.ok(wantedRelation({ type: 'multipolygon', railway: 'platform' }));
});
