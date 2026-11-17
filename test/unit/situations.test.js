// Right-of-way situations (js/sim/situations.js) and the pedestrian rule when turning (§ 9 (3) StVO).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { TR, mustWait, trafficStep, updatePlayerNav } from '../../js/sim/traffic.js';
import { EX, exInit, pedChecks } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';
import { SITUATIONS, crossingPeds, maybeStage } from '../../js/sim/situations.js';
import { emptyTraffic, town } from '../helpers/game.js';

const DT = 1 / 60, SEEDS = [1, 2, 3, 5, 7, 11, 23, 42];
const car = (o) => Object.assign({ id: 9001, type: 'car', v: 4, waitT: 0, stopped: false, stopT: 0, aggr: false, tookPrio: false, len: 4.3 }, o);

// A junction where situation `sit` fits: the player's arm and path through it
function junctionFor(sit) {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    for (const n of MAP.nodeList) for (const arm of n.arms) if (arm.canIn) for (const c of n.connMap[arm.e.id] || []) if (!c.bike && sit.fits(n, arm, c)) return { seed, n, arm, c };
  }
  return null;
}

for (const sit of SITUATIONS.filter((s) => s.id !== 'turnPeds')) {
  test(`situation ${sit.id}: everyone reaches the junction around the player's time, and all get through`, () => {
    const j = junctionFor(sit); assert.ok(j, 'no junction in the test towns fits ' + sit.id);
    const eta = 8, actors = sit.stage(j.n, j.arm, j.c, eta).filter(Boolean);
    assert.ok(actors.length >= 2, `only ${actors.length} road user(s) placed`);
    const reached = new Map();
    for (let i = 0; i < 60 * 40 && reached.size < actors.length; i++) {
      trafficStep(DT);
      for (const v of actors) if (!reached.has(v) && v.conn && v.conn.node === j.n) reached.set(v, i * DT);
    }
    assert.equal(reached.size, actors.length, 'someone never got through the junction (blocked?)');
    for (const [v, t] of reached) assert.ok(t > eta - 3 && t < eta + 12, `${v.type} #${v.id} arrived at ${t.toFixed(1)} s, the player at about ${eta} s`);
  });
}

// A turn into a street with pavements, with two pedestrians about to cross it
function turnWithPeds() {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    for (const n of MAP.nodeList) if (n.type !== 'roundabout') for (const c of Object.values(n.connMap).flat()) if (!c.bike && c.turn !== 'straight' && c.out.sw && c.out.zebra == null) return { n, c };
  }
  throw new Error('no turn found');
}
const runPeds = (sec) => { for (let i = 0; i < Math.round(sec / DT); i++) trafficStep(DT); };

test('turning traffic waits for pedestrians at or on the crossing; traffic going straight does not', () => {
  const { n, c } = turnWithPeds(), peds = crossingPeds(c, 0);
  runPeds(2);   // they walk to the kerb (no car near: they cross at once)
  assert.ok(peds.some((p) => p.state === 'kerb' || p.state === 'cross'), 'pedestrians not at the crossing: ' + peds.map((p) => p.state));
  assert.equal(mustWait(car({}), n, c, 10, DT), 2);
  const straight = (n.connMap[c.in.id] || []).find((x) => !x.bike && x.turn === 'straight');
  if (straight) assert.equal(mustWait(car({}), n, straight, 10, DT), 0);
});

test('pedestrians never step in front of a moving car, and cross once it has stopped', () => {
  const { c } = turnWithPeds(), [p] = crossingPeds(c, 0, 1);
  const q = c.out.poly.at(p.cs);
  // a car right on the crossing line, driving along the street
  const blocker = { x: q.x - q.dx * 3, z: q.z - q.dz * 3, h: Math.atan2(q.dz, q.dx), v: 4, len: 4.3, isPlayer: true };
  TR.player = blocker;
  runPeds(3);
  assert.equal(p.state, 'kerb', 'stepped out in front of a moving car');
  blocker.v = 0; blocker.x -= q.dx * 6; blocker.z -= q.dz * 6;   // the car stops back from the crossing
  runPeds(1.5);
  assert.ok(p.state === 'cross' || p.state === 'leave', 'did not cross in front of a stopped car: ' + p.state);
  TR.player = null;
});

// The player's car on the street being turned into, `back` m before the pedestrians' crossing line
function playerBefore(c, cs, back) {
  const e = c.out, dirSign = c.ao.end === 0 ? 1 : -1, s = cs - dirSign * (back + 2.15), ln = e.lane[c.outIdx];
  const q = ln.at(ln.project(e.poly.at(s).x, e.poly.at(s).z).s);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 3); updatePlayerNav(P);
}
const drivePast = (c) => { for (let i = 0; i < 120 && !P.jx; i++) { P.x += Math.cos(P.h) * P.v * DT; P.z += Math.sin(P.h) * P.v * DT; updatePlayerNav(P); EX.t += DT; pedChecks(); } };
const faults = () => EX.faults.filter((f) => f.code === 'pedturn').map((f) => f.sev);

test('examiner: driving through the crossing while a pedestrian is on it in front of the car is a test-ending fault', () => {
  const { c } = turnWithPeds();
  exInit('exam', P); EX.started = true;
  const [p] = crossingPeds(c, 0, 1); Object.assign(p, { state: 'cross', onRoad: true, t: 5, delay: 0 });
  playerBefore(c, p.cs, 1.5);
  const ln = c.out.lane[c.outIdx], at = ln.project(P.x, P.z), q = ln.at(at.s + 3.5); p.x = q.x; p.z = q.z;   // right in the car's way
  drivePast(c);
  assert.deepEqual(faults(), [3]);
});

test('examiner: a pedestrian waiting at the kerb in good time must be let across (minor fault); a late one is fine', () => {
  const { c } = turnWithPeds();
  for (const [waited, want] of [[3.5, [2]], [1.0, []]]) {
    exInit('exam', P); EX.started = true; TR.peds.length = 0;
    const [p] = crossingPeds(c, 0, 1); Object.assign(p, { state: 'kerb', onRoad: false, t: 10, kerbT: 10 - waited, delay: 0 });
    playerBefore(c, p.cs, 1.5); drivePast(c);
    assert.deepEqual(faults(), want, `waited ${waited} s`);
  }
});

test('examiner: pedestrians who are already across give praise, no fault', () => {
  const { c } = turnWithPeds();
  exInit('exam', P); EX.started = true; TR.peds.length = 0;
  const [p] = crossingPeds(c, 0, 1); Object.assign(p, { state: 'leave', onRoad: false, t: 10, delay: 0 });
  playerBefore(c, p.cs, 1.5); drivePast(c);
  assert.deepEqual(faults(), []);
  assert.ok(EX.faults.some((f) => f.code === 'pedturnok'));
});

test('an exam has at most 4 situations, at least 25 s apart', () => {
  town(7);
  const book = { count: 0, lastT: null, t: 0 }; let staged = 0;
  for (let k = 0; k < 400; k++) {
    book.t = k * 10;
    for (const n of MAP.nodeList) for (const arm of n.arms) if (arm.canIn) {
      const c = (n.connMap[arm.e.id] || []).find((x) => !x.bike);
      if (maybeStage(book, 'exam', n, arm, c, 8)) staged++;
      TR.veh.length = 0; TR.peds.length = 0;
    }
  }
  assert.equal(staged, 4);
});
