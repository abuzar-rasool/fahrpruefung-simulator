import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { latLonAt, pointAt } from '../../js/core/geo.js';
import { Poly } from '../../js/core/util.js';
import { riverPieces } from '../../js/render/river.js';
import { findings } from '../../tools/city_check.js';
import { checkEverything, streetsInWater } from '../../tools/city_everything.js';
import { describeResult, gameLink, placesIn, resultOf } from '../../tools/city_result.js';
import { packDir } from '../../tools/city_sources.js';

const GEO = [50, 8, 0, 0];
const street = (id, z, more) => {
  const poly = new Poly([
    { x: 10, z },
    { x: 110, z },
  ]);
  return { id, street: 'Weg ' + id, poly, len: poly.len, ...more };
};
const RIVER = [40, 0, 80, 0, 80, 200, 40, 200];

test('a street in the water is found, a bridge and a street on a deck are not', () => {
  const M = { edgeList: [street('q1', 20), street('q2', 60, { levels: [[25, 75, 1]] }), street('q3', 100)] };
  const deck = [35, 90, 85, 90, 85, 110, 35, 110];
  const water = new Map([['0,0', { river: riverPieces([RIVER]), decks: riverPieces([deck]) }]]);
  assert.deepEqual(
    streetsInWater(M, water).map(({ name }) => name),
    ['Weg q1'],
  );
});

test('a fault leads to its places on the map', () => {
  const M = { nodes: { Q7: { x: 100, z: -200 } }, edges: { q3: street('q3', 100) } };
  const [house, node, edge, ...more] = placesIn(
    '1 of 9 walls, at -40/250, junction Q7 (Weg), street q3 and q99',
    M,
    GEO,
  );
  assert.deepEqual(
    [house, node, edge].map(({ x, z }) => [x, z]),
    [
      [-40, 250],
      [100, -200],
      [60, 100],
    ],
  );
  assert.equal(more.length, 0);
  const [, lat, lon] = node.map.match(/mlat=([\d.]+)&mlon=([\d.]+)/);
  const back = pointAt(GEO, [Number(lat), Number(lon)]);
  assert.ok(Math.hypot(back.x - 100, back.z + 200) < 2, latLonAt(GEO, node).join());
  assert.deepEqual(placesIn('No exam route for seed 3', M, GEO), []);
});

test('the first line says ready or not ready, and each fault says what to do', () => {
  const result = { id: 'ulm', published: false, faults: [], has: { streets: 5, bridges: 0 }, build: 'anywhere' };
  const [first, ...rest] = describeResult({ ...result, ready: true });
  assert.equal(first, 'ulm: ready');
  assert.deepEqual(rest.slice(0, 1), ['On the map: streets 5, bridges none']);
  assert.match(rest.at(-1), /city:register -- ulm/);
  const faults = [{ what: 'The city has no signs', todo: 'Build the map again', places: [] }];
  const lines = describeResult({ ...result, ready: false, faults });
  assert.deepEqual(lines.slice(0, 3), [
    'ulm: not ready, 1 fault',
    '1. The city has no signs',
    '   What to do: Build the map again',
  ]);
});

test('a city without signs, houses or enough mock tests is not ready', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-cells-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (let k = 1; k <= 11; k++) fs.writeFileSync(path.join(dir, `test_${k < 11 ? 'nord' : 'west'}_${k}.json`), '{}');
  const starts = [
    { id: 'nord', name: 'Nord', test: true },
    { id: 'west', name: 'West', test: true },
    { id: 'mitte', name: 'Mitte' },
  ];
  const M = { edgeList: [street('q1', 20)], nodeList: [{ type: 'light' }] };
  const pack = { dir, graph: { id: 'ulm', streetPoints: [['bus', 0, 0]] }, index: { buildings: { tiles: [] } } };
  const out = findings();
  checkEverything(M, pack, { id: 'ulm', starts }, out, { cells: dir });
  assert.deepEqual(
    out.faults.map(({ what }) => what),
    ['The city has no signs', 'The city has no houses', 'The city has no trees', 'West has 1 of 10 mock tests'],
  );
});

test('a city without accidents, timetable or traffic counts is not ready', () => {
  const M = { edgeList: [], nodeList: [] };
  const facts = { hazards: [], stops: [], traffic: new Map() };
  const pack = { dir: '', graph: { id: 'ulm' }, index: { buildings: { tiles: [] } }, facts };
  const missing = (more) => {
    const out = findings();
    checkEverything(M, { ...pack, facts: { ...facts, ...more } }, { id: 'ulm' }, out);
    return out.faults.map(({ what }) => what).filter((what) => /accident|timetable|traffic counts/.test(what));
  };
  assert.deepEqual(missing(), [
    'The city has no accident and danger places',
    'The city has no stops with a timetable',
    'The city has no streets with traffic counts',
  ]);
  assert.deepEqual(missing({ hazards: [{}], stops: [{}], traffic: new Map([[3, {}]]) }), []);
});

test('a broken build gives a result and not an error', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-pack-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.copyFileSync(path.join(packDir('frankfurt-kalbach'), 'graph.json'), path.join(dir, 'graph.json'));
  const { ready, faults } = resultOf('frankfurt-kalbach', { dir });
  assert.equal(ready, false);
  assert.match(faults[0].what, /index\.json and facts\.json missing/);
});

test('a city whose sources refuse GitHub says that it needs an own computer', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-pack-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.match(resultOf('paderborn', { dir }).build, /only on an own computer: .*NRW/);
  assert.match(resultOf('bamberg', { dir }).build, /GitHub or/);
});

test('a point to look at does not stop the city, and it leads to its place', () => {
  const out = findings();
  out.look('One demo drive got a serious fault: pullcut on q3 100/-200', 'Look at the place once');
  assert.deepEqual([out.problems.length, out.faults.length, out.looks.length, out.notes.length], [0, 0, 1, 0]);
  const [look] = out.looks;
  const places = placesIn(look.what, null, GEO).map((spot) => ({ ...spot, game: '?at' }));
  assert.deepEqual([places[0].x, places[0].z], [100, -200]);
  const lines = describeResult({
    id: 'ulm',
    ready: true,
    published: true,
    faults: [],
    looks: [{ ...look, places }],
    has: {},
    build: 'anywhere',
  });
  assert.equal(lines[0], 'ulm: ready');
  assert.match(lines[1], /does not stop the city/);
  assert.match(lines[2], /^1\. One demo drive/);
  assert.ok(lines.some((line) => line.includes('in the game: ?at')));
});

test('the address in the game fits a map of one file and a map that comes in cells', () => {
  const spot = { x: -40, z: 250 };
  assert.equal(gameLink({ id: 'ulm' }, spot), '?town=ulm&city=1&go=roam&at=-40_250');
  assert.equal(gameLink({ id: 'ulm', cities: [{ id: 'ulm' }] }, spot), '?world=ulm&go=roam&at=-40_250');
});
