import test from 'node:test';
import assert from 'node:assert/strict';
import { streetPoints } from '../../tools/build_districts.js';
import { activitySites, placeMappedStops } from '../../js/core/activities.js';
import { Poly } from '../../js/core/util.js';
import { busPassengers, footpaths } from '../../js/render/walkers.js';

function street() {
  const poly = new Poly([
    { x: 0, z: 0 },
    { x: 120, z: 0 },
  ]);
  const lane = [poly, new Poly([...poly.p].reverse())];
  return { poly, lane, len: 120, trimA: 5, trimB: 5, hw: 3, sw: 2, na: {}, nb: {} };
}
test('only mapped zebra crossings and stops inside the district are selected', () => {
  const row = (tags, lat = 45) => ({ type: 'node', tags, lat, lon: 0 });
  const points = streetPoints(
    [
      row({ highway: 'crossing', crossing: 'zebra' }),
      row({ highway: 'crossing', 'crossing:markings': 'zebra', crossing: 'traffic_signals' }),
      row({ highway: 'crossing', crossing: 'unmarked' }),
      row({ highway: 'bus_stop' }, 1000),
      row({ highway: 'bus_stop' }, 70.34),
    ],
    (x, z) => ({ x, z }),
    (x) => x < 120,
  );
  assert.deepEqual(points, [
    ['crossing', 45, 0],
    ['bus', 70.3, 0],
  ]);
});
test('district projection replaces synthetic stops and excludes junctions and opposite-side bays', () => {
  const e = street();
  e.zebra = 64;
  e.bus = { s: 50, side: 1 };
  placeMappedStops(
    [e],
    [
      ['crossing', 7, 0],
      ['crossing', 58, 5],
      ['bus', 60, -3],
    ],
  );
  assert.equal(e.zebra, undefined);
  assert.equal(e.bus, undefined);
  placeMappedStops([e], [['bus', 60, 4]]);
  assert.deepEqual(e.bus, { s: 60, side: 1 });
  assert.equal(activitySites([e]).filter((s) => s.tag === 'bus').length, 1);
  placeMappedStops(
    [e],
    [
      ['crossing', 62, 0],
      ['bus', 60, 4],
    ],
  );
  assert.equal(e.bus, undefined);
  const sites = activitySites([e]);
  assert.equal(sites.length, 2);
  for (const s of sites) {
    assert.equal(s.tag, 'crossing');
    assert.equal(s.goal - s.s, 40);
    assert.ok(Math.abs(Math.abs(s.p.x - 62) - 40) < 1e-6);
  }
  assert.equal(activitySites([{ ...e, private: true }]).length, 0);
});
test('passengers board in order while the bus is stopped and walkers avoid the bay', () => {
  const e = street();
  e.bus = { s: 60, side: 1 };
  const bus = { x: 60, z: 4.55, h: 0, st: 'stop', haz: true };
  const count = (hazT) => {
    const people = [];
    busPassengers({ ...bus, hazT }, (p) => people.push(p));
    assert.ok(people.every((p) => p.z > 5.8 && p.z < 8.1 && p.v >= 0));
    return people.length;
  };
  assert.deepEqual([0, 5, 8, 12].map(count), [3, 2, 1, 0]);
  bus.st = 'go';
  assert.equal(count(1), 0);
  for (const p of footpaths(e, [], 7)) assert.ok(p.offset < 0 || p.s + p.length <= 49 || p.s >= 71);
});
