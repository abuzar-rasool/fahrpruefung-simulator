'use strict';
// AI traffic at junctions (js/traffic.js mustWait): red lights, stop signs, right of way.
const test = require('node:test');
const assert = require('node:assert/strict');
const { town } = require('../helpers/sim');

const DT = 1 / 60;
const car = (o) => Object.assign({ id: 1, type: 'car', v: 5, waitT: 0, stopped: false, stopT: 0, aggr: false, tookPrio: false, len: 4.3 }, o);

// A town that has a junction of this type, plus a pair of crossing car paths there (a must give way to b)
function junction(type) {
  for (const seed of [1, 2, 3, 7, 11, 23, 42, 99]) {
    const sim = town(seed);
    sim.run(`const P0 = { len: 4.3, wid: 1.8, isPlayer: true, navEv: [], x: -9999, z: -9999, h: 0, v: 0 }; trafficInit(P0); TR.veh.length = 0; TR.player = null;`);
    const found = sim.run(`(() => { for (const n of MAP.nodeList) if (n.type === '${type}' && !n.stop.length) {
      const cs = Object.values(n.connMap || {}).flat().filter((c) => !c.bike && c.turn === 'straight');
      for (const a of cs) for (const b of cs) if (a.in !== b.in && n.cr[a.id + '|' + b.id] && yieldsTo(a, b)) return { n, a, b };
    } return null; })()`);
    if (found) return { sim, ...found };
  }
  throw new Error('no ' + type + ' junction found');
}

test('right before left: an AI car waits for a car coming from the right, and the other one goes', () => {
  const { sim, n, a, b } = junction('rvl'), mustWait = sim.run('mustWait');
  const other = car({ id: 2, apNode: n, apConn: b, apDist: 10, v: 8, jn: null, conn: null });
  sim.run('TR.veh').push(other);
  assert.equal(mustWait(car({ id: 1 }), n, a, 10, DT), 2, 'the car with b on its right must wait');
  sim.run('TR.veh').length = 0;
  const first = car({ id: 3, apNode: n, apConn: a, apDist: 10, v: 8, jn: null, conn: null });
  sim.run('TR.veh').push(first);
  assert.equal(mustWait(car({ id: 4 }), n, b, 10, DT), 0, 'the car coming from the right goes');
});

test('right before left: a far-away car does not make anyone wait', () => {
  const { sim, n, a, b } = junction('rvl'), mustWait = sim.run('mustWait');
  sim.run('TR.veh').push(car({ id: 2, apNode: n, apConn: b, apDist: 120, v: 8, jn: null, conn: null }));
  assert.equal(mustWait(car({ id: 1 }), n, a, 10, DT), 0);
});

test('traffic light: a car waits at red and goes at green', () => {
  const sim = town(7);
  sim.run(`const P0 = { len: 4.3, wid: 1.8, isPlayer: true, navEv: [], x: -9999, z: -9999, h: 0, v: 0 }; trafficInit(P0); TR.veh.length = 0; TR.player = null;`);
  const a = sim.run(`MAP.nodeList.filter((n) => n.type === 'light').flatMap((n) => Object.values(n.connMap).flat()).find((c) => !c.bike && c.turn === 'straight')`), n = a.node;
  const mustWait = sim.run('mustWait'), sig = sim.run('sigState');
  let red = null, green = null;
  for (let t = 0; t < 120 && (red === null || green === null); t += 0.25) { const s = sig(n, a.in.id, t, a.turn); if (s === 'r' && red === null) red = t; if (s === 'g' && green === null) green = t; }
  sim.run(`TR.time = ${red}`); assert.equal(mustWait(car({}), n, a, 20, DT), 1, 'red: wait');
  sim.run(`TR.time = ${green}`); assert.equal(mustWait(car({}), n, a, 20, DT), 0, 'green: go');
});

test('stop sign: a car must stand still at the line for a moment before it may go', () => {
  for (const seed of [1, 2, 3, 7, 11, 23, 42, 99]) {
    const sim = town(seed);
    sim.run(`const P0 = { len: 4.3, wid: 1.8, isPlayer: true, navEv: [], x: -9999, z: -9999, h: 0, v: 0 }; trafficInit(P0); TR.veh.length = 0; TR.player = null;`);
    const c = sim.run(`(() => { for (const n of MAP.nodeList) for (const id of n.stop) { const c = (n.connMap[id] || []).find((c) => !c.bike); if (c) return c; } return null; })()`);
    if (!c) continue;
    const mustWait = sim.run('mustWait'), v = car({ v: 0 });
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
