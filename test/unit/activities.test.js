import test from 'node:test';
import assert from 'node:assert/strict';
import { streetFurniture } from '../../tools/city_crossings.js';
import { STOP_POLE, activitySites, applyStreetFacts, placeMappedStops } from '../../js/core/activities.js';
import { gridAdd, makeGrid } from '../../js/core/grid.js';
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
  const { streetPoints: points, signalCrossings } = streetFurniture(
    [
      row({ highway: 'crossing', crossing: 'zebra' }),
      row({ highway: 'crossing', 'crossing:markings': 'zebra', crossing: 'traffic_signals' }),
      row({ highway: 'crossing', crossing: 'uncontrolled', crossing_ref: 'zebra' }, 46),
      row({ highway: 'crossing', crossing: 'unmarked' }),
      row({ highway: 'crossing', crossing: 'traffic_signals' }, 47),
      row({ highway: 'crossing', crossing: 'traffic_signals' }, 500),
      row({ highway: 'bus_stop' }, 1000),
      row({ highway: 'bus_stop' }, 70.34),
    ],
    (x, z) => ({ x, z }),
    (x) => x < 120,
  );
  assert.deepEqual(points, [
    ['crossing', 45, 0],
    ['crossing', 46, 0],
    ['bus', 70.3, 0],
  ]);
  assert.deepEqual(signalCrossings, [
    [45, 0],
    [47, 0],
  ]);
});
test('a zebra in a car park is no crossing of a street', () => {
  const zebra = (id) => ({ type: 'node', id, tags: { highway: 'crossing', crossing: 'zebra' }, lat: id, lon: 0 });
  const way = (highway, ...nodes) => ({ type: 'way', tags: { highway }, nodes });
  const { streetPoints: points } = streetFurniture(
    [zebra(1), zebra(2), zebra(3), way('service', 1, 2), way('footway', 1, 2), way('residential', 2)],
    (x, z) => ({ x, z }),
    () => true,
    (tags) => tags.highway === 'residential',
  );
  assert.deepEqual(
    points.map((p) => p[1]),
    [2, 3],
  );
});
test('a far stop of the timetable names the drawn stop only on the same street', () => {
  const named = (...stops) => {
    const e = {
      ...street(),
      id: 'q0',
      street: 'Leuchte',
      kind: 'main',
      oneway: true,
      bus: { s: 60 - STOP_POLE, side: 1 },
    };
    const stopGrid = makeGrid();
    for (const [name, edge, x] of stops)
      gridAdd(stopGrid, { x, z: 5, name, edge, side: 1, lines: ['42'], perHour: 2 }, x, 5);
    const others = [
      { id: 'q1', street: 'Leuchte' },
      { id: 'q2', street: 'Dornbachstraße' },
    ];
    applyStreetFacts([e, ...others], { hazards: [], traffic: new Map(), stopGrid });
    return e.bus.name;
  };
  assert.equal(named(['Leuchte', 'q1', 210]), 'Leuchte');
  assert.equal(named(['Im Heidegraben', 'q2', 210]), undefined);
  assert.equal(named(['Im Heidegraben', 'q2', 210], ['Leuchte', 'q1', 230]), 'Leuchte');
  assert.equal(named(['Leuchte', 'q1', 240]), undefined);
  assert.equal(named(['Im Heidegraben', 'q2', 195], ['Leuchte', 'q1', 230]), 'Im Heidegraben');
});
test('a zebra in a car park is no crossing of a street', () => {
  const zebra = (id) => ({ type: 'node', id, tags: { highway: 'crossing', crossing: 'zebra' }, lat: id, lon: 0 });
  const way = (highway, ...nodes) => ({ type: 'way', tags: { highway }, nodes });
  const { streetPoints: points } = streetFurniture(
    [zebra(1), zebra(2), zebra(3), way('service', 1, 2), way('footway', 1, 2), way('residential', 2)],
    (x, z) => ({ x, z }),
    () => true,
    (tags) => tags.highway === 'residential',
  );
  assert.deepEqual(
    points.map((p) => p[1]),
    [2, 3],
  );
});
test('real stops replace invented ones; the pole stands where the map has it, on either side of the street', () => {
  const e = street();
  e.zebra = 64;
  e.bus = { s: 50, side: 1 };
  const nothing = placeMappedStops(
    [e],
    [
      ['crossing', 3, 0],
      ['crossing', 58, 5],
      ['bus', 60, 0.5],
    ],
  );
  assert.equal(e.zebra, undefined);
  assert.equal(e.bus, undefined);
  assert.deepEqual(nothing.placed, { crossing: 0, bus: 0 });
  assert.deepEqual(nothing.dropped, { crossing: { junction: 1, 'no street': 1 }, bus: { 'no side': 1 } });
  for (const [side, s] of [
    [1, 60 - STOP_POLE],
    [-1, 60 + STOP_POLE],
  ]) {
    placeMappedStops([e], [['bus', 60, 4 * side]]);
    assert.deepEqual(e.bus, { s, side });
    const sites = activitySites([e]).filter((site) => site.tag === 'bus');
    assert.deepEqual(
      sites.map((site) => site.idx),
      [side > 0 ? 0 : 1],
    );
  }
});
test('a crossing at the mouth of a junction moves just far enough for a waiting car, never further than 8 m', () => {
  const e = street();
  placeMappedStops([e], [['crossing', 6, 0]]);
  assert.equal(e.zebra, 13);
  placeMappedStops([e], [['crossing', 4, 0]]);
  assert.equal(e.zebra, undefined);
});
test('a crossing keeps the bus bay beside it away, and works from both directions', () => {
  const e = street();
  const { dropped } = placeMappedStops(
    [e],
    [
      ['crossing', 62, 0],
      ['bus', 60, 4],
    ],
  );
  assert.equal(e.bus, undefined);
  assert.deepEqual(dropped.bus, { zebra: 1 });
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
