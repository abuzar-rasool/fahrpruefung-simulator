import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState } from '../../js/core/map.js';
import { hyp, mulberry32, setRng } from '../../js/core/util.js';
import {
  TR,
  endNode,
  exitFull,
  mkVeh,
  mustWait,
  navInfo,
  placeOnLane,
  trafficStep,
  unseen,
  updatePlayerNav,
} from '../../js/sim/traffic.js';
import { EX, jamCheck } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';
import { SIM } from '../../js/core/state.js';
import { JAM, JAM_HOLD, JAM_SAY, jamFits, jamInit, jamSteps, jamStep, stageJam } from '../../js/sim/jam.js';
import { emptyTraffic, exam, town } from '../helpers/game.js';

const DT = 1 / 60;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const jamCodes = () => EX.faults.filter((f) => f.sev > 0 && /^jam/.test(f.code)).map((f) => f.code + f.sev);
const car = (o) =>
  Object.assign(
    { id: 9001, type: 'car', v: 3, waitT: 0, stopped: false, stopT: 0, aggr: false, tookPrio: false, len: 4.3 },
    o,
  );

test.after(() => {
  MAP.town = null;
});

function allConns(fn) {
  for (const n of MAP.nodeList)
    for (const arm of n.arms) if (arm.canIn) for (const c of n.connMap[arm.e.id] || []) if (!c.bike) fn(n, arm.e, c);
}

function junction(type, turn = 'straight', start = exam) {
  for (const seed of SEEDS) {
    start(seed);
    let hit = null;
    allConns((n, inE, c) => {
      if (!hit && n.type === type && c.turn === turn && jamFits(n, inE, c)) hit = { n, inE, c, seed };
    });
    if (hit) return hit;
  }
  throw new Error('no ' + type + ' junction for a queue');
}

function standing(c, rear, v = 0) {
  const w = mkVeh('car');
  placeOnLane(w, c.out, c.outIdx, rear + w.len / 2);
  w.v = v;
  TR.veh.push(w);
  return w;
}

function placePlayer(c, depth, v = 0) {
  const li = c.in.lane[c.inIdx];
  const centre = depth - P.len / 2;
  const q = centre < 0 ? li.at(li.len + centre) : c.poly.at(centre);
  Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v, sv: v });
  updatePlayerNav(P);
  P.navEv.length = 0;
}

function startBefore(c) {
  const li = c.in.lane[c.inIdx];
  const q = li.at(li.len - 25);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 0);
  P.hand = false;
  updatePlayerNav(P);
  P.navEv.length = 0;
  EX.started = true;
  JAM.step = null;
  JAM.on = null;
  JAM.lateAt = null;
}

function heldQueue(n, c, seed) {
  startBefore(c);
  JAM.on = stageJam(n, c, mulberry32(seed));
  JAM.on.step = { node: n.id };
  EX.plan.unshift(JAM.on.step);
  return JAM.on;
}

function waitUntilReleased(n, c, depth) {
  placePlayer(c, depth, 0);
  for (let i = 0; i < 20 / DT && JAM.on; i++) {
    EX.t += DT;
    trafficStep(DT);
    jamCheck(DT);
  }
}

function followTail(c, tail, pauseInBox) {
  let depth = -0.5;
  let v = 0;
  let paused = 0;
  const exitAt = c.poly.len;
  for (let i = 0; i < 60 / DT && depth < exitAt + 6; i++) {
    const gap = exitAt + tail.s - tail.len / 2 - depth;
    const inBox = depth > 6 && depth < exitAt;
    const pause = pauseInBox && inBox && paused < 1;
    const want = pause ? 0 : Math.max(0, Math.min(8, (gap - 2) * 0.8));
    v = want > v ? Math.min(want, v + 2 * DT) : Math.max(want, v - 6 * DT);
    if (pause && v === 0) paused += DT;
    depth += v * DT;
    EX.t += DT;
    trafficStep(DT);
    placePlayer(c, depth, v);
    jamCheck(DT);
  }
  return depth > exitAt;
}

const judge = (sec) => {
  for (let i = 0; i < Math.round(sec / DT); i++) {
    EX.t += DT;
    TR.time += DT;
    jamCheck(DT);
  }
};

function signalAt(n, inE, want) {
  for (let t = 0; t < 120; t += 0.5)
    if (sigState(n, inE.id, t, 'straight') === want && sigState(n, inE.id, t + 4, 'straight') === want) return t;
  throw new Error('no such signal phase');
}

test('a car waits before the junction while the queue tail stands 2 m beyond it, and may go when the tail is 12 m beyond it', () => {
  const { n, c } = junction('prio', 'straight', emptyTraffic);
  const tail = standing(c, 2);
  assert.equal(mustWait(car({}), n, c, 10, DT), 1);
  tail.s = 12 + tail.len / 2;
  assert.equal(mustWait(car({}), n, c, 10, DT), 0);
});

test('the test bot car, which has no type or length, still waits for room beyond the junction', () => {
  const { n, c } = junction('rvl', 'straight', emptyTraffic);
  standing(c, 1.5);
  const me = { v: 3, stopped: false, stopT: 0, waitT: 0, id: 0, isGhost: true, aggr: false, tookPrio: false };
  assert.equal(mustWait(me, n, c, 10, DT), 1);
  assert.equal(mustWait(me, n, c, 10, DT, false), 0, 'the bot can be told to drive in anyway');
});

test('moving traffic beyond the junction does not stop anyone from driving in', () => {
  const { n, c } = junction('prio', 'straight', emptyTraffic);
  standing(c, 1, 8);
  assert.equal(mustWait(car({}), n, c, 10, DT), 0);
  assert.equal(exitFull(car({}), c), false);
});

test('nobody waits on a zebra crossing just after the junction: the room needed reaches past the zebra', () => {
  let hit = null;
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    allConns((n, inE, c) => {
      const o = c.out;
      if (hit || o.zebra == null || n.type === 'roundabout' || n.type === 'pass') return;
      const zs = c.outIdx === 0 ? o.zebra - o.trimA : o.len - o.trimB - o.zebra;
      if (zs > 6 && zs < 14) hit = { n, c, zs };
    });
    if (hit) break;
  }
  assert.ok(hit, 'no zebra crossing just after a junction');
  standing(hit.c, hit.zs + 1);
  assert.equal(mustWait(car({}), hit.n, hit.c, 10, DT), 1, 'the car would have to stop on the zebra');
  TR.veh.length = 0;
  standing(hit.c, hit.zs + 9);
  assert.equal(mustWait(car({}), hit.n, hit.c, 10, DT), 0);
});

test('a car that has waited 25 s for room drives in anyway, so traffic never stays stuck; a held queue keeps it waiting', () => {
  const { n, c } = junction('rvl', 'straight', emptyTraffic);
  const tail = standing(c, 1);
  const w = car({ v: 0 });
  let t = 0;
  while (mustWait(w, n, c, 1, DT) && t < 40) t += DT;
  assert.ok(t > 24 && t < 26, 'waited ' + t.toFixed(1) + ' s');
  Object.assign(tail, { jamHold: { until: TR.time + 99, ind: 0 } });
  const w2 = car({ v: 0 });
  for (let i = 0; i < 30 / DT; i++) mustWait(w2, n, c, 1, DT);
  assert.equal(mustWait(w2, n, c, 1, DT), 1);
});

test('room for one car beyond the junction is no room for two: the second car waits before the line', () => {
  const { n, c } = junction('prio', 'straight', emptyTraffic);
  const tail = standing(c, 9);
  assert.equal(mustWait(car({}), n, c, 10, DT), 0, 'room for one');
  const first = standing(c, 0, 5);
  assert.equal(mustWait(car({}), n, c, 10, DT), 1, 'the car ahead takes it');
  tail.s += first.len + 3;
  assert.equal(mustWait(car({}), n, c, 10, DT), 0, 'room for both');
});

function junctionBeforeLight() {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    let hit = null;
    allConns((n, inE, c) => {
      const light = endNode(c.out, c.outIdx);
      const on = light.type === 'light' && light.connMap[c.out.id]?.find((x) => !x.bike && x.turn === 'straight');
      if (!hit && on && ['rvl', 'prio'].includes(n.type)) hit = { n, c, light, on };
    });
    if (hit) return hit;
  }
  throw new Error('no junction before a light');
}

test('a queue at a red light is no reason to lose patience: nobody drives into the junction behind it', () => {
  const { n, c, light, on } = junctionBeforeLight();
  const head = standing(c, 20);
  Object.assign(standing(c, 1), { lead: head });
  head.next = on;
  navInfo(head);
  const w = car({ v: 0 });
  const waits = (seconds) => {
    let t = 0;
    while (mustWait(w, n, c, 1, DT) && t < seconds) t += DT;
    return t;
  };
  TR.time = signalAt(light, c.out, 'r');
  assert.ok(waits(60) >= 60, 'drove in at red');
  TR.time = signalAt(light, c.out, 'g');
  const t = waits(60);
  assert.ok(t > 24 && t < 26, `waited ${t.toFixed(1)} s at green`);
});

test('the queue always clears: the first car drives off at the latest 150 s after it was placed', () => {
  const { n, c } = junction('light', 'straight', emptyTraffic);
  const q = stageJam(n, c, mulberry32(5));
  assert.ok(q && q.cars.length >= 4, 'queue not placed');
  const s0 = q.head.s;
  for (let i = 0; i < (JAM_HOLD - 2) / DT; i++) trafficStep(DT);
  assert.ok(Math.abs(q.head.s - s0) < 0.5, 'the queue moved before it was released');
  for (let i = 0; i < 12 / DT; i++) trafficStep(DT);
  assert.ok(q.head.s - s0 > 3 || q.head.conn || q.head.e !== c.out, 'the first car never drove off');
});

test('cars from the other roads that want to join the queue wait before the junction, and all get through', () => {
  const { n, c } = junction('rvl', 'straight', emptyTraffic);
  const q = stageJam(n, c, mulberry32(9));
  q.head.jamHold.until = TR.time + 25;
  const joiners = [];
  for (const arm of n.arms)
    if (arm.canIn && !arm.e.noAI)
      for (const x of n.connMap[arm.e.id] || [])
        if (!x.bike && x.out === c.out && x.outIdx === c.outIdx) {
          const w = mkVeh('car');
          placeOnLane(w, arm.e, arm.inIdx, Math.max(2, arm.e.lane[arm.inIdx].len - 25));
          w.next = x;
          w.poly = x.appr || arm.e.lane[arm.inIdx];
          w.aggr = false;
          w.v = 5;
          TR.veh.push(w);
          joiners.push(w);
        }
  assert.ok(joiners.length >= 2, 'not enough roads into the queue');
  let inBoxWhileHeld = 0;
  const through = new Set();
  for (let i = 0; i < 120 / DT && through.size < joiners.length; i++) {
    trafficStep(DT);
    for (const w of joiners) {
      if (w.conn && w.conn.node === n && w.v < 0.2 && q.head.jamHold) inBoxWhileHeld++;
      if (!w.conn && w.e === c.out) through.add(w);
    }
  }
  assert.equal(inBoxWhileHeld, 0, 'a car stood inside the junction behind the queue');
  assert.equal(
    through.size,
    joiners.length,
    'not every car got through after the queue moved: ' +
      joiners
        .map((w) => [w.dead, w.conn && w.conn.id, w.e.id, w.s.toFixed(1), w.v.toFixed(1), w.waiting, w.roomT])
        .join(' | '),
  );
});

test('stopping inside the junction behind a standing queue is a jam fault', () => {
  const { n, c } = junction('rvl');
  startBefore(c);
  stageJam(n, c, mulberry32(2));
  placePlayer(c, -2, 2);
  placePlayer(c, 9, 0);
  assert.ok(P.jx, 'the player is not in the junction');
  judge(2);
  assert.deepEqual(jamCodes(), ['jam2']);
});

test('waiting before the junction until there is room gives no fault and earns praise', () => {
  const { n, c } = junction('prio');
  startBefore(c);
  JAM.on = stageJam(n, c, mulberry32(4));
  JAM.on.step = { node: n.id };
  EX.plan.unshift(JAM.on.step);
  placePlayer(c, -0.5, 0);
  judge(JAM.wait + 1);
  assert.equal(JAM.on, null, 'the queue was not released after the player waited');
  assert.equal(JAM.waitedAt, n);
  assert.deepEqual(jamCodes(), []);
  EX.lastExit = { t: EX.t, node: n, conn: c };
  judge(0.1);
  assert.deepEqual(jamCodes(), []);
  assert.ok(EX.faults.some((f) => f.code === 'jamok'));
});

test('with help on, the examiner explains the queue once while the driver waits before the junction; in the exam it stays silent', () => {
  const said = [];
  const help = SIM.help;
  EX.onSay = (de) => said.push(de);
  for (const on of [true, false]) {
    SIM.help = on;
    const { n, c } = junction('prio');
    startBefore(c);
    JAM.on = stageJam(n, c, mulberry32(4));
    JAM.on.step = { node: n.id };
    EX.plan.unshift(JAM.on.step);
    JAM.sayAt = { node: n, t: EX.t };
    placePlayer(c, -0.5, 0);
    judge(JAM.wait + 1);
    EX.lastExit = { t: EX.t, node: n, conn: c };
    judge(0.5);
  }
  EX.onSay = null;
  SIM.help = help;
  assert.deepEqual(said, [JAM_SAY.de]);
});

test('a driver who follows the queue into the junction as soon as it starts to move gets no fault, even after a short stop inside', () => {
  for (const pauseInBox of [false, true]) {
    const { n, c } = junction('prio');
    const q = heldQueue(n, c, 4);
    waitUntilReleased(n, c, -0.5);
    assert.ok(!JAM.on, 'the queue was not released');
    const tail = q.cars[0];
    for (let i = 0; i < 30 / DT && tail.v < 0.1; i++) {
      EX.t += DT;
      trafficStep(DT);
      jamCheck(DT);
    }
    assert.ok(tail.v >= 0.1, 'the tail of the queue never moved');
    assert.ok(followTail(c, tail, pauseInBox), 'the driver did not get through the junction');
    assert.deepEqual(jamCodes(), [], pauseInBox ? 'with a short stop inside' : 'without a stop');
  }
});

test('a driver who stops 20 m or 40 m before the junction with nobody ahead also counts as waiting, so the queue drives off', () => {
  for (const metres of [20, 40]) {
    const { n, c } = junction('prio');
    heldQueue(n, c, 4);
    waitUntilReleased(n, c, -metres);
    assert.ok(!JAM.on, `${metres} m: the queue stayed for its whole hold`);
    assert.deepEqual(jamCodes(), []);
  }
});

test('traffic that stops beyond the junction when the driver can no longer stop before it gives no fault', () => {
  const speed = 4.4;
  for (const type of ['prio', 'light'])
    for (const [stopsAt, codes] of [
      [-0.5, []],
      [-20, ['jam2']],
    ]) {
      const { c } = junction(type);
      startBefore(c);
      for (let depth = -25; depth < 9; depth += speed * DT) {
        if (depth >= stopsAt && !TR.veh.length) standing(c, 1.5);
        EX.t += DT;
        placePlayer(c, depth, speed);
        jamCheck(DT);
      }
      placePlayer(c, 9, 0);
      judge(2);
      assert.deepEqual(
        jamCodes(),
        codes,
        `${type}: the traffic stopped when the driver was ${-stopsAt} m before the line`,
      );
    }
});

test('a driver who waits before the junction and then drives in although it is still full gets the fault', () => {
  const { c } = junction('prio');
  startBefore(c);
  standing(c, 1.5);
  placePlayer(c, -0.5, 0);
  judge(1);
  for (let depth = -0.5; depth < 9; depth += 2 * DT) {
    EX.t += DT;
    placePlayer(c, depth, 2);
    jamCheck(DT);
  }
  placePlayer(c, 9, 0);
  judge(2);
  assert.deepEqual(jamCodes(), ['jam2']);
});

test('a queue that comes into sight only when the driver is too close to stop gives no fault; seen in time, it does', () => {
  for (const [from, v, codes] of [
    [-12, 12, []],
    [-45, 8, ['jam2']],
  ]) {
    const { n, c } = junction('rvl');
    heldQueue(n, c, 2);
    placePlayer(c, from, v);
    judge(DT);
    placePlayer(c, -2, 2);
    placePlayer(c, 9, 0);
    assert.ok(P.jx, 'the player is not in the junction');
    judge(2);
    assert.deepEqual(jamCodes(), codes, 'first seen ' + -from + ' m before the line at ' + v + ' m/s');
  }
});

test('at the lights, stopping with the front over the stop line behind a queue is a minor fault, waiting behind the line is not', () => {
  const { n, inE, c } = junction('light');
  startBefore(c);
  stageJam(n, c, mulberry32(6));
  TR.time = signalAt(n, inE, 'g');
  placePlayer(c, -0.6, 0);
  judge(3);
  assert.deepEqual(jamCodes(), []);
  placePlayer(c, 2, 0);
  assert.equal(P.jx, null);
  EX.approach = { node: n, edge: inE };
  judge(2);
  assert.deepEqual(jamCodes(), ['jamline1']);
  judge(45);
  assert.deepEqual(jamCodes(), ['jamline1'], 'the same stop counts again and again');
});

test('on red, a car over the stop line gets no queue fault as well (the stop-line rule covers it)', () => {
  const { n, inE, c } = junction('light');
  startBefore(c);
  stageJam(n, c, mulberry32(6));
  TR.time = signalAt(n, inE, 'r');
  placePlayer(c, 2, 0);
  judge(3);
  assert.deepEqual(jamCodes(), []);
});

test('a car waiting in the junction to turn left for oncoming traffic gets no jam fault', () => {
  let hit = null;
  for (const seed of SEEDS) {
    exam(seed);
    allConns((n, inE, c) => {
      if (!hit && (n.type === 'prio' || n.type === 'rvl') && c.turn === 'left' && !c.appr) hit = { n, c };
    });
    if (hit) break;
  }
  startBefore(hit.c);
  placePlayer(hit.c, -2, 3);
  placePlayer(hit.c, 7, 0);
  assert.ok(P.jx);
  judge(4);
  assert.deepEqual(jamCodes(), []);
});

test('a car that is already in the junction when the car ahead brakes gets no jam fault', () => {
  const { c } = junction('rvl');
  startBefore(c);
  placePlayer(c, -2, 4);
  placePlayer(c, 6, 4);
  judge(0.2);
  standing(c, 1);
  placePlayer(c, 8, 0);
  judge(3);
  assert.deepEqual(jamCodes(), []);
});

test('cross traffic that has to wait for a car standing in the junction makes it a fail', () => {
  let hit = null;
  for (const seed of SEEDS) {
    exam(seed);
    allConns((n, inE, c) => {
      if (hit || n.type !== 'rvl' || c.turn !== 'straight' || !jamFits(n, inE, c)) return;
      for (const arm of n.arms)
        if (arm.canIn && arm.e !== inE && !arm.e.noAI)
          for (const x of n.connMap[arm.e.id] || [])
            if (!hit && !x.bike && x.out !== c.out && n.cr[x.id + '|' + c.id]) hit = { n, c, arm, x };
    });
    if (hit) break;
  }
  assert.ok(hit, 'no crossing paths found');
  const { n, c, arm, x } = hit;
  startBefore(c);
  stageJam(n, c, mulberry32(8));
  const r = n.cr[x.id + '|' + c.id];
  placePlayer(c, -2, 2);
  placePlayer(c, (r[0] + r[1]) / 2 + P.len / 2, 0);
  assert.ok(P.jx);
  const w = mkVeh('car');
  placeOnLane(w, arm.e, arm.inIdx, Math.max(2, arm.e.lane[arm.inIdx].len - 20));
  w.next = x;
  w.poly = x.appr || arm.e.lane[arm.inIdx];
  w.aggr = false;
  w.v = 4;
  TR.veh.push(w);
  for (let i = 0; i < 12 / DT; i++) {
    EX.t += DT;
    trafficStep(DT);
    updatePlayerNav(P);
    P.navEv.length = 0;
    jamCheck(DT);
  }
  assert.deepEqual(jamCodes(), ['jam2', 'jamblock3']);
});

test('a queue is never placed at a roundabout, on a stop-sign arm, at a basic-task junction or where a zebra, bus stop or level crossing is in the queue', () => {
  let fits = 0;
  for (const seed of SEEDS) {
    town(seed);
    allConns((n, inE, c) => {
      if (!jamFits(n, inE, c)) return;
      fits++;
      const o = c.out;
      assert.ok(['light', 'prio', 'rvl'].includes(n.type), n.type);
      assert.ok(!n.stop.includes(inE.id), 'stop sign');
      assert.notEqual(c.turn, 'left');
      assert.ok(o.zebra == null && !o.zebraNear && !o.bus && o.rail == null && !o.narrow && !o.noAI, o.id);
      for (const q of MAP.role.sites || []) {
        const m = MAP.nodes[q.node];
        assert.ok(Math.hypot(m.x - n.x, m.z - n.z) >= 45, 'basic task nearby');
      }
    });
  }
  assert.ok(fits > 50, 'only ' + fits + ' places for a queue');
});

test('half of the drives on the test route plan one queue after a junction, in generated towns', () => {
  for (const real of [null]) {
    let planned = 0;
    const drives = 40;
    for (let seed = 1; seed <= drives; seed++) {
      MAP.town = real;
      town(seed);
      assert.ok(jamSteps(MAP.route).length > 0, (real || 'town') + ' ' + seed + ': no place for a queue on the route');
      jamInit('exam', MAP.route);
      if (JAM.step) planned++;
    }
    assert.ok(planned >= drives * 0.3 && planned <= drives * 0.7, `${real || 'town'}: ${planned} of ${drives}`);
  }
  MAP.town = null;
});

test('planning the queue never draws from the shared random source, so towns, routes and other events stay the same', () => {
  town(3);
  let draws = 0;
  const base = mulberry32(1);
  setRng(() => {
    draws++;
    return base();
  });
  for (let k = 0; k < 20; k++) jamInit('exam', MAP.route);
  assert.equal(draws, 0);
  setRng(mulberry32(1));
});

test('when the player leaves the route, the queue drives off at once', () => {
  const { n, c } = junction('prio');
  startBefore(c);
  JAM.on = stageJam(n, c, mulberry32(4));
  JAM.on.step = { node: n.id };
  const head = JAM.on.head;
  EX.plan = [];
  Object.assign(P, { x: P.x + 500, z: P.z + 500 });
  updatePlayerNav(P);
  jamStep(DT, P, EX.plan, 'exam');
  assert.equal(JAM.on, null);
  assert.ok(head.jamHold.until <= TR.time);
});

test('no car of a queue comes into being where the learner could see it', () => {
  let staged = 0;
  const seen = [];
  for (const seed of SEEDS.slice(0, 3)) {
    exam(seed);
    allConns((n, mid, c) => {
      if (!jamFits(n, mid, c)) return;
      const before = c.inIdx === 0 ? mid.na : mid.nb;
      for (const c0 of before.conns || []) {
        if (c0.bike || c0.out !== mid || c0.outIdx !== c.inIdx) continue;
        const lane = c0.in.lane[c0.inIdx];
        for (let s = lane.len - 5; s > 0; s -= 10) {
          const q = lane.at(s);
          playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 0);
          updatePlayerNav(P);
          JAM.on = null;
          JAM.step = { node: n.id, out: c.out.id };
          const on = jamStep(DT, P, [{ node: before.id, out: mid.id }, JAM.step], 'exam');
          if (!on) continue;
          staged++;
          for (const v of on.cars)
            if (!unseen(P, v.x, v.z))
              seen.push(`${c.id} from ${c0.id}: ${Math.round(hyp(v.x - P.x, v.z - P.z))} m away`);
          TR.veh.length = 0;
        }
      }
    });
  }
  assert.ok(staged > 50, `only ${staged} queues`);
  assert.deepEqual(seen, []);
});

function freeApproach() {
  for (const seed of SEEDS) {
    exam(seed);
    let hit = null;
    allConns((m, mid, c) => {
      if (hit || !jamFits(m, mid, c)) return;
      const n = c.inIdx === 0 ? mid.na : mid.nb;
      for (const c0 of n.conns || [])
        if (!hit && !c0.bike && c0.out === mid && c0.outIdx === c.inIdx && c0.in.lane[c0.inIdx].len > 40) {
          startBefore(c0);
          if (P.apNode === n) {
            EX.plan = [{ node: n.id, out: mid.id }];
            JAM.triedNode = null;
            JAM.lastT = -1e9;
            JAM.rng = () => 0;
            const on = jamStep(DT, P, EX.plan, 'free');
            if (on) hit = { n, m, on };
            else TR.veh.length = 0;
          }
        }
    });
    if (hit) return hit;
  }
  return null;
}

test('in free driving a queue is placed one junction further on, out of sight, and at most once in 150 s', () => {
  const hit = freeApproach();
  assert.ok(hit, 'no free-driving approach got a queue');
  assert.equal(hit.on.node, hit.m);
  assert.equal(EX.plan.length, 2, 'the examiner does not announce the way through the queue junction');
  JAM.on = null;
  JAM.lastT = TR.time;
  TR.veh.length = 0;
  EX.plan.length = 1;
  JAM.triedNode = null;
  assert.equal(jamStep(DT, P, EX.plan, 'free'), null, 'a second queue within 150 s');
  TR.time += 151;
  JAM.triedNode = null;
  assert.ok(jamStep(DT, P, EX.plan, 'free'), 'no queue after 150 s');
});
