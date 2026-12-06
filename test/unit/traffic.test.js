import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, yieldsTo, sigState } from '../../js/core/map.js';
import { TR, mustWait, trafficInit, trafficStep } from '../../js/sim/traffic.js';
import { closuresOf } from '../../js/core/closures.js';
import { P, playerReset } from '../../js/sim/player.js';
import { emptyTraffic, town } from '../helpers/game.js';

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
    for (let i = 0; i < 60; i++) mustWait(v, c.node, c, 1.5, DT);
    assert.equal(v.stopped, true);
    const rolling = car({ v: 6 });
    for (let i = 0; i < 120; i++) mustWait(rolling, c.node, c, 10, DT);
    assert.equal(rolling.stopped, false, 'rolling through never counts as a stop');
    return;
  }
  throw new Error('no stop sign found');
});

function sideRoadCrossing() {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    for (const n of MAP.nodeList) {
      if (n.type !== 'prio') continue;
      for (const pc of Object.values(n.connMap).flat()) {
        if (pc.bike || n.prio.includes(pc.in.id) || n.stop.includes(pc.in.id)) continue;
        const c = Object.values(n.connMap)
          .flat()
          .find((x) => !x.bike && n.prio.includes(x.in.id) && n.cr[x.id + '|' + pc.id] && yieldsTo(pc, x));
        if (c && n.cr[c.id + '|' + pc.id][0] > 2) return { n, c, pc, r: n.cr[c.id + '|' + pc.id] };
      }
    }
  }
  throw new Error('no side road crossing a priority road found');
}
const learner = (n, pc, front, v) => ({ isPlayer: true, jn: n, conn: pc, s: front - 2.15, v, len: 4.3, wid: 1.8 });

test('priority road: a learner who edged past the line but stands short of the lane does not stop the car', () => {
  const { n, c, pc, r } = sideRoadCrossing();
  TR.player = learner(n, pc, r[0] - 0.5, 0);
  assert.equal(mustWait(car({}), n, c, 20, DT), 0, 'no reason to stop: the learner is not in the way');
});

test('priority road: the car still waits when the learner is in its lane or driving into it', () => {
  const { n, c, pc, r } = sideRoadCrossing();
  TR.player = learner(n, pc, r[0] + 0.5, 0);
  assert.equal(mustWait(car({}), n, c, 20, DT), 2, 'learner stands in the lane');
  TR.player = learner(n, pc, r[0] - 1, 3);
  assert.equal(mustWait(car({}), n, c, 20, DT), 2, 'learner is driving into the lane');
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
