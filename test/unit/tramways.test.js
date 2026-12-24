import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STREET_STOP_ROOM,
  TRAM,
  buildTramways,
  crossPlaces,
  inTravelDirection,
  keepsTramsMoving,
  levelOfTrack,
  nearTrack,
  placeStops,
  shiftWanted,
  splitAtSwitches,
  trackLines,
  tramways,
  zonesOn,
} from '../../js/core/tramways.js';
import { MAP, cityFacts, realTown } from '../../js/core/map.js';
import { Poly, hyp } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { parkedOn } from '../../js/sim/traffic.js';
import { streetProps } from '../../js/render/streetprops.js';
import { openLines, tramCities, useTown } from '../helpers/trams.js';

const NOWHERE = { info: {}, edgeList: [], nodeList: [] };
const straight = (z, x0, x1) => {
  const line = [];
  for (let k = 0; k <= 10; k++) line.push({ x: x0 + ((x1 - x0) * k) / 10, z });
  return line;
};
const cities = tramCities();

test('a track that a switch joins half way is cut there', () => {
  const [a, b] = [
    straight(0, 0, 100),
    [
      { x: 50, z: 0 },
      { x: 70, z: 12 },
    ],
  ];
  const parts = splitAtSwitches([a, b]);
  assert.equal(parts.length, 3);
  assert.deepEqual(parts[0].at(-1), parts[1][0]);
});

test('of two tracks side by side each runs on the right, whichever way it was mapped', () => {
  for (const first of [straight(3, 0, 100), straight(3, 100, 0)])
    for (const second of [straight(0, 0, 100), straight(0, 100, 0)]) {
      const [south, north] = inTravelDirection([first, second]);
      if (Math.sign(south.at(-1).x - south[0].x) === Math.sign(north.at(-1).x - north[0].x)) continue;
      assert.ok(south.at(-1).x > south[0].x, 'the southern track leads east');
      assert.ok(north.at(-1).x < north[0].x, 'the northern track leads west');
    }
});

test('a track moves to its own side of the street or beside it, whatever is nearer', () => {
  const street = { hw: 6, oneway: false };
  assert.equal(shiftWanted(street, 1.6), 0);
  assert.ok(Math.abs(shiftWanted(street, 0.4) - (TRAM.wid / 2 + 0.05 - 0.4)) < 1e-9);
  assert.ok(shiftWanted(street, 6.2) > 0, 'beside the kerb it moves off the road');
});

test('a city without tracks has no trams and no track lines', () => {
  const without = CITIES.map((c) => c.id).filter((id) => !cities.includes(id));
  assert.ok(without.includes('offenbach'));
  for (const id of without) {
    useTown(id);
    assert.deepEqual(trackLines(tramways(MAP, cityFacts())), [], id);
    assert.equal(keepsTramsMoving(tramways(MAP, cityFacts()), MAP.nodeList[0].x, MAP.nodeList[0].z), false);
  }
});

test('the extra map points decide what kind of stop it is and where a cross stands', () => {
  const points = [
    ['street', 50, 2],
    ['cross', 20, 0],
  ];
  const net = buildTramways(NOWHERE, [[0, 0, 100, 0]], points);
  placeStops(NOWHERE, net.lines, [{ x: 50, z: 1, name: 'Markt' }], points);
  assert.deepEqual(net.marks, [{ x: 20, z: 0 }]);
  assert.equal(net.lines[0].stops.length, 1);
  assert.equal(net.lines[0].stops[0].inStreet, false, 'no street under the track, so nobody steps onto a road');
});

for (const id of cities)
  test(`${id}: the tracks join up, keep apart and stay within reach of the mapped ones`, () => {
    useTown(id);
    const net = tramways(MAP, cityFacts());
    const mapped = realTown().tram.map((flat) => {
      const points = [];
      for (let i = 0; i < flat.length; i += 2) points.push({ x: flat[i], z: flat[i + 1] });
      return new Poly(points);
    });
    let close = 0;
    let samples = 0;
    for (const line of net.lines) {
      for (const next of line.next) {
        const [a, b] = [line.poly.p.at(-1), next.poly.p[0]];
        assert.ok(hyp(a.x - b.x, a.z - b.z) < 0.2, `line ${line.id} meets line ${next.id}`);
      }
      for (let s = 2; s < line.poly.len; s += 10) {
        const p = line.poly.at(s);
        const off = Math.min(...mapped.map((m) => m.project(p.x, p.z).dist));
        assert.ok(off < 1.9, `line ${line.id} at ${s} m lies ${off.toFixed(1)} m off its place on the map`);
        samples++;
        if (
          net.lines.some((other) => {
            if (other === line) return false;
            const q = other.poly.project(p.x, p.z);
            if (q.dist > TRAM.wid + 0.1 || q.s < 0.1 || q.s > other.poly.len - 0.1) return false;
            const a = other.poly.at(q.s);
            return a.dx * p.dx + a.dz * p.dz < -0.95;
          })
        )
          close++;
      }
    }
    assert.ok(close / samples < 0.05, `${close} of ${samples} places have no room for two trams`);
  });

for (const id of cities)
  test(`${id}: nearly every track can be used and each crossing knows its road`, () => {
    useTown(id);
    const net = tramways(MAP, cityFacts());
    const open = openLines();
    const metres = (lines) => lines.reduce((sum, line) => sum + line.poly.len, 0);
    assert.ok(metres(open) > metres(net.lines) * 0.9);
    let meets = 0;
    for (const line of open)
      for (const zone of zonesOn(MAP, net, line)) {
        assert.ok(zone.s0 <= zone.s1 && zone.s1 <= line.poly.len + 1);
        for (const m of zone.meets) {
          meets++;
          assert.ok(m.p0 <= m.p1 && m.p1 <= m.path.len + 1);
          assert.ok(m.conn ? m.path === m.conn.poly : m.path === m.e.lane[m.idx]);
          assert.ok([null, 'turn', 'prio', 'cross'].includes(m.rule));
          assert.notEqual(m.rule, 'cross', 'without a mark on the map there is no cross');
        }
      }
    assert.ok(meets > 0);
    for (const line of open)
      for (const stop of line.stops) assert.ok(!stop.inStreet || stop.room > STREET_STOP_ROOM, stop.name);
    assert.ok(open.every((line) => levelOfTrack(MAP, line.poly.at(0)) >= 0));
  });

for (const id of cities)
  test(`${id}: every road over a marked track gets one cross on its right, before the track`, () => {
    useTown(id);
    const { tram } = realTown();
    const lane = tramways(MAP, cityFacts());
    const crossing = openLines()
      .flatMap((line) => line.zones.map((zone) => ({ line, zone })))
      .find(({ zone }) => zone.meets.some((m) => m.e && m.p0 > 10));
    if (!crossing) return;
    assert.deepEqual(crossPlaces(MAP, lane), []);
    const at = crossing.line.poly.at((crossing.zone.s0 + crossing.zone.s1) / 2);
    const net = buildTramways(MAP, tram, [['cross', at.x, at.z]]);
    const places = crossPlaces(MAP, net);
    assert.ok(places.length > 0);
    for (const p of places) {
      assert.ok(hyp(p.x - at.x, p.z - at.z) < 40);
      const nearest = MAP.edgeList.reduce((best, e) => Math.min(best, e.poly.project(p.x, p.z).dist - e.hw), Infinity);
      assert.ok(nearest > 0, `the cross stands ${nearest} m from the road`);
    }
  });

for (const id of cities)
  test(`${id}: no parked car stands where a tram has to pass`, () => {
    useTown(id);
    const net = tramways(MAP, cityFacts());
    for (const e of MAP.edgeList)
      for (const car of parkedOn(e).filter((c) => c.onPavement && !c.bay && !c.van))
        assert.equal(keepsTramsMoving(net, car.x, car.z), false, `${e.id} at ${car.x.toFixed(0)}, ${car.z.toFixed(0)}`);
  });

for (const id of cities)
  test(`${id}: signals and signs leave the tracks free`, () => {
    useTown(id);
    const net = tramways(MAP, cityFacts());
    const { poles } = streetProps(MAP);
    const onTrack = poles.filter((p) => nearTrack(net, p.x, p.z, TRAM.wid / 2));
    assert.deepEqual(
      onTrack.map((p) => `${p.kind} ${p.type || ''} ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`),
      [],
    );
  });
