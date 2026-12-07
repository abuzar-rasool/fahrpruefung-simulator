import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { hyp } from '../../js/core/util.js';
import { TR, endNode, mkVeh, mustWait, placeOnLane, trafficStep, updatePlayerNav } from '../../js/sim/traffic.js';
import { EX, exInit, pedChecks } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';
import { SITUATIONS, crossingPeds, maybeStage } from '../../js/sim/situations.js';
import { emptyTraffic, town } from '../helpers/game.js';

const DT = 1 / 60;
const SEEDS = [1, 2, 3, 5, 7, 11, 23, 42];
const car = (o) =>
  Object.assign(
    { id: 9001, type: 'car', v: 4, waitT: 0, stopped: false, stopT: 0, aggr: false, tookPrio: false, len: 4.3 },
    o,
  );

function junctionFor(sit) {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    for (const n of MAP.nodeList)
      for (const arm of n.arms)
        if (arm.canIn)
          for (const c of n.connMap[arm.e.id] || []) if (!c.bike && sit.fits(n, arm, c)) return { seed, n, arm, c };
  }
  return null;
}

for (const sit of SITUATIONS.filter((s) => s.id !== 'turnPeds')) {
  test(`situation ${sit.id}: everyone reaches the junction around the player's time, and all get through`, () => {
    const j = junctionFor(sit);
    assert.ok(j, 'no junction in the test towns fits ' + sit.id);
    const eta = 8;
    const actors = sit.stage(j.n, j.arm, j.c, eta).filter(Boolean);
    assert.ok(actors.length >= 2, `only ${actors.length} road user(s) placed`);
    const reached = new Map();
    for (let i = 0; i < 60 * 40 && reached.size < actors.length; i++) {
      trafficStep(DT);
      for (const v of actors) if (!reached.has(v) && v.conn && v.conn.node === j.n) reached.set(v, i * DT);
    }
    assert.equal(reached.size, actors.length, 'someone never got through the junction (blocked?)');
    for (const [v, t] of reached)
      assert.ok(
        t > eta - 3 && t < eta + 12,
        `${v.type} #${v.id} arrived at ${t.toFixed(1)} s, the player at about ${eta} s`,
      );
  });
}

function turnWithPeds() {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    for (const n of MAP.nodeList)
      if (n.type !== 'roundabout')
        for (const c of Object.values(n.connMap).flat())
          if (!c.bike && c.turn !== 'straight' && c.out.sw && c.out.zebra == null) return { n, c };
  }
  throw new Error('no turn found');
}
const runPeds = (sec) => {
  for (let i = 0; i < Math.round(sec / DT); i++) trafficStep(DT);
};

test('turning traffic waits for pedestrians at or on the crossing; traffic going straight does not', () => {
  const { n, c } = turnWithPeds();
  const peds = crossingPeds(c, 0);
  runPeds(2);
  assert.ok(
    peds.some((p) => p.state === 'kerb' || p.state === 'cross'),
    'pedestrians not at the crossing: ' + peds.map((p) => p.state),
  );
  assert.equal(mustWait(car({}), n, c, 10, DT), 2);
  const straight = (n.connMap[c.in.id] || []).find((x) => !x.bike && x.turn === 'straight');
  if (straight) assert.equal(mustWait(car({}), n, straight, 10, DT), 0);
});

test('pedestrians never step in front of a moving car, and cross once it has stopped', () => {
  const { c } = turnWithPeds();
  const [p] = crossingPeds(c, 0, 1);
  const q = c.out.poly.at(p.cs);
  const blocker = { x: q.x - q.dx * 3, z: q.z - q.dz * 3, h: Math.atan2(q.dz, q.dx), v: 4, len: 4.3, isPlayer: true };
  TR.player = blocker;
  runPeds(3);
  assert.equal(p.state, 'kerb', 'stepped out in front of a moving car');
  blocker.v = 0;
  blocker.x -= q.dx * 6;
  blocker.z -= q.dz * 6;
  runPeds(1.5);
  assert.ok(p.state === 'cross' || p.state === 'leave', 'did not cross in front of a stopped car: ' + p.state);
  TR.player = null;
});

test('pedestrians walk around a car that stands on their crossing instead of waiting for ever', () => {
  const { c } = turnWithPeds();
  const [p] = crossingPeds(c, 0, 1);
  const q = c.out.poly.at(p.cs);
  TR.player = { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 0, len: 4.3, isPlayer: true };
  try {
    runPeds(2.5);
    assert.equal(p.state, 'kerb', 'went through the standing car');
    runPeds(10);
  } finally {
    TR.player = null;
  }
  assert.ok(p.state === 'cross' || p.state === 'leave', 'still waiting at the kerb: ' + p.state);
  assert.ok(hyp(p.cx - q.x, p.cz - q.z) > 3.5, 'crossed through the car');
});

function playerBefore(c, cs, back) {
  const e = c.out;
  const dirSign = c.ao.end === 0 ? 1 : -1;
  const s = cs - dirSign * (back + 2.15);
  const ln = e.lane[c.outIdx];
  const q = ln.at(ln.project(e.poly.at(s).x, e.poly.at(s).z).s);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 3);
  updatePlayerNav(P);
}
const drivePast = (c) => {
  for (let i = 0; i < 120 && !P.jx; i++) {
    P.x += Math.cos(P.h) * P.v * DT;
    P.z += Math.sin(P.h) * P.v * DT;
    updatePlayerNav(P);
    EX.t += DT;
    pedChecks();
  }
};
const faults = () => EX.faults.filter((f) => f.code === 'pedturn').map((f) => f.sev);

test('examiner: driving through the crossing while a pedestrian is on it in front of the car is a test-ending fault', () => {
  const { c } = turnWithPeds();
  exInit('exam', P);
  EX.started = true;
  const [p] = crossingPeds(c, 0, 1);
  Object.assign(p, { state: 'cross', onRoad: true, t: 5, delay: 0 });
  playerBefore(c, p.cs, 1.5);
  const ln = c.out.lane[c.outIdx];
  const at = ln.project(P.x, P.z);
  const q = ln.at(at.s + 3.5);
  p.x = q.x;
  p.z = q.z;
  drivePast(c);
  assert.deepEqual(faults(), [3]);
});

test('examiner: a pedestrian waiting at the kerb in good time must be let across (minor fault); a late one is fine', () => {
  const { c } = turnWithPeds();
  for (const [waited, want] of [
    [3.5, [2]],
    [1.0, []],
  ]) {
    exInit('exam', P);
    EX.started = true;
    TR.peds.length = 0;
    const [p] = crossingPeds(c, 0, 1);
    Object.assign(p, { state: 'kerb', onRoad: false, t: 10, kerbT: 10 - waited, delay: 0 });
    playerBefore(c, p.cs, 1.5);
    drivePast(c);
    assert.deepEqual(faults(), want, `waited ${waited} s`);
  }
});

test('examiner: pedestrians who are already across give praise, no fault', () => {
  const { c } = turnWithPeds();
  exInit('exam', P);
  EX.started = true;
  TR.peds.length = 0;
  const [p] = crossingPeds(c, 0, 1);
  Object.assign(p, { state: 'leave', onRoad: false, t: 10, delay: 0 });
  playerBefore(c, p.cs, 1.5);
  drivePast(c);
  assert.deepEqual(faults(), []);
  assert.ok(EX.faults.some((f) => f.code === 'pedturnok'));
});

test('an exam has at most 4 situations, at least 25 s apart', () => {
  town(7);
  const book = { count: 0, lastT: null, t: 0 };
  let staged = 0;
  for (let k = 0; k < 400; k++) {
    book.t = k * 10;
    for (const n of MAP.nodeList)
      for (const arm of n.arms)
        if (arm.canIn) {
          const c = (n.connMap[arm.e.id] || []).find((x) => !x.bike);
          if (maybeStage(book, 'exam', n, arm, c, 8)) staged++;
          TR.veh.length = 0;
          TR.peds.length = 0;
        }
  }
  assert.equal(staged, 4);
});

function sideRoadWithPeds() {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    for (const n of MAP.nodeList)
      if (n.type === 'prio' || n.type === 'rvl')
        for (const c of Object.values(n.connMap).flat()) {
          const idx = [0, 1].find((i) => c.out.lane[i] && endNode(c.out, i) === n);
          if (!c.bike && c.turn !== 'straight' && c.out.sw && c.out.zebra == null && idx != null && c.out.len > 90)
            return { n, c, idx };
        }
  }
  throw new Error('no side road found');
}

test('a car waiting at a junction stops before the pedestrians crossing its road, so they can get across', () => {
  const { n, c, idx } = sideRoadWithPeds();
  const e = c.out;
  const v = mkVeh('car');
  placeOnLane(v, e, idx, e.lane[idx].len - 45);
  v.v = 8;
  TR.veh.push(v);
  TR.hold = { node: n, on: true, free: null };
  const peds = crossingPeds(c, 0);
  const cs = idx === 0 ? peds[0].cs - e.trimA : e.len - e.trimB - peds[0].cs;
  let front = 0;
  try {
    for (let i = 0; i < 60 * 25; i++) {
      trafficStep(DT);
      if (peds.some((p) => p.state === 'cross')) front = Math.max(front, v.s + v.len / 2);
    }
    assert.ok(!v.conn && v.e === e, 'the car should still wait for the junction');
  } finally {
    TR.hold = null;
  }
  assert.deepEqual(
    peds.map((p) => p.state),
    peds.map(() => 'leave'),
    'the pedestrians are stuck at the kerb',
  );
  assert.ok(front < cs - 1.5, `the car stood on the crossing: front ${front.toFixed(1)}, crossing ${cs.toFixed(1)}`);
});
