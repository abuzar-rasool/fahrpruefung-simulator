import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { cityAttrs, inferZones, z30Of } from '../../tools/build_city.js';
import { readCity } from '../helpers/fidelity.js';
import { useCity } from '../helpers/fingerprint.js';

const res = { highway: 'residential' };

test('a 30 street is a zone, a single sign, a bicycle street or unknown', () => {
  assert.equal(z30Of({ ...res, maxspeed: '30', 'zone:maxspeed': 'DE:30' }, 30), 'z');
  assert.equal(z30Of({ ...res, maxspeed: '30', 'source:maxspeed': 'DE:zone:30' }, 30), 'z');
  assert.equal(z30Of({ ...res, maxspeed: '30', 'maxspeed:type': 'DE:zone30' }, 30), 'z');
  assert.equal(z30Of({ ...res, maxspeed: '30', 'maxspeed:type': 'sign' }, 30), 's');
  assert.equal(z30Of({ ...res, maxspeed: '30', 'source:maxspeed': 'DE:30' }, 30), 's');
  assert.equal(z30Of({ ...res, maxspeed: '30', bicycle_road: 'yes' }, 30), 'b');
  assert.equal(z30Of({ ...res, maxspeed: '30' }, 30), 'u');
  assert.equal(z30Of({ ...res, maxspeed: '50' }, 50), undefined);
});

test('a zone tag sets the limit to 30 even on a street class that is usually 50', () => {
  const a = cityAttrs({ highway: 'tertiary', 'zone:maxspeed': 'DE:30' });
  assert.equal(a.limit, 30);
  assert.equal(a.z30, 'z');
  assert.equal(cityAttrs({ highway: 'tertiary', maxspeed: '50', 'zone:maxspeed': 'DE:30' }).limit, 50);
});

test('unmarked residential streets joined to zone streets are inside the zone, those next to a single sign are not', () => {
  const e = (a, b, z30, kind = 'zone') => ({ a, b, z30, kind });
  const inside = [e(1, 2, 'z'), e(2, 3, 'u'), e(3, 4, 'u'), e(3, 5, 'u')];
  assert.equal(inferZones({ edges: inside }), 3);
  assert.deepEqual(
    inside.map((q) => q.z30),
    ['z', 'i', 'i', 'i'],
  );
  const beside = [e(1, 2, 'z'), e(2, 3, 'u'), e(3, 4, 's'), e(7, 8, 'u'), e(8, 9, 's')];
  assert.equal(inferZones({ edges: beside }), 0);
  assert.equal(beside[1].z30, 'u');
  const town = [e(1, 2, 'z'), e(2, 3, 'u', 'town')];
  assert.equal(inferZones({ edges: town }), 0);
});

test('the whole-city graph lists every zone, single-sign and bicycle street with its type', () => {
  const city = readCity();
  const kinds = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const [i, t] of city.zones) {
    assert.ok(city.edges[i], 'street exists');
    kinds[t]++;
    if (t === 1 || t === 4) assert.equal(city.edges[i][4], 30, 'a zone street is 30');
  }
  for (const t of [1, 2, 3, 4]) assert.ok(kinds[t] > 20, `type ${t}: ${kinds[t]}`);
});

test('inside a zone, junctions with no signs give way to the right; a single 30 sign keeps the priority rules', () => {
  useCity(1, 'exam');
  let zoned = 0;
  for (const n of MAP.nodeList) {
    const es = MAP.edgeList.filter((e) => e.a === n.id || e.b === n.id);
    if (es.length < 3 || n.type === 'light' || n.signed) continue;
    if (es.every((e) => e.zone30 || e.vb || e.lot)) {
      zoned++;
      assert.equal(n.type, 'rvl', `junction ${n.id} in a zone`);
    }
  }
  assert.ok(zoned > 100, `${zoned} zone junctions`);
  assert.ok(MAP.edgeList.some((e) => e.sign30 && e.kind === 'zone' && !e.zone30));
});
