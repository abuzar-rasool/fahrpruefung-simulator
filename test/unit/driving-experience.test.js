import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { loweredFree } from '../../js/core/kerbs.js';
import { EX, exStep, roadChecks } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, mkVeh, placeOnLane, spawnPullOut, stepVeh, trafficInit, updatePlayerNav } from '../../js/sim/traffic.js';
import { TYRE, kerbContact } from '../../js/sim/kerb.js';
import { SURPRISE } from '../../js/sim/surprises.js';
import { exam, onTheRoad, town } from '../helpers/game.js';
import { useCity } from '../helpers/fingerprint.js';

const DT = 1 / 60;

const closeCity = () => {
  MAP.city = false;
  MAP.town = undefined;
  MAP.built = false;
};

test('pulling-out car keeps its left indicator on from spawn through the entire merge', () => {
  town(7);
  const e = MAP.edgeList.find((x) => x.sw && !x.oneway && !x.narrow && !x.bike && x.core.len > 90);
  const q = e.lane[0].at(12);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 8);
  trafficInit(P);
  const parked = e.lane[0].at(50);
  TR.parked.push({
    type: 'car',
    parked: true,
    x: parked.x - parked.dz * 3.1,
    z: parked.z + parked.dx * 3.1,
    h: Math.atan2(parked.dz, parked.dx),
    len: 4.3,
    wid: 1.8,
    color: 0xd9d9d9,
  });
  TR.veh.length = 0;
  updatePlayerNav(P);
  const v = spawnPullOut(P);
  assert.ok(v, 'pull-out car spawned');
  assert.equal(v.ind, -1, 'indicator on immediately at spawn');
  P.v = 0;
  let movingFrames = 0;
  let dropped = false;
  for (let i = 0; i < 60 * 10 && v.pull; i++) {
    stepVeh(v, DT);
    if (v.pull && v.v > 0.2) {
      movingFrames++;
      if (v.ind !== -1) dropped = true;
    }
  }
  assert.ok(movingFrames > 40, `expected >40 moving frames, got ${movingFrames}`);
  assert.equal(dropped, false, 'indicator dropped while pulling out');
  assert.equal(v.pull, null, 'pull-out finished');
  assert.equal(v.ind, 0, 'indicator cancelled once merged');
  assert.ok(v.v0f >= 0.88, `then it drives as fast as other cars, not at ${v.v0f} of the limit`);
});

test('pulling-out car waits while the learner approaches too closely at speed', () => {
  town(7);
  const e = MAP.edgeList.find((x) => x.sw && !x.oneway && !x.narrow && !x.bike && x.core.len > 90);
  const q = e.lane[0].at(20);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 12);
  trafficInit(P);
  const parked = e.lane[0].at(62);
  TR.parked.push({
    type: 'car',
    parked: true,
    x: parked.x - parked.dz * 3.1,
    z: parked.z + parked.dx * 3.1,
    h: Math.atan2(parked.dz, parked.dx),
    len: 4.3,
    wid: 1.8,
    color: 0xd9d9d9,
  });
  TR.veh.length = 0;
  updatePlayerNav(P);
  const v = spawnPullOut(P);
  assert.ok(v);
  const close = e.lane[0].at(v.s - 12);
  P.x = close.x;
  P.z = close.z;
  P.v = 11;
  updatePlayerNav(P);
  for (let i = 0; i < 60 * 3; i++) stepVeh(v, DT);
  assert.equal(v.v, 0, 'car pulled out right in front of close fast learner');
  assert.equal(v.ind, -1, 'indicator stayed on while waiting for gap');
});

function parkedCarSignals(metresAhead, speed) {
  exam();
  const e = MAP.edgeList.find((x) => x.sw && !x.oneway && !x.narrow && !x.bike && x.core.len > 170);
  const lane = e.lane[0];
  const learner = { s: 20, side: 0.55 };
  const drive = (v, dt) => {
    learner.s += v * dt;
    const q = lane.at(learner.s);
    const acc = dt ? (v - P.v) / dt : 0;
    const x = q.x - q.dz * learner.side;
    const z = q.z + q.dx * learner.side;
    Object.assign(P, { x, z, h: Math.atan2(q.dz, q.dx), v, sv: v, acc });
    updatePlayerNav(P);
  };
  playerReset(0, 0, 0, speed);
  drive(speed, 0);
  const parked = lane.at(learner.s + 45.5);
  const at = { x: parked.x - parked.dz * 3.1, z: parked.z + parked.dx * 3.1, h: Math.atan2(parked.dz, parked.dx) };
  TR.parked.push({ type: 'car', parked: true, ...at, len: 4.3, wid: 1.8, color: 0xd9d9d9 });
  TR.peds.length = 0;
  const car = spawnPullOut(P);
  assert.ok(car, 'a parked car signals');
  learner.s = car.s - metresAhead;
  drive(speed, 0);
  Object.assign(EX, { started: true, inBay: false, pullEv: { v: car, t0: EX.t } });
  let setOffT = null;
  const run = (seconds, speedAt) => {
    for (let i = 0; i < seconds * 60; i++) {
      if (setOffT == null && car.v > 0) setOffT = EX.t;
      drive(Math.max(0, speedAt(setOffT == null ? null : EX.t - setOffT, P.v)), DT);
      stepVeh(car, DT);
      exStep(DT);
    }
    return EX.faults.map((f) => f.code).filter((c) => c === 'pullout' || c === 'pullok');
  };
  return { car, learner, run };
}

test('passing a parked car that signals and waits is neither a fault nor worth a praise', () => {
  const { car, learner, run } = parkedCarSignals(32, 15);
  const codes = run(3.8, (_, v) => Math.max(7.8, v - 4 * DT));
  assert.equal(car.v, 0, 'the car waited');
  assert.ok(learner.s > car.s + 2, 'the learner is past it');
  assert.deepEqual(codes, []);
  assert.equal(EX.pullEv.done, true);
});

test('driving up to a car that has pulled out without braking still counts, also when it set off just before', () => {
  for (const [metres, speed] of [
    [42, 8],
    [38, 8],
    [32, 6.8],
    [64, 13],
  ]) {
    const { car, run } = parkedCarSignals(metres, speed);
    assert.deepEqual(
      run(8, () => speed),
      ['pullout'],
      `${metres} m at ${speed} m/s`,
    );
    assert.ok(car.v > 0, 'the car pulled out');
  }
});

test('braking within a second after the car set off is praised, even if it gets close', () => {
  for (const [metres, speed] of [
    [38, 8],
    [32, 6.8],
    [64, 13],
  ]) {
    const { run } = parkedCarSignals(metres, speed);
    const brakes = (since, v) => (since > 1 && v > 2 ? v - 5 * DT : v);
    assert.deepEqual(run(12, brakes), ['pullok'], `${metres} m at ${speed} m/s`);
  }
});

test('a car that pulls out right beside a slow learner is not the fault of the learner', () => {
  const { car, run } = parkedCarSignals(14, 2.4);
  const codes = run(6, () => 2.4);
  assert.ok(car.v > 0, 'the car pulled out');
  assert.ok(!codes.includes('pullout'));
});

test('Offenbach narrowing pass nodes taper smoothly without kerb contact on continuing lanes', () => {
  try {
    useCity(1);
    for (const id of ['Q1573', 'Q1603', 'Q2065']) {
      const n = MAP.nodes[id];
      assert.ok(n && n.taper, `${id} should be a tapered pass node`);
      const [a, b] = n.arms;
      const wide = a.e.hw > b.e.hw ? a : b;
      const narr = wide === a ? b : a;
      assert.ok(wide.trim >= 4, `${id} wide trim too short: ${wide.trim}`);
      const c = (n.connMap[wide.e.id] || []).find((x) => !x.bike && x.out === narr.e);
      assert.ok(c, `${id} missing pass connection`);
      let maxOv = -Infinity;
      for (let s = 0; s <= c.poly.len; s += 0.5) {
        const q = c.poly.at(s);
        playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 8);
        updatePlayerNav(P);
        maxOv = Math.max(maxOv, kerbContact(P, null).worst.overlap);
      }
      assert.ok(maxOv <= TYRE.touch, `${id} kerb overlap ${maxOv.toFixed(3)} m`);
    }
  } finally {
    closeCity();
  }
});

test('kerbChecks forgives a 1-frame tiny graze, deduplicates one continuous scrape, and reports direction', () => {
  exam(7);
  const e = MAP.edgeList.find(
    (x) =>
      x.kind === 'zone' &&
      x.sw &&
      !x.oneway &&
      !x.bay &&
      !x.narrow &&
      x.core.len > 60 &&
      loweredFree(x, x.trimA + x.lane[0].len / 2, 1, 4),
  );
  const q = e.lane[0].at(e.lane[0].len / 2);
  const place = (overlap, side = 1) => {
    const off = side * (e.hw - TYRE.side + overlap) - e.lw / 2;
    playerReset(q.x - q.dz * off, q.z + q.dx * off, Math.atan2(q.dz, q.dx), 4);
    updatePlayerNav(P);
  };
  place(0.08, 1);
  roadChecks(DT);
  assert.equal(EX.faults.length, 0, '1-frame 8 cm graze should not fault immediately');
  for (let i = 0; i < 15; i++) roadChecks(DT);
  assert.equal(EX.faults.length, 1, 'sustained graze logs one kerbTouch');
  assert.equal(EX.kerbSide, 1);
  assert.ok(EX.faults[0].en.includes('right-hand'));
  EX.t += 20;
  roadChecks(DT);
  assert.equal(EX.faults.length, 1, 'same continuous contact should not spam a second kerbTouch');
  place(-0.4, 1);
  for (let i = 0; i < 60; i++) roadChecks(DT);
  place(0.25, -1);
  EX.t += 20;
  roadChecks(DT);
  assert.equal(EX.faults.length, 2, 're-armed after clearing the kerb');
  assert.equal(EX.kerbSide, -1);
  assert.ok(EX.faults[1].en.includes('left-hand'));
});

test('opening door hazard telegraphs with brake lights and slight crack before swinging wide', () => {
  exam(7);
  const c = { type: 'car', x: P.x + 30, z: P.z + 3, h: P.h, len: 4.3, wid: 1.8, door: 0, brake: false };
  EX.doorEv = { c, t0: EX.t, warn: 1.1, hold: 5 };
  for (let i = 0; i < 30; i++) exStep(DT);
  assert.equal(c.brake, true, 'brake lights on during warning phase');
  assert.ok(c.door > 0 && c.door <= 0.15, `door should only be cracked ajar during warning: ${c.door}`);
  for (let i = 0; i < 80; i++) exStep(DT);
  assert.ok(c.door > 0.7, `door should swing open after warning: ${c.door}`);
});

test('a car that brakes hard uses up the one surprise of the exam and keeps other events away for a while', () => {
  exam(7);
  onTheRoad(12);
  const L = mkVeh('car');
  placeOnLane(L, P.e, P.dir, 5);
  const d = 20 + (L.len + P.len) / 2;
  Object.assign(L, { x: P.x + d * Math.cos(P.h), z: P.z + d * Math.sin(P.h), h: P.h, v: 12 });
  TR.veh.push(L);
  EX.started = true;
  Object.assign(SURPRISE, { left: 1, order: ['braking'], from: 0 });
  for (let i = 0; i < 60 * 5; i++) exStep(DT);
  assert.ok(L.sb > 0);
  assert.equal(SURPRISE.left, 0);
  assert.ok(EX.hazardCoolT >= EX.t + 100);
  EX.hazardCoolT = 0;
  L.sb = 0;
  for (let i = 0; i < 60 * 5; i++) exStep(DT);
  assert.equal(L.sb, 0, 'no second time');
});
