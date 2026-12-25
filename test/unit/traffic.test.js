import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, yieldsTo, sigState } from '../../js/core/map.js';
import {
  TR,
  bendSpeed,
  mkVeh,
  mustWait,
  navInfo,
  placeOnLane,
  sirenAlongside,
  spawnRoadBike,
  spawnSiren,
  stepVeh,
  trafficInit,
  trafficStep,
  unseen,
  updatePlayerNav,
} from '../../js/sim/traffic.js';
import { closuresOf } from '../../js/core/closures.js';
import { hyp } from '../../js/core/util.js';
import { P, playerReset } from '../../js/sim/player.js';
import { emptyTraffic, town } from '../helpers/game.js';
import { useCity } from '../helpers/fingerprint.js';

const DT = 1 / 60;
const SEEDS = [1, 2, 3, 7, 11, 23, 42, 99];
const car = (o) =>
  Object.assign(
    { id: 1, type: 'car', v: 5, waitT: 0, stopped: false, stopT: 0, aggr: false, tookPrio: false, len: 4.3 },
    o,
  );
const coming = (n, c, apDist, v) => car({ id: 2, apNode: n, apConn: c, apDist, v, jn: null, conn: null });

function rvlJunction() {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    for (const n of MAP.nodeList)
      if (n.type === 'rvl' && !n.stop.length) {
        const cs = Object.values(n.connMap || {})
          .flat()
          .filter((c) => !c.bike && c.turn === 'straight');
        for (const a of cs)
          for (const b of cs) if (a.in !== b.in && n.cr[a.id + '|' + b.id] && yieldsTo(a, b)) return { n, a, b };
      }
  }
  throw new Error('no right-before-left junction found');
}

test('right before left: an AI car waits for a car coming from the right, and the other one goes', () => {
  const { n, a, b } = rvlJunction();
  TR.veh.push(coming(n, b, 10, 8));
  assert.equal(mustWait(car({ id: 1 }), n, a, 10, DT), 2, 'the car with b on its right must wait');
  TR.veh.length = 0;
  TR.veh.push(coming(n, a, 10, 8));
  assert.equal(mustWait(car({ id: 4 }), n, b, 10, DT), 0, 'the car coming from the right goes');
});

test('right before left: a far-away car does not make anyone wait', () => {
  const { n, a, b } = rvlJunction();
  TR.veh.push(coming(n, b, 120, 8));
  assert.equal(mustWait(car({ id: 1 }), n, a, 10, DT), 0);
});

test('the demo car waits for a car that is still slow but just speeding up', () => {
  const { n, a, b } = rvlJunction();
  for (const [acc, answer] of [
    [0, 0],
    [1.7, 2],
  ]) {
    TR.veh = [Object.assign(coming(n, b, 27, 3), { acc })];
    assert.equal(mustWait(car({ isGhost: true, v: 6 }), n, a, 9, DT), answer, `${acc} m/s² faster`);
  }
  TR.veh = [];
});

test('traffic light: a car waits at red and goes at green', () => {
  emptyTraffic(7);
  const a = MAP.nodeList
    .filter((n) => n.type === 'light')
    .flatMap((n) => Object.values(n.connMap).flat())
    .find((c) => !c.bike && c.turn === 'straight');
  const n = a.node;
  let red = null;
  let green = null;
  for (let t = 0; t < 120 && (red === null || green === null); t += 0.25) {
    const s = sigState(n, a.in.id, t, a.turn);
    if (s === 'r' && red === null) red = t;
    if (s === 'g' && green === null) green = t;
  }
  TR.time = red;
  assert.equal(mustWait(car({}), n, a, 20, DT), 1, 'red: wait');
  TR.time = green;
  assert.equal(mustWait(car({}), n, a, 20, DT), 0, 'green: go');
});

test('stop sign: a car must stand still at the line for a moment before it may go', () => {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    let c = null;
    for (const n of MAP.nodeList) for (const id of n.stop) c = c || (n.connMap[id] || []).find((x) => !x.bike);
    if (!c) continue;
    const v = car({ v: 0 });
    assert.equal(mustWait(v, c.node, c, 1.5, DT), 1, 'just arrived: must stop first');
    for (let i = 0; i < 30; i++) mustWait(v, c.node, c, 1.5, DT);
    assert.equal(v.stopped, false, 'half a second is too short');
    for (let i = 0; i < 30; i++) mustWait(v, c.node, c, 1.5, DT);
    assert.equal(v.stopped, true, 'one second is enough');
    const rolling = car({ v: 1 });
    for (let i = 0; i < 120; i++) mustWait(rolling, c.node, c, 1.5, DT);
    assert.equal(rolling.stopped, false, 'rolling through never counts as a stop');
    return;
  }
  throw new Error('no stop sign found');
});

const sameExit = (a, b) => a.out === b.out && a.outIdx === b.outIdx;
function sideRoadCrossing(fits = () => true) {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    for (const n of MAP.nodeList) {
      if (n.type !== 'prio') continue;
      for (const pc of Object.values(n.connMap).flat()) {
        if (pc.bike || n.prio.includes(pc.in.id) || n.stop.includes(pc.in.id)) continue;
        const c = Object.values(n.connMap)
          .flat()
          .find(
            (x) => !x.bike && n.prio.includes(x.in.id) && n.cr[x.id + '|' + pc.id] && yieldsTo(pc, x) && fits(x, pc),
          );
        if (c && n.cr[c.id + '|' + pc.id][0] > 2) return { n, c, pc, r: n.cr[c.id + '|' + pc.id] };
      }
    }
  }
  throw new Error('no side road crossing a priority road found');
}
function learner(n, pc, front, v) {
  const s = front - 2.15;
  const { x, z } = pc.poly.at(s);
  return { isPlayer: true, jn: n, conn: pc, s, x, z, h: pc.poly.heading(s), v, acc: 0, len: 4.3, wid: 1.8 };
}

test('priority road: a learner who edged past the line but stands short of the lane does not stop the car', () => {
  const { n, c, pc, r } = sideRoadCrossing();
  TR.player = learner(n, pc, r[0] - 0.5, 0);
  assert.equal(mustWait(car({}), n, c, 20, DT), 0, 'no reason to stop: the learner is not in the way');
});

test('priority road: the car still waits when the learner is in its lane or driving into it', () => {
  const { n, c, pc, r } = sideRoadCrossing();
  TR.player = learner(n, pc, r[0] + 2, 0);
  assert.equal(mustWait(car({}), n, c, 20, DT), 2, 'learner stands in the lane');
  TR.player = learner(n, pc, r[0] - 1, 3);
  assert.equal(mustWait(car({}), n, c, 20, DT), 2, 'learner is driving into the lane');
});

test('priority road: a learner who rolls up to turn into the same street does not stop the car', () => {
  const { n, c, pc, r } = sideRoadCrossing(sameExit);
  const inJunction = (front, v) => Object.assign(learner(n, pc, front, v), { jx: { node: n } });
  TR.player = inJunction(r[0] - 0.5, 0);
  assert.equal(mustWait(car({}), n, c, 20, DT), 0, 'the learner waits short of the lane');
  TR.player = inJunction(r[0] + 0.5, 0);
  assert.notEqual(mustWait(car({}), n, c, 20, DT), 0, 'the learner stands in the lane');
});

test('traffic never drives into a closed road or makes a banned turn', () => {
  for (const seed of [2, 8]) {
    town(seed);
    assert.ok(closuresOf(MAP).list.length > 3);
    playerReset(-9999, -9999, 0, 0);
    TR.density = 1.6;
    trafficInit(P);
    TR.player = null;
    const banned = new Set();
    let turns = 0;
    for (let i = 0; i < 60 * 150; i++) {
      trafficStep(DT);
      for (const v of TR.veh)
        if (v.conn && !v.isGhost) {
          turns++;
          if (v.conn.closed) banned.add(v.conn.id);
        }
    }
    TR.density = 1;
    assert.ok(turns > 1000, 'traffic moved through junctions');
    assert.deepEqual([...banned], [], 'town ' + seed);
  }
});

function learnerTurnsAcrossSideRoad() {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    for (const n of MAP.nodeList) {
      if (n.type !== 'prio' || n.stop.length) continue;
      const all = Object.values(n.connMap).flat();
      for (const pc of all) {
        if (pc.bike || pc.turn === 'straight' || !n.prio.includes(pc.in.id) || !pc.out.sw) continue;
        const c = all.find(
          (x) =>
            !x.bike &&
            x.out !== pc.out &&
            !n.prio.includes(x.in.id) &&
            yieldsTo(x, pc) &&
            n.cr[pc.id + '|' + x.id] &&
            x.in.lane[x.inIdx].len > 30,
        );
        if (c) return { n, c, pc };
      }
    }
  }
  throw new Error('no priority-road turn across a side road found');
}
const standingLearner = (n, pc) => ({
  isPlayer: true,
  apNode: n,
  apConn: pc,
  apDist: 0.5,
  jn: null,
  conn: null,
  v: 0,
  waitT: 3,
  acc: 0,
  len: 4.3,
  wid: 1.8,
  x: 1e5,
  z: 1e5,
  h: 0,
});
const pedCrossing = (e, state) => ({ turnCross: true, e, state, x: 1e5, z: 1e5 });

test('priority road: a car on the side road does not go first while the learner waits for pedestrians', () => {
  const { n, c, pc } = learnerTurnsAcrossSideRoad();
  TR.player = standingLearner(n, pc);
  TR.time = 100;
  TR.peds = [pedCrossing(pc.out, 'cross')];
  const v = car({ v: 0, waitT: 10 });
  assert.equal(mustWait(v, n, c, 0.5, DT), 2, 'the learner waits for pedestrians as the law says: keep waiting');
  assert.equal(v.tookPrio, false);
  TR.peds = [];
  TR.time = 101;
  assert.equal(mustWait(v, n, c, 0.5, DT), 2, 'the pedestrians just left: the learner may start now');
  TR.time = 104;
  assert.equal(mustWait(v, n, c, 0.5, DT), 0, 'the learner still stands with nothing to wait for: the car goes');
  assert.equal(v.tookPrio, true);
});

test('priority road: a pedestrian wait from an earlier drive does not hold the cars in the next one', () => {
  const { n, c, pc } = learnerTurnsAcrossSideRoad();
  TR.player = Object.assign(standingLearner(n, pc), { heldAt: 500 });
  TR.peds = [];
  TR.time = 10;
  assert.equal(mustWait(car({ v: 0, waitT: 10 }), n, c, 0.5, DT), 0);
});

function learnerTurnsLeftAcrossOncoming() {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    for (const n of MAP.nodeList) {
      if (n.type !== 'prio' || n.stop.length) continue;
      const all = Object.values(n.connMap).flat();
      for (const pc of all) {
        if (pc.bike || pc.turn !== 'left' || !n.prio.includes(pc.in.id)) continue;
        const oc = all.find((x) => !x.bike && x.in !== pc.in && n.prio.includes(x.in.id) && yieldsTo(pc, x));
        const c = all.find((x) => !x.bike && !n.prio.includes(x.in.id) && yieldsTo(x, pc) && n.cr[pc.id + '|' + x.id]);
        if (oc && c) return { n, c, pc, oc };
      }
    }
  }
  throw new Error('no left turn off a priority road with oncoming traffic found');
}

test('priority road: a car on the side road does not go first while the learner waits for oncoming cars', () => {
  const { n, c, pc, oc } = learnerTurnsLeftAcrossOncoming();
  TR.peds = [];
  TR.time = 400;
  TR.player = standingLearner(n, pc);
  TR.veh = [coming(n, oc, 30, 12)];
  const v = car({ id: 5, v: 0, waitT: 10 });
  assert.equal(mustWait(v, n, c, 0.5, DT), 2, 'the learner must let the oncoming car pass first: keep waiting');
  assert.equal(v.tookPrio, false);
  TR.veh = [];
  TR.time = 401;
  assert.equal(mustWait(v, n, c, 0.5, DT), 2, 'the oncoming car just passed: the learner may start now');
  TR.time = 404;
  assert.equal(mustWait(v, n, c, 0.5, DT), 0, 'the oncoming car is gone and the learner still stands: the car goes');
  TR.player = null;
});

test('priority road: a car on the side road does not go first when the learner starts to move', () => {
  const { n, c, pc } = learnerTurnsAcrossSideRoad();
  TR.player = Object.assign(standingLearner(n, pc), { acc: 1 });
  TR.peds = [];
  TR.time = 200;
  assert.equal(mustWait(car({ v: 0, waitT: 10 }), n, c, 0.5, DT), 2);
});

test('priority road: a car that went first stops again when the learner starts after all', () => {
  const { n, c, pc } = learnerTurnsAcrossSideRoad();
  TR.peds = [];
  TR.time = 300;
  const v = mkVeh('car');
  const lane = c.in.lane[c.inIdx];
  placeOnLane(v, c.in, c.inIdx, lane.len - 3);
  Object.assign(v, { next: c, commit: true, tookPrio: true, wentFirst: true, v: 2.5, aggr: false, v0f: 1 });
  TR.veh = [v];
  TR.player = Object.assign(standingLearner(n, pc), { v: 1.5, acc: 1, waitT: 0 });
  const r = n.cr[pc.id + '|' + c.id];
  for (let i = 0; i < 60 * 4; i++) {
    navInfo(v);
    stepVeh(v, DT);
  }
  const reached = v.conn === c ? v.s + v.len / 2 : 0;
  assert.ok(
    reached < r[0],
    `the car drove ${reached.toFixed(1)} m into the junction, the learner's path starts at ${r[0]}`,
  );
  assert.ok(v.v < 0.3, 'the car stands and lets the learner go');
  TR.veh = [];
  TR.player = null;
});

test('the cyclist on a cycle street comes from a place that the learner cannot see', () => {
  emptyTraffic(7);
  const street = MAP.edgeList.find((e) => e.bikeStreet);
  let came = 0;
  for (const { in: e, inIdx, out, outIdx } of [street.na, street.nb].flatMap((n) => n.conns)) {
    if (out !== street || !e.lane[inIdx]) continue;
    for (let s = 5; s < e.lane[inIdx].len; s += 5) {
      const q = e.lane[inIdx].at(s);
      playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 8);
      updatePlayerNav(P);
      TR.veh = [];
      const rider = spawnRoadBike(P, street, outIdx);
      if (!rider) continue;
      came++;
      assert.ok(unseen(P, rider.x, rider.z), `${Math.round(hyp(rider.x - P.x, rider.z - P.z))} m away`);
    }
  }
  assert.ok(came > 10, `${came} times`);
});

function landRoad() {
  emptyTraffic(7);
  const e = MAP.edgeList.find((x) => x.kind === 'land' && !x.oneway && !x.narrow && x.rail == null && x.len > 300);
  if (!e) throw new Error('no Landstraße found');
  return e;
}
function learnerOnLane(e, s, v) {
  const lane = e.lane[0];
  const p = lane.at(s);
  return {
    isPlayer: true,
    e,
    dir: 0,
    es: e.trimA + s,
    jx: null,
    jn: null,
    apNode: null,
    apConn: null,
    apDist: lane.len - s,
    x: p.x,
    z: p.z,
    h: Math.atan2(p.dz, p.dx),
    v,
    len: 4.3,
    wid: 1.8,
    acc: 0,
  };
}
function sirenOn(e, s, v) {
  const w = mkVeh('car');
  Object.assign(w, { siren: true, aggr: false, len: 4.7, wid: 1.85, v0f: 1, T: 0.9 });
  placeOnLane(w, e, 0, s);
  w.v = v;
  w.lo = e.lw;
  TR.veh = [w];
  return w;
}

test('an emergency vehicle comes only when nobody drives between it and the learner', () => {
  const e = landRoad();
  const learner = learnerOnLane(e, 200, 20);
  const comesWith = (other) => {
    TR.veh = other ? [other] : [];
    return !!spawnSiren(learner);
  };
  const on = (idx, s) => {
    const w = mkVeh('car');
    placeOnLane(w, e, idx, s);
    return w;
  };
  assert.ok(comesWith(null));
  assert.ok(!comesWith(on(0, 150)), 'a car behind the learner');
  assert.ok(!comesWith(on(0, 72)), 'a car where it starts');
  assert.ok(comesWith(on(0, 240)), 'a car ahead of the learner');
  assert.ok(comesWith(on(1, e.lane[1].len - 150)), 'a car that comes the other way');
  Object.assign(TR, { veh: [], siren: null });
});

test('an emergency vehicle that cannot finish passing before the junction drops back and never steers into the learner', () => {
  const e = landRoad();
  const lane = e.lane[0];
  let ps = lane.len - 60;
  const w = sirenOn(e, ps, 10);
  let touched = 0;
  let pv;
  for (let i = 0; i < 60 * 12 && ps < lane.len - 3; i++) {
    pv = Math.max(w.v + 0.3, 6);
    TR.player = learnerOnLane(e, ps, pv);
    navInfo(w);
    stepVeh(w, DT);
    if (w.dead) break;
    const P = TR.player;
    const h = Math.atan2(Math.sin(w.h), Math.cos(w.h));
    const along = (P.x - w.x) * Math.cos(h) + (P.z - w.z) * Math.sin(h);
    const side = Math.abs(-(P.x - w.x) * Math.sin(h) + (P.z - w.z) * Math.cos(h));
    if (Math.abs(along) < (w.len + P.len) / 2 && side < (w.wid + P.wid) / 2 + 0.2) touched++;
    ps += pv * DT;
  }
  assert.equal(touched, 0, 'the emergency vehicle came within reach of the learner');
  assert.ok(w.lo < 0.5, 'still in the oncoming lane at the junction: ' + w.lo.toFixed(2));
  TR.veh = [];
  TR.player = null;
});

test('an emergency vehicle beside the learner is behind them before a junction where both have to brake', () => {
  const e = landRoad();
  const lane = e.lane[0];
  for (const metres of [90, 120, 150])
    for (const ahead of [-3, 0, 3]) {
      const name = `${metres} m before the junction, ${ahead} m ahead of the learner`;
      let ps = lane.len - metres;
      let pv = 22;
      const w = sirenOn(e, ps + ahead, 24.5);
      w.outT = 12;
      while (ps < lane.len) {
        TR.player = learnerOnLane(e, ps, pv);
        navInfo(w);
        stepVeh(w, DT);
        assert.ok(!w.conn, `${name}: it drives into the junction beside the learner`);
        pv = Math.min(pv, Math.sqrt(11 * 11 + 2 * 2 * (lane.len - ps)));
        ps += pv * DT;
      }
      assert.ok(w.lo < 0.5, `${name}: still in the oncoming lane, ${w.lo.toFixed(2)}`);
      assert.ok(w.s < ps - 5, `${name}: not behind the learner`);
    }
  TR.veh = [];
  TR.player = null;
});

test('an emergency vehicle standing next to the learner does not slide or turn on the spot', () => {
  const e = landRoad();
  const s = e.lane[0].len - 40;
  const w = sirenOn(e, s, 0);
  TR.player = learnerOnLane(e, s, 0);
  navInfo(w);
  stepVeh(w, DT);
  const h0 = w.h;
  const lo0 = w.lo;
  assert.ok(sirenAlongside(w, TR.player));
  for (let i = 0; i < 60 * 3; i++) {
    TR.player = learnerOnLane(e, s, 0);
    TR.player.jx = { node: e.nb };
    navInfo(w);
    stepVeh(w, DT);
  }
  assert.equal(w.lo, lo0, 'slid sideways while standing');
  assert.ok(Math.abs(w.h - h0) < 0.01, 'turned on the spot');
  TR.veh = [];
  TR.player = null;
});

test('an emergency vehicle that meets an oncoming car while it passes keeps clear of the learner', () => {
  emptyTraffic(5);
  const roads = MAP.edgeList.filter((x) => x.kind === 'land' && !x.oneway && !x.narrow && x.rail == null);
  const e = roads.toSorted((a, b) => b.len - a.len)[0];
  const COMES_IN_AT = 285;
  const room = (w, o) => {
    const h = w.h - (w.loH || 0);
    const along = Math.abs((o.x - w.x) * Math.cos(h) + (o.z - w.z) * Math.sin(h)) - (w.len + o.len) / 2;
    const beside = Math.abs((o.z - w.z) * Math.cos(h) - (o.x - w.x) * Math.sin(h)) - (w.wid + o.wid) / 2;
    return Math.max(along, beside);
  };
  for (const speed of [8, 11, 14])
    for (const behind of [40, 32, 25, 18, 12]) {
      const name = `learner at ${speed} m/s, ${behind} m ahead when the other car came`;
      let ps = 90;
      const w = sirenOn(e, ps - 45, 20);
      const other = mkVeh('car');
      let near = Infinity;
      for (let t = 0; t < 14 && !w.dead; t += DT) {
        TR.player = learnerOnLane(e, ps, speed);
        if (ps - w.s < behind && TR.veh.length === 1) {
          placeOnLane(other, e, 1, e.lane[1].len - w.s - COMES_IN_AT);
          Object.assign(other, { v: 24, v0f: 0.9, aggr: false });
          TR.veh.push(other);
        }
        for (const v of TR.veh) {
          navInfo(v);
          stepVeh(v, DT);
        }
        ps += speed * DT;
        TR.time += DT;
        near = Math.min(near, ...[TR.player, ...TR.veh].filter((v) => v !== w).map((v) => room(w, v)));
      }
      assert.equal(TR.veh.length, 2, `${name}: it came`);
      assert.ok(near > 1, `${name}: ${near.toFixed(1)} m of room`);
    }
  TR.veh = [];
  TR.player = null;
});

test('an emergency vehicle pulls back in only with half the speedometer in metres ahead of the learner', () => {
  const e = landRoad();
  const lane = e.lane[0];
  let ps = 40;
  const w = sirenOn(e, 10, 20);
  w.lo = 0;
  let wasOut = false;
  let gapAtPullIn = null;
  for (let i = 0; i < 60 * 25 && ps < lane.len - 10 && gapAtPullIn == null; i++) {
    TR.player = learnerOnLane(e, ps, 14);
    navInfo(w);
    const lo = w.lo;
    stepVeh(w, DT);
    if (w.lo > e.lw - 0.05) wasOut = true;
    if (wasOut && w.lo < lo) gapAtPullIn = w.s - ps - (w.len + 4.3) / 2;
    ps += 14 * DT;
  }
  assert.ok(gapAtPullIn != null, 'the emergency vehicle never passed');
  assert.ok(gapAtPullIn >= 1.8 * 14, 'pulled in ' + gapAtPullIn.toFixed(1) + ' m ahead of the learner');
  TR.veh = [];
  TR.player = null;
});

let leftTurn = null;
function leftTurnAtLight() {
  if (leftTurn) return leftTurn;
  for (const seed of [4, 1]) {
    useCity(seed);
    TR.veh.length = 0;
    TR.player = null;
    for (const n of MAP.nodeList) {
      if (n.type !== 'light' || n.arrows) continue;
      const all = Object.values(n.connMap).flat();
      for (const c of all) {
        if (c.bike || c.turn !== 'left') continue;
        const o = all.find((x) => !x.bike && x.turn === 'straight' && yieldsTo(c, x));
        if (!o) continue;
        const across = all.find((x) => !x.bike && n.groups[0].includes(x.in.id) !== n.groups[0].includes(c.in.id));
        let amber = null;
        let green = null;
        for (let t = 0; t < 120; t += 0.25) {
          const st = sigState(n, c.in.id, t, 'left');
          if (st === 'y' && amber == null) amber = t + 0.5;
          if (st === 'g' && green == null) green = t + 0.5;
        }
        let amberEnd = amber;
        while (sigState(n, c.in.id, amberEnd, 'left') === 'y') amberEnd += 0.05;
        leftTurn = { n, c, o, across, amber, amberEnd, green };
        return leftTurn;
      }
    }
  }
  throw new Error('no left turn at a light found');
}

test('traffic light: a car waiting to turn left clears the junction on amber once the oncoming cars stop', () => {
  const { n, c, o, amber, green } = leftTurnAtLight();
  TR.player = null;
  TR.peds = [];
  const waiting = () => car({ v: 0, waiting: true, waitT: 8 });
  TR.veh = [coming(n, o, 40, 12)];
  TR.time = green;
  assert.equal(mustWait(waiting(), n, c, 0.5, DT), 2, 'green: wait for the oncoming car');
  TR.time = amber;
  assert.equal(mustWait(waiting(), n, c, 0.5, DT), 0, 'amber: the oncoming car stops, the turn is cleared');
  TR.veh = [coming(n, o, 12, 12)];
  assert.equal(mustWait(waiting(), n, c, 0.5, DT), 2, 'amber: an oncoming car too close to stop still goes first');
  TR.veh = [coming(n, o, 40, 12)];
  assert.equal(
    mustWait(car({ v: 0, waiting: true, waitT: 0 }), n, c, 0.5, DT),
    1,
    'a car that only waited for red does not go on amber',
  );
  TR.veh = [];
});

test('traffic light: the demo car does not cross the line on amber, but clears the junction once it is past it', () => {
  const { n, c, o, amber } = leftTurnAtLight();
  TR.player = null;
  TR.peds = [];
  TR.veh = [coming(n, o, 40, 12)];
  TR.time = amber;
  const demo = () => car({ v: 0, waiting: true, waitT: 8, isGhost: true });
  assert.equal(mustWait(demo(), n, c, 0.5, DT), 1);
  assert.equal(mustWait(demo(), n, c, -0.5, DT), 0);
  TR.veh = [];
});

test('traffic light: a waiting left-turner does not start on amber when the light turns red before it is through', () => {
  const { n, c, o, amberEnd } = leftTurnAtLight();
  TR.player = null;
  TR.peds = [];
  TR.veh = [coming(n, o, 40, 12)];
  TR.time = amberEnd - 1;
  assert.equal(mustWait(car({ v: 0, waiting: true, waitT: 8 }), n, c, 0.5, DT), 1);
  TR.veh = [];
});

test('traffic light: a waiting left-turner does not clear on amber while the learner comes from the cross road', () => {
  const { n, c, o, across, amber } = leftTurnAtLight();
  TR.peds = [];
  TR.veh = [coming(n, o, 40, 12)];
  TR.time = amber;
  TR.player = Object.assign(standingLearner(n, across), { apDist: 60, v: 12 });
  assert.equal(mustWait(car({ v: 0, waiting: true, waitT: 8 }), n, c, 0.5, DT), 1);
  TR.player = null;
  TR.veh = [];
});

test('a car coming down from a bridge brakes for a learner standing just past the bridge end', () => {
  emptyTraffic(7);
  const e = MAP.edgeList.find(
    (x) => !x.narrow && x.rail == null && !x.bus && x.zebra == null && x.lane[0].len > 160 && !x.levels,
  );
  if (!e) throw new Error('no long street found');
  const ls = 120;
  e.levels = [[0, e.trimA + ls - 6, 1]];
  try {
    const w = mkVeh('car');
    Object.assign(w, { aggr: false, len: 4.5, wid: 1.8, v0f: 1, T: 1.3 });
    placeOnLane(w, e, 0, ls - 45);
    w.v = 12.5;
    assert.equal(w.lv, 1, 'the car starts on the bridge');
    TR.veh = [w];
    TR.player = Object.assign(learnerOnLane(e, ls, 0), { lv: 0 });
    let least = 1e9;
    for (let i = 0; i < 60 * 8; i++) {
      navInfo(w);
      stepVeh(w, DT);
      least = Math.min(least, ls - w.s - (w.len + 4.3) / 2);
    }
    assert.ok(least > 1, 'the car came within ' + least.toFixed(1) + ' m of the learner');
  } finally {
    delete e.levels;
    TR.veh = [];
    TR.player = null;
  }
});

test('Hartmannstraße traffic slows before the tight bend beyond the short connector', () => {
  useCity(7);
  const c = MAP.nodes.Q2621.connMap.q2142.find((q) => !q.bike && q.out.id === 'q2141');
  assert.ok(c.poly.len < 1);
  assert.ok(bendSpeed(c) > 1 && bendSpeed(c) < 3.6);
  assert.equal(bendSpeed({ ...c, node: { type: 'light' } }), Infinity);
});
