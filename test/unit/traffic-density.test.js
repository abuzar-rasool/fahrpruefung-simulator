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
  ringCount,
  ringTarget,
  trafficInit,
  trafficStep,
} from '../../js/sim/traffic.js';
import { P, playerReset } from '../../js/sim/player.js';
import { carAtStart, town } from '../helpers/game.js';

const DT = 1 / 60;

function townAt(seed, real) {
  MAP.town = real;
  town(seed);
  MAP.town = null;
}

function laneKmAround(x, z, r) {
  let km = 0;
  for (const e of MAP.edgeList)
    if (CARS_PER_KM[e.kind] && !e.noAI && !e.narrow)
      for (const lane of e.lane)
        if (lane) for (let s = 0; s < lane.len; s += 10) if (hyp(lane.at(s).x - x, lane.at(s).z - z) < r) km += 0.01;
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

test('a real town is as busy around the driver as a generated town', () => {
  const near = {};
  for (const real of [null, 'offenbach']) {
    townAt(7, real);
    TR.density = 1;
    carAtStart();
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
    TR.veh.every((v) => v.type !== 'car' || hyp(v.x - P.x, v.z - P.z) < RING.drop + 60),
    'the old cars far away are gone',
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
      assert.ok(d >= RING.hide || Math.abs(ahead) <= 0.8, 'appeared in plain view at ' + d.toFixed(0) + ' m');
    }
  }
  TR.density = 1;
  assert.ok(seen.size >= 10, 'cars came in: ' + seen.size);
});

function parkedSituationCar(from, to) {
  for (const e of MAP.edgeList)
    if (!e.noAI && e.lane[0] && e.lane[0].len > 40)
      for (let q = 10; q < e.lane[0].len - 10; q += 5) {
        const p = e.lane[0].at(q);
        const d = hyp(p.x - P.x, p.z - P.z);
        if (d > from && d < to) {
          const v = mkVeh('car');
          placeOnLane(v, e, 0, q);
          Object.assign(v, { situation: true, v: 0, v0f: 0 });
          TR.veh.push(v);
          return v;
        }
      }
  throw new Error('no lane found');
}

test('a road user left over from an old situation goes away once out of sight, never next to the driver', () => {
  townAt(7, null);
  TR.density = 1;
  carAtStart();
  trafficInit(P);
  const near = parkedSituationCar(20, 40);
  const far = parkedSituationCar(150, 300);
  for (let i = 0; i < 60 * 100; i++) trafficStep(DT);
  assert.ok(!TR.veh.includes(far), 'the old situation car far away is still there');
  assert.ok(TR.veh.includes(near), 'removed in plain view');
});
