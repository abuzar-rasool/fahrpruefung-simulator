import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { isAdvisory } from '../../js/core/cycle-lanes.js';
import { MAP } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { EX, exLook, exStep } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { TR, mkVeh, updatePlayerNav } from '../../js/sim/traffic.js';
import { GeomBatch } from '../../js/render/road-geom.js';
import { paintCycleLanes } from '../../js/render/road-markings.js';
import { roadWorks } from '../../js/render/road-works.js';
import { DT, putCar, useTown } from '../helpers/district.js';
import { closeCity } from '../helpers/exam-drive.js';
import { advisoryLanes, cycleLaneKinds } from '../../tools/city_markings.js';

after(closeCity);

const V = 6;
const PLACES = 4;
const START = 14;

function straightLanes(wanted) {
  const found = [];
  for (const e of MAP.edgeList) {
    if (!e.bike || e.narrow || e.lot || e.bay || e.core.len < 90) continue;
    const middle = e.poly.at(e.len / 2);
    const start = e.poly.at(e.trimA + 1);
    if (middle.dx * start.dx + middle.dz * start.dz < 0.99) continue;
    for (const idx of [0, 1])
      if ([0.1, 0.5, 0.9].every((share) => isAdvisory(e, idx, e.len * share) === wanted)) found.push([e, idx]);
  }
  const step = Math.max(1, Math.floor(found.length / PLACES));
  return found.filter((_, i) => i % step === 0).slice(0, PLACES);
}

function place(w, poly, s, lat, turned = false) {
  const q = poly.at(s);
  Object.assign(w, { x: q.x - q.dz * lat, z: q.z + q.dx * lat, h: Math.atan2(q.dz, q.dx) + (turned ? Math.PI : 0) });
}

function driveOverTheLine(e, idx, { seconds = 5, others = () => {}, ind = 0 } = {}) {
  putCar(e, idx, 60, V);
  Object.assign(EX, { t: 60, stillT: 0, turnExitT: 0 });
  P.ind = ind;
  const road = idx ? e.poly.reversed() : e.poly;
  const from = (idx ? e.trimB : e.trimA) + START;
  for (let i = 0; i < seconds * 60; i++) {
    if (i % 20 === 0) for (const look of ['mirror', 'shR']) exLook(look);
    const s = from + i * V * DT;
    place(P, road, s, e.hw - e.bike - 0.4);
    Object.assign(P, { v: V, sv: V });
    others(road, s);
    updatePlayerNav(P);
    exStep(DT);
  }
  return EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev);
}

const meeting = (type, ahead, lat, turned) => {
  const w = mkVeh(type);
  return (road, s) => {
    TR.veh = [w];
    place(w, road, s + ahead, lat, turned);
    w.v = V;
  };
};

const oncoming = (e) => meeting('car', 25, e.hw - e.bike - 3.6, true);

for (const { id } of CITIES)
  test(`${id}: making room for an oncoming car on an advisory cycle lane is no fault`, () => {
    useTown(id);
    for (const [e, idx] of straightLanes(true))
      assert.deepEqual(driveOverTheLine(e, idx, { others: oncoming(e) }), [], e.id);
  });

for (const { id } of CITIES)
  test(`${id}: a real cycle lane stays closed for cars, also with oncoming traffic`, () => {
    useTown(id);
    for (const [e, idx] of straightLanes(false))
      assert.ok(driveOverTheLine(e, idx, { others: oncoming(e) }).includes('bikelane1'), e.id);
  });

for (const { id } of CITIES)
  test(`${id}: driving on an advisory cycle lane without need, or beside a cyclist, is a fault`, () => {
    useTown(id);
    for (const [e, idx] of straightLanes(true)) {
      assert.deepEqual(driveOverTheLine(e, idx), ['advisory1'], e.id);
      assert.deepEqual(driveOverTheLine(e, idx, { seconds: 3 }), [], e.id + ' for a moment');
      assert.deepEqual(driveOverTheLine(e, idx, { ind: 1 }), [], e.id + ' to stop at the kerb');
      const rider = meeting('bike', 7, e.hw - e.bike / 2);
      assert.ok(driveOverTheLine(e, idx, { others: rider }).includes('advisory2'), e.id + ' behind a cyclist');
    }
  });

test('the examples above cover both kinds of cycle lane in more than one city', () => {
  const kinds = CITIES.map(({ id }) => {
    useTown(id);
    return [straightLanes(true).length > 0, straightLanes(false).length > 0];
  });
  for (const k of [0, 1]) assert.ok(kinds.filter((found) => found[k]).length > 1);
});

test('the road that the game builds has the dashed line where the cycle lane is advisory', () => {
  for (const { id } of CITIES) {
    useTown(id);
    for (const [wanted, fits] of [
      [true, (share) => share < 0.6],
      [false, (share) => share > 0.9],
    ])
      for (const [e, idx] of straightLanes(wanted)) {
        const works = roadWorks(Object.assign(Object.create(MAP), { edgeList: [e], nodeList: [] }));
        works.lay(works.parts[0]);
        const { pos, idx: corners } = works.batches.B.white;
        const line = (idx ? -1 : 1) * (e.hw - e.bike);
        let metres = 0;
        for (let i = 0; i < corners.length; i += 6) {
          const at = corners.slice(i, i + 3).map((v) => e.core.project(pos[v * 3], pos[v * 3 + 2]));
          if (at.every(({ d }) => Math.abs(d - line) < 0.2)) metres += Math.abs(at[2].s - at[0].s);
        }
        assert.ok(fits(metres / e.core.len), `${id} ${e.id}: ${metres.toFixed(1)} of ${e.core.len.toFixed(1)} m`);
      }
  }
});

test('the painted line of an advisory cycle lane is dashed on its own side only', () => {
  for (const { id } of CITIES) {
    useTown(id);
    for (const e of MAP.edgeList.filter((q) => q.bike && !q.oneway)) {
      const line = (idx) => {
        const batch = { white: new GeomBatch(), red: new GeomBatch() };
        const core = e.core.slice(0, e.core.len);
        paintCycleLanes(batch, e, core);
        const side = idx ? -1 : 1;
        let metres = 0;
        const at = (v) => core.project(batch.white.pos[v * 3], batch.white.pos[v * 3 + 2]);
        for (let i = 0; i < batch.white.idx.length; i += 6) {
          const [a, , c] = batch.white.idx.slice(i, i + 3).map(at);
          if (a.d * side > 0) metres += Math.abs(c.s - a.s);
        }
        return metres / core.len;
      };
      for (const idx of [0, 1]) {
        const painted = [0.02, 0.25, 0.5, 0.75, 0.98].map((p) => isAdvisory(e, idx, e.trimA + e.core.len * p));
        if (painted.every(Boolean) && e.core.len > 20) assert.ok(line(idx) < 0.6, `${id} ${e.id}`);
        if (!painted.some(Boolean) && e.zebra == null) assert.ok(line(idx) > 0.9, `${id} ${e.id}`);
      }
    }
  }
});

test('the city tool reads the kind of a cycle lane from every spelling and turns it with the street', () => {
  assert.deepEqual(cycleLaneKinds({ 'cycleway:both': 'lane', 'cycleway:both:lane': 'advisory' }), [
    'advisory',
    'advisory',
  ]);
  assert.deepEqual(cycleLaneKinds({ 'cycleway:both': 'lane', 'cycleway:lane': 'advisory' }), ['advisory', 'advisory']);
  assert.deepEqual(cycleLaneKinds({ cycleway: 'shared_lane' }), ['advisory', 'advisory']);
  assert.deepEqual(cycleLaneKinds({ cycleway: 'lane' }), ['exclusive', 'exclusive']);
  const mixed = {
    'cycleway:right': 'lane',
    'cycleway:right:lane': 'advisory',
    'cycleway:left': 'lane',
    'cycleway:left:lane': 'exclusive',
  };
  assert.deepEqual(cycleLaneKinds(mixed), ['advisory', 'exclusive']);
  assert.deepEqual(cycleLaneKinds(mixed, -1), ['exclusive', 'advisory']);
  assert.equal(cycleLaneKinds({ 'cycleway:both': 'separate' }), null);
  const attr = { name: 'Test', lv: 0, ow: 0, kind: 'town' };
  const nodes = (a, b) => [
    { x: a, z: 0 },
    { x: b, z: 0 },
  ];
  const ways = [
    { id: 1, attr, nodes: nodes(0, 40), tags: mixed },
    { id: 2, attr, nodes: nodes(40, 60), tags: {} },
    { id: 3, attr, nodes: nodes(60, 100), tags: { cycleway: 'lane' } },
  ];
  assert.deepEqual(advisoryLanes(ways, [{ ...attr, pts: nodes(0, 100) }], [0]), [[0, 0, 5000, 1]]);
  assert.deepEqual(advisoryLanes(ways, [{ ...attr, pts: nodes(100, 0) }], [0]), [[0, 5000, 10000, 2]]);
});
