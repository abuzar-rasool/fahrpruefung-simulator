import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP, buildPieceMap, setCityGraph } from '../../js/core/map.js';
import { describeLimits } from '../../tools/city_check.js';
import { packDir } from '../../tools/city_sources.js';
import { edgeLimits, evidenceOf, isTownSign, ruleOf, townLimits } from '../../tools/city_limits.js';

const point = (x, z = 0) => ({ id: `p${x}|${z}`, x, z });
const way = (id, highway, points, tags = {}) => ({ id, nodes: points, tags: { highway, ...tags } });
const sides = (ways, signs) =>
  Object.fromEntries(
    [...townLimits(ways, signs).found].map(([id, pieces]) => [id, pieces.map((p) => (p.outside ? 'out' : 'in'))]),
  );

test('a town sign is known by its number or its name', () => {
  for (const sign of ['DE:310', 'DE:311', 'DE:310[Paderborn]', 'city_limit', 'DE:311,DE:274'])
    assert.ok(isTownSign({ traffic_sign: sign }), sign);
  for (const sign of ['DE:306', 'DE:1310', 'DE:3100', 'maxspeed']) assert.ok(!isTownSign({ traffic_sign: sign }), sign);
  assert.ok(!isTownSign(undefined));
});

test('a rule of the map counts before the speed and the kind of the road', () => {
  assert.equal(ruleOf({ 'source:maxspeed': 'DE:rural' }), 'country');
  assert.equal(ruleOf({ 'zone:traffic': 'DE:urban' }), 'town');
  assert.equal(evidenceOf({ highway: 'primary', maxspeed: '100' }), 'country');
  assert.equal(evidenceOf({ highway: 'primary', maxspeed: '80' }), 'country');
  assert.equal(evidenceOf({ highway: 'primary', maxspeed: '70', lit: 'no' }), 'country');
  assert.equal(evidenceOf({ highway: 'primary', maxspeed: '70', lit: 'yes', sidewalk: 'both' }), null);
  assert.equal(evidenceOf({ highway: 'primary', maxspeed: '50', lit: 'yes', sidewalk: 'both' }), 'town');
  assert.equal(evidenceOf({ highway: 'primary', maxspeed: '50' }), null);
  assert.equal(evidenceOf({ highway: 'primary' }), null);
  assert.equal(evidenceOf({ highway: 'primary', maxspeed: '70', 'maxspeed:type': 'DE:urban' }), 'town');
  assert.equal(evidenceOf({ highway: 'residential' }), 'town');
});

test('the side changes at the sign, on the road or beside it, and the speed does not decide', () => {
  const road = [
    way(1, 'residential', [point(0), point(100)]),
    way(2, 'primary', [point(100), point(400), point(900)], { maxspeed: '70', lit: 'yes', sidewalk: 'right' }),
  ];
  assert.deepEqual(sides(road, [])[2], ['in', 'in']);
  assert.deepEqual(sides(road, [point(400)])[2], ['in', 'out']);
  assert.deepEqual(sides(road, [{ id: 's', x: 600, z: 8 }])[2], ['in', 'in', 'out']);
  assert.deepEqual(sides(road, [{ id: 's', x: 600, z: 40 }])[2], ['in', 'in']);
});

test('the signs of both directions at one place are one border', () => {
  const road = [
    way(1, 'residential', [point(0), point(100)]),
    way(2, 'primary', [point(100), point(400), point(430), point(900)]),
  ];
  assert.deepEqual(sides(road, [point(400), point(430)])[2], ['in', 'out', 'out']);
});

test('a street of the game lies outside when most of it does, and says when that is not sure', () => {
  const ways = [
    way(1, 'residential', [point(0), point(100)]),
    way(2, 'primary', [point(100), point(400), point(900)]),
    way(3, 'secondary', [point(900), point(1800)]),
    way(4, 'primary', [point(1800), point(1900)], { maxspeed: '100' }),
  ];
  const edges = [
    { ways: [1], pts: [point(100), point(0)] },
    { ways: [2], pts: [point(100), point(900)] },
    { ways: [3], pts: [point(900), point(1800)] },
    { pts: [point(0), point(100)] },
  ];
  const { outside, unsure } = edgeLimits(ways, [point(400)], edges);
  assert.deepEqual(outside, [1, 2]);
  assert.ok(!unsure.includes(0));
});

test('streets know their side, and a map without town limits stays as it was', () => {
  const plain = JSON.parse(fs.readFileSync(path.join(packDir('frankfurt-kalbach'), 'graph.json'), 'utf8'));
  delete plain.limits;
  const build = (g) => {
    setCityGraph(g);
    Object.assign(MAP, { town: g.id, city: true, cityOnly: true, built: false, builtKey: null, route: [] });
    buildPieceMap(7);
    return MAP.edgeList.map((e) => [e.id, e.len]);
  };
  const before = build(plain);
  assert.ok(MAP.edgeList.every((e) => e.outside === undefined));
  assert.match(describeLimits(MAP), /not in the data/);
  const i = plain.edges.findIndex((e) => e[6].length > 4);
  const j = plain.edges.findLastIndex((e) => e[6].length > 4);
  assert.deepEqual(build({ ...plain, limits: { outside: [i, j], unsure: [j] } }), before);
  assert.deepEqual([...new Set(MAP.edgeList.map((e) => e.outside))].sort(), [false, true]);
  assert.ok(MAP.edges['q' + i].outside && !MAP.edges['q' + i].maybeOutside);
  assert.ok(!MAP.edges['q' + j].outside && MAP.edges['q' + j].maybeOutside);
  assert.match(describeLimits(MAP), /km outside town; [\d.]+ km more may lie outside/);
});
