// AI traffic at junctions (js/sim/traffic.js mustWait): red lights, stop signs, right of way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, yieldsTo, sigState } from '../../js/core/map.js';
import { TR, mustWait } from '../../js/sim/traffic.js';
import { emptyTraffic } from '../helpers/game.js';

const DT = 1 / 60, SEEDS = [1, 2, 3, 7, 11, 23, 42, 99];
const car = (o) => Object.assign({ id: 1, type: 'car', v: 5, waitT: 0, stopped: false, stopT: 0, aggr: false, tookPrio: false, len: 4.3 }, o);
const coming = (n, c, apDist, v) => car({ id: 2, apNode: n, apConn: c, apDist, v, jn: null, conn: null });

// A right-before-left junction with two crossing straight paths where a must give way to b
function rvlJunction() {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    for (const n of MAP.nodeList) if (n.type === 'rvl' && !n.stop.length) {
      const cs = Object.values(n.connMap || {}).flat().filter((c) => !c.bike && c.turn === 'straight');
      for (const a of cs) for (const b of cs) if (a.in !== b.in && n.cr[a.id + '|' + b.id] && yieldsTo(a, b)) return { n, a, b };
    }
  }
  throw new Error('no right-before-left junction found');
}

test('right before left: an AI car waits for a car coming from the right, and the other one goes', () => {
  const { n, a, b } = rvlJunction();
  TR.veh.push(coming(n, b, 10, 8));
  assert.equal(mustWait(car({ id: 1 }), n, a, 10, DT), 2, 'the car with b on its right must wait');
  TR.veh.length = 0; TR.veh.push(coming(n, a, 10, 8));
  assert.equal(mustWait(car({ id: 4 }), n, b, 10, DT), 0, 'the car coming from the right goes');
});

test('right before left: a far-away car does not make anyone wait', () => {
  const { n, a, b } = rvlJunction();
  TR.veh.push(coming(n, b, 120, 8));
  assert.equal(mustWait(car({ id: 1 }), n, a, 10, DT), 0);
});

test('traffic light: a car waits at red and goes at green', () => {
  emptyTraffic(7);
  const a = MAP.nodeList.filter((n) => n.type === 'light').flatMap((n) => Object.values(n.connMap).flat()).find((c) => !c.bike && c.turn === 'straight'), n = a.node;
  let red = null, green = null;
  for (let t = 0; t < 120 && (red === null || green === null); t += 0.25) { const s = sigState(n, a.in.id, t, a.turn); if (s === 'r' && red === null) red = t; if (s === 'g' && green === null) green = t; }
  TR.time = red; assert.equal(mustWait(car({}), n, a, 20, DT), 1, 'red: wait');
  TR.time = green; assert.equal(mustWait(car({}), n, a, 20, DT), 0, 'green: go');
});

test('stop sign: a car must stand still at the line for a moment before it may go', () => {
  for (const seed of SEEDS) {
    emptyTraffic(seed);
    let c = null; for (const n of MAP.nodeList) for (const id of n.stop) c = c || (n.connMap[id] || []).find((x) => !x.bike);
    if (!c) continue;
    const v = car({ v: 0 });
    assert.equal(mustWait(v, c.node, c, 1.5, DT), 1, 'just arrived: must stop first');
    for (let i = 0; i < 60; i++) mustWait(v, c.node, c, 1.5, DT);   // 1 s standing at the line
    assert.equal(v.stopped, true);
    const rolling = car({ v: 6 });
    for (let i = 0; i < 120; i++) mustWait(rolling, c.node, c, 10, DT);
    assert.equal(rolling.stopped, false, 'rolling through never counts as a stop');
    return;
  }
  throw new Error('no stop sign found');
});
