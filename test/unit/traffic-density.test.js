import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { hyp } from '../../js/core/util.js';
import {
  CARS_PER_KM,
  RING,
  TR,
  mkVeh,
  placeOnLane,
  outOfSight,
  ringCount,
  ringTarget,
  sightRange,
  trafficInit,
  trafficStep,
} from '../../js/sim/traffic.js';
import { P, playerReset } from '../../js/sim/player.js';
import { exInit } from '../../js/sim/examiner.js';
import { releaseRoads, siteInfo, startCornerTask } from '../../js/sim/basictasks.js';
import { carAtStart, town } from '../helpers/game.js';

const DT = 1 / 60;

function townAt(seed, real) {
  MAP.town = real;
  town(seed);
  MAP.town = null;
}

function laneKmAround(x, z, r, weigh = () => 1) {
  let km = 0;
  for (const e of MAP.edgeList)
    if (CARS_PER_KM[e.kind] && !e.noAI && !e.narrow)
      for (const lane of e.lane)
        if (lane)
          for (let s = 0; s < lane.len; s += 10) if (hyp(lane.at(s).x - x, lane.at(s).z - z) < r) km += 0.01 * weigh(e);
  return km;
}

function movingNear(r) {
  return TR.veh.filter((v) => v.type === 'car' && v.v > 1 && hyp(v.x - P.x, v.z - P.z) < r).length;
}

function standAndWatch(seconds) {
  let sum = 0;
  let n = 0;
  let most = 0;
  for (let i = 0; i < seconds * 60; i++) {
    trafficStep(DT);
    most = Math.max(most, TR.veh.filter((v) => v.type === 'car').length);
    if (i % 60 === 0) {
      sum += movingNear(150);
      n++;
    }
  }
  return { near: sum / n, most };
}

test('more road around the driver means more cars: a town centre gets more than the Landstraße', () => {
  townAt(7, 'offenbach');
  TR.density = 1;
  const start = carAtStart();
  const land = MAP.edgeList.find((e) => e.kind === 'land' && e.len > 400);
  const mid = land.poly.at(land.len / 2);
  const centre = ringTarget(start.x, start.z);
  const country = ringTarget(mid.x, mid.z);
  assert.ok(laneKmAround(start.x, start.z, RING.far) > laneKmAround(mid.x, mid.z, RING.far));
  assert.ok(centre > country * 2, `town ${centre} cars, Landstraße ${country}`);
  assert.ok(country >= 2, 'the Landstraße still has oncoming cars: ' + country);
  assert.ok(centre <= RING.cap);
});

test('busy traffic means more cars around the driver than normal traffic', () => {
  townAt(7, null);
  const start = carAtStart();
  TR.density = 1;
  const normal = ringTarget(start.x, start.z);
  TR.density = 1.5;
  const busy = ringTarget(start.x, start.z);
  TR.density = 1;
  assert.ok(busy > normal, `busy ${busy}, normal ${normal}`);
});

for (const [seed, real] of [
  [7, null],
  [7, 'offenbach'],
  [7, 'hanau'],
]) {
  test(`${real || 'a generated town'}: the cars near the waiting driver stay in a realistic range`, () => {
    townAt(seed, real);
    TR.density = 1;
    carAtStart();
    trafficInit(P);
    assert.equal(ringCount(P.x, P.z), ringTarget(P.x, P.z), 'the drive starts with the town already busy');
    const { near, most } = standAndWatch(90);
    assert.ok(near >= 1.5 && near <= 12, 'moving cars within 150 m: ' + near.toFixed(1));
    assert.ok(most <= RING.cap + 12, 'too many cars for the frame budget: ' + most);
  });
}

function carOnBusiestStreet() {
  let best = null;
  for (const e of MAP.edgeList) {
    if (!['main', 'town'].includes(e.kind) || e.noAI || e.narrow || !e.lane[0] || e.lane[0].len < 60) continue;
    const mid = e.lane[0].at(e.lane[0].len / 2);
    const km = laneKmAround(mid.x, mid.z, 150, (q) => CARS_PER_KM[q.kind]);
    if (!best || km > best.km) best = { km, mid };
  }
  playerReset(best.mid.x, best.mid.z, Math.atan2(best.mid.dz, best.mid.dx), 0);
}

test('on its busiest street a real town is as busy around the driver as a generated town', () => {
  const near = {};
  for (const real of [null, 'offenbach']) {
    townAt(7, real);
    TR.density = 1;
    carOnBusiestStreet();
    trafficInit(P);
    near[real || 'gen'] = standAndWatch(60).near;
  }
  assert.ok(near.offenbach >= near.gen * 0.6, JSON.stringify(near));
});

test('cars far from the driver go away, and new ones come in out of sight', () => {
  townAt(7, 'offenbach');
  TR.density = 1;
  carAtStart();
  trafficInit(P);
  const before = new Set(TR.veh.map((v) => v.id));
  const far = MAP.nodeList
    .filter((n) => n.arms.length >= 3 && n.arms.every((a) => ['main', 'town'].includes(a.e.kind)))
    .reduce((a, n) => (hyp(n.x - P.x, n.z - P.z) > hyp(a.x - P.x, a.z - P.z) ? n : a));
  assert.ok(hyp(far.x - P.x, far.z - P.z) > RING.drop + 200);
  playerReset(far.x, far.z, 0, 0);
  for (let i = 0; i < 60 * 30; i++) trafficStep(DT);
  const fresh = TR.veh.filter((v) => v.type === 'car' && !before.has(v.id));
  assert.ok(fresh.length >= 4, 'new cars near the new place: ' + fresh.length);
  assert.ok(
    TR.veh.every(
      (v) =>
        v.type !== 'car' ||
        hyp(v.x - P.x, v.z - P.z) < RING.drop + 60 ||
        (sightRange(P, v.x, v.z) === RING.ahead && hyp(v.x - P.x, v.z - P.z) < RING.gone + 60),
    ),
    'the old cars far away are gone, except cars still in view ahead',
  );
});

test('a car never appears right in front of the driver', () => {
  townAt(7, 'offenbach');
  TR.density = 1.5;
  carAtStart();
  trafficInit(P);
  TR.veh.length = 0;
  const seen = new Set();
  for (let i = 0; i < 60 * 20; i++) {
    trafficStep(DT);
    for (const v of TR.veh) {
      if (seen.has(v.id) || v.type !== 'car') continue;
      seen.add(v.id);
      const d = hyp(v.x - P.x, v.z - P.z);
      const ahead = ((v.x - P.x) * Math.cos(P.h) + (v.z - P.z) * Math.sin(P.h)) / d;
      assert.ok(d >= RING.near - 1, 'appeared at ' + d.toFixed(0) + ' m');
      assert.ok(ahead < 0.5 || d >= RING.ahead - 1, 'appeared in the windscreen at ' + d.toFixed(0) + ' m');
      assert.ok(ahead > -0.8 || d >= RING.behind - 1, 'appeared in the mirror at ' + d.toFixed(0) + ' m');
    }
  }
  TR.density = 1;
  assert.ok(seen.size >= 10, 'cars came in: ' + seen.size);
});

function parkedSituationCar(from, to, fits) {
  for (const e of MAP.edgeList)
    if (!e.noAI)
      for (const lane of e.lane)
        if (lane && lane.len > 40)
          for (let q = 10; q < lane.len - 10; q += 5) {
            const p = lane.at(q);
            const d = hyp(p.x - P.x, p.z - P.z);
            if (d > from && d < to && fits(p)) {
              const v = mkVeh('car');
              placeOnLane(v, e, e.lane.indexOf(lane), q);
              Object.assign(v, { situation: true, v: 0, v0f: 0 });
              TR.veh.push(v);
              return v;
            }
          }
  throw new Error('no lane found');
}

test('a road user left over from an old situation goes away once out of sight, never in view', () => {
  townAt(7, null);
  TR.density = 1;
  carAtStart();
  trafficInit(P);
  const near = parkedSituationCar(20, 40, () => true);
  const hidden = parkedSituationCar(170, 300, (p) => outOfSight(P, p.x, p.z));
  const ahead = parkedSituationCar(150, 300, (p) => sightRange(P, p.x, p.z) === RING.ahead);
  for (let i = 0; i < 60 * 100; i++) trafficStep(DT);
  assert.ok(!TR.veh.includes(hidden), 'the old situation car out of sight is still there');
  assert.ok(TR.veh.includes(near), 'removed next to the driver');
  assert.ok(TR.veh.includes(ahead), 'removed in plain view ahead');
});

function longSideStreetSite() {
  for (const [seed, real] of [10, 14, 17, 3, 5, 8, 11, 21, 20, 30, 16].flatMap((n) => [
    [n, 'hanau'],
    [n, 'offenbach'],
    [n, null],
  ])) {
    townAt(seed, real);
    for (const q of MAP.role.sites || []) {
      const I = siteInfo(q);
      const lane = I.S.lane[I.iS];
      if (!lane || I.S.noAI || I.S.narrow) continue;
      const far = lane.at(30);
      if (hyp(far.x - I.n.x, far.z - I.n.z) > RING.near + 20) return { q, I };
    }
  }
  throw new Error('no corner site with a long side street found');
}

test('while the learner reverses round the corner, no new car comes down the side street held empty', () => {
  const { q, I } = longSideStreetSite();
  TR.density = 1.5;
  const b = I.B.lane[I.iB].at(12);
  playerReset(b.x, b.z, Math.atan2(b.dz, b.dx), 0);
  trafficInit(P);
  exInit('exam', P);
  startCornerTask('rev', q);
  const first = TR.nextId;
  let onS = 0;
  for (let i = 0; i < 60 * 90; i++) {
    if (i % 60 === 0) TR.veh = TR.veh.filter((v) => v.id < first);
    trafficStep(DT);
    onS = Math.max(onS, TR.veh.filter((v) => v.id >= first && v.e === I.S && !v.situation).length);
  }
  releaseRoads();
  TR.density = 1;
  assert.equal(onS, 0, 'new cars on the side street the task keeps empty');
});

test('a new car never appears on a zebra or a level crossing', () => {
  let checked = 0;
  for (const real of [null, 'offenbach']) {
    townAt(7, real);
    TR.density = 1.5;
    carAtStart();
    trafficInit(P);
    const seen = new Set();
    for (let i = 0; i < 60 * 30; i++) {
      if (i % 300 === 0) TR.veh.length = 0;
      trafficStep(DT);
      for (const v of TR.veh) {
        if (seen.has(v.id) || v.conn || v.type !== 'car') continue;
        seen.add(v.id);
        const es = v.idx === 0 ? v.e.trimA + v.s : v.e.len - v.e.trimB - v.s;
        for (const mark of [v.e.zebra, v.e.rail])
          if (mark != null) {
            checked++;
            assert.ok(Math.abs(es - mark) > 10, 'a car appeared on a crossing on ' + v.e.id);
          }
      }
    }
  }
  TR.density = 1;
  assert.ok(checked > 0, 'no car came in on a road with a crossing');
});
