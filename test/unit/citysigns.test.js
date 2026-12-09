import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Net } from '../../tools/build_towns.js';
import { classify, packSigns, snapCitySigns, travelOf } from '../../tools/city_signs.js';
import { MAP } from '../../js/core/map.js';
import { CITY_GRAPH, useCity } from '../helpers/fingerprint.js';

test('Mapillary sign values map to the StVO signs the game knows', () => {
  assert.equal(classify('regulatory--yield--g1').code, 'yield');
  assert.equal(classify('regulatory--stop--g1').code, 'stop');
  assert.equal(classify('regulatory--priority-road--g1').code, 'prio');
  assert.equal(classify('warning--crossroads--g1').code, 'vorfahrt');
  assert.deepEqual(
    [classify('regulatory--maximum-speed-limit-30--g1').kind, classify('regulatory--maximum-speed-limit-30--g1').v],
    ['speed', 30],
  );
  assert.equal(classify('regulatory--speed-limit-zone--g1').kind, 'zone');
  assert.equal(classify('information--general-directions--g1'), null);
});

test('a sign facing south is read by traffic driving north', () => {
  const t = travelOf(180);
  assert.ok(Math.abs(t.x) < 1e-9 && Math.abs(t.z + 1) < 1e-9);
  const w = travelOf(270);
  assert.ok(Math.abs(w.x - 1) < 1e-9 && Math.abs(w.z) < 1e-9);
});

function tJunction() {
  const pt = (id, x, z) => ({ id, x, z });
  const nodes = new Map([pt('w', -150, 0), pt('c', 0, 0), pt('e', 150, 0), pt('s', 0, 150)].map((n) => [n.id, n]));
  const road = (a, b, kind) => ({ a, b, kind, ow: 0, pts: [nodes.get(a), nodes.get(b)] });
  return new Net(nodes, [road('w', 'c', 'main'), road('c', 'e', 'main'), road('s', 'c', 'zone')]);
}

const sign = (id, value, x, z, heading, seen = '2024-05-01T00:00:00+0000') => ({
  id,
  object_value: value,
  geometry: { type: 'Point', coordinates: [x, z] },
  aligned_direction: heading,
  last_seen_at: seen,
});

test('a corner give-way sign snaps to the side street it faces, not to the main road', () => {
  const net = tJunction();
  const proj = (lat, lon) => ({ x: lon, z: lat });
  const feats = [
    sign('1', 'regulatory--yield--g1', 5, 12, 180),
    sign('2', 'regulatory--yield--g1', 5, 15, 182, '2023-01-01T00:00:00+0000'),
    sign('3', 'regulatory--priority-road--g1', -30, 5, 270),
    sign('4', 'regulatory--stop--g1', 60, 60, 180),
  ];
  const { signs, stats } = snapCitySigns(feats, proj, net);
  assert.equal(stats.far, 1);
  assert.equal(stats.dupes, 1);
  const y = signs.find((k) => k.code === 'yield');
  assert.equal(net.edges[y.ei].kind, 'zone');
  assert.equal(y.dir, 1);
  assert.equal(y.side, 1);
  assert.equal([...net.nodes.keys()][y.node], 'c');
  assert.equal(y.arm, 2);
  const p = signs.find((k) => k.code === 'prio');
  assert.equal(p.ei, 0);
  assert.equal(p.dir, 1);
  assert.equal(p.arm, 0);
  const packed = packSigns(signs);
  assert.deepEqual(packed.types, ['prio', 'yield']);
  assert.equal(packed.list.length, 2);
});

test('one give-way sign per approach: a stop sign beats a give-way sign seen on the same side street', () => {
  const net = tJunction();
  const proj = (lat, lon) => ({ x: lon, z: lat });
  const feats = [
    sign('1', 'regulatory--yield--g1', 5, 30, 180),
    sign('2', 'regulatory--stop--g1', 5, 12, 180),
    sign('3', 'regulatory--stop--g1', -5, 25, 180),
  ];
  const { signs, stats } = snapCitySigns(feats, proj, net);
  const onArm = signs.filter((k) => k.arm === 2 && (k.code === 'yield' || k.code === 'stop'));
  assert.equal(onArm.length, 1);
  assert.equal(onArm[0].code, 'stop');
  assert.equal(onArm[0].nodeDist, 12);
  assert.equal(onArm[0].side, 1, 'placed on the right of the approach');
  assert.equal(stats.approachDupes, 2);
});

const city = JSON.parse(fs.readFileSync(CITY_GRAPH, 'utf8'));

test('the city graph carries the Mapillary signs with their credit', () => {
  assert.ok(city.msigns, 'msigns key');
  assert.equal(city.msigns.attribution, 'Verkehrszeichen: Mapillary, CC BY-SA 4.0');
  assert.ok(city.msigns.list.length > 3000);
  for (const [t, e, at, side, dir, node, arm] of city.msigns.list) {
    assert.ok(city.msigns.types[t]);
    assert.ok(city.edges[e]);
    assert.ok(at >= 0 && at <= 1000);
    assert.ok(Math.abs(side) === 1 && Math.abs(dir) === 1);
    assert.ok(node === -1 || city.nodes[node]);
    assert.ok(arm === -1 || city.edges[arm]);
  }
  assert.ok(!city.msigns.types.some((t) => /^l\d|^z30/.test(t)), 'speed and zone signs are left to the zone work');
});

test('real give-way, stop and priority signs set the junction rules the examiner and traffic read', () => {
  useCity(1);
  const signed = MAP.nodeList.filter((n) => n.signed);
  assert.ok(signed.length > 150, `${signed.length} junctions with real signs`);
  for (const n of signed) {
    assert.equal(n.type, 'prio');
    assert.equal(n.prio.length, 2);
    for (const id of n.prio) assert.ok(n.armOf[id], 'priority arms are arms of the junction');
    for (const id of n.stop) assert.ok(!n.prio.includes(id), 'a stop arm never has priority');
  }
  let yields = 0;
  for (const e of MAP.edgeList)
    for (const m of e.msigns || []) {
      if (!m.ok) continue;
      const n = MAP.nodes[m.node];
      if (m.code === 'yield' || m.code === 'stop') {
        assert.ok(!n.prio.includes(m.arm), `${m.code} on ${m.arm} at ${n.id}`);
        yields++;
      }
      if (m.code === 'stop') assert.ok(n.stop.includes(m.arm));
      if (m.code === 'prio' || m.code === 'vorfahrt') assert.ok(n.prio.includes(m.arm));
    }
  assert.ok(yields > 90, `${yields} give-way and stop signs`);
  const realStops = new Map();
  for (const e of MAP.edgeList)
    for (const m of e.msigns || [])
      if (m.ok && m.code === 'stop') realStops.set(m.node, [...(realStops.get(m.node) || []), m.arm]);
  for (const n of signed)
    assert.deepEqual(n.stop.slice().sort(), [...new Set(realStops.get(n.id) || [])].sort(), 'no made-up stop signs');
});

test('every junction approach in the city has at most one real give-way or stop sign, on the right', () => {
  const seen = new Map();
  for (const [t, , , side, , node, arm] of city.msigns.list) {
    const code = city.msigns.types[t];
    if ((code !== 'yield' && code !== 'stop') || node < 0) continue;
    const key = node + '|' + arm;
    assert.ok(!seen.has(key), `${seen.get(key)} and ${code} for arm q${arm} at Q${node}`);
    seen.set(key, code);
    assert.equal(side, 1, `${code} for arm q${arm} at Q${node} stands on the left`);
  }
});
