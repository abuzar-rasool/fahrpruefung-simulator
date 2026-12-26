import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraOn } from '../helpers/camera.js';
import { exam } from '../helpers/game.js';
import { EX, exStep, exLook, mirrorOk } from '../../js/sim/examiner.js';
import { TR, updatePlayerNav, mkVeh, placeOnLane } from '../../js/sim/traffic.js';
import { MAP, sigState } from '../../js/core/map.js';
const dt = 1 / 60;
function reset() {
  exam();
  EX.started = true;
  TR.ab = [];
  TR.peds = [];
  return EX.P;
}
const grade = (code) => EX.faults.find((f) => f.code === code)?.sev;
function pose(e, i, d, v) {
  const P = EX.P;
  const q = e.lane[i].at(e.lane[i].len - P.len / 2 - d);
  Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v, sv: v });
  updatePlayerNav(P);
  exStep(dt);
}
test('STOP needs two stationary ticks at the line and loses credit on retreat', () => {
  for (const [d, v, ok] of [
    [1, 0.2, false],
    [3.9, 0, false],
    [0.8, 0, true],
    [1.5, 0, true],
    [2.4, 0, true],
    [-1, 0, true],
  ]) {
    reset();
    const e = MAP.edges.v21;
    const n = MAP.nodeList.find((n) => n.stop.includes(e.id));
    const i = n.armOf[e.id].inIdx;
    pose(e, i, d, v);
    assert.equal(EX.stopFlag, null);
    pose(e, i, d, v);
    assert.equal(EX.stopFlag === n, ok);
    assert.equal(grade('stopline'), d < 0 ? 2 : undefined);
    pose(e, i, 6, 0);
    assert.equal(EX.stopFlag, null);
  }
});
test('one stop beyond the line at a red light is one mistake, however long the light stays red', () => {
  reset();
  const e = MAP.edges.h02;
  const n = MAP.nodes.K12;
  let red = 0;
  while (sigState(n, e.id, red, 'straight') !== 'r') red += dt;
  for (let stood = 0; stood < 45; stood += dt) {
    TR.time = red + 1;
    pose(e, 0, -1.6, 0);
  }
  assert.deepEqual(
    EX.faults.filter((f) => f.sev > 0).map((f) => f.code),
    ['stopline'],
  );
});
test('waiting beyond the line at a light is a fault only for whoever did not drive over it on green', () => {
  for (const [shown, sev] of [
    ['g', undefined],
    ['y', 1],
    ['r', 1],
  ]) {
    reset();
    const e = MAP.edges.h02;
    const lamp = () => sigState(MAP.nodes.K12, e.id, TR.time, 'straight');
    while (lamp() !== shown) TR.time += dt;
    for (const [d, v] of [
      [0.5, 2],
      [-1.6, 0],
    ])
      pose(e, 0, d, v);
    while (lamp() !== 'r') TR.time += dt;
    for (let j = 0; j < 3; j++) pose(e, 0, -1.6, 0);
    assert.equal(grade('stopline'), sev, `over the line at ${shown}`);
  }
});
test('a car whose bumper is over the line on green may roll on at amber, but not at red', () => {
  for (const [shown, sev] of [
    ['y', undefined],
    ['r', 1],
  ]) {
    reset();
    const e = MAP.edges.h02;
    const lamp = () => sigState(MAP.nodes.K12, e.id, TR.time, 'straight');
    while (lamp() !== 'g') TR.time += dt;
    pose(e, 0, -0.6, 1.5);
    while (lamp() !== shown) TR.time += dt;
    pose(e, 0, -1.4, 0);
    while (lamp() !== 'r') TR.time += dt;
    for (let j = 0; j < 3; j++) pose(e, 0, -1.4, 0);
    assert.equal(grade('stopline'), sev, `front wheels over the line at ${shown}`);
  }
});
test('stopping over the line is no fault for a car that could not stop any more when amber came', () => {
  for (const [bumper, v, sev] of [
    [0.3, 2.2, undefined],
    [9, 4, 1],
  ]) {
    reset();
    const e = MAP.edges.h02;
    const lamp = () => sigState(MAP.nodes.K12, e.id, TR.time, 'straight');
    while (lamp() !== 'g') TR.time += dt;
    while (lamp() !== 'y') TR.time += dt;
    for (const d of [bumper, -0.3, -1.6]) pose(e, 0, d, v);
    while (lamp() !== 'r') TR.time += dt;
    for (let j = 0; j < 3; j++) pose(e, 0, -1.6, 0);
    assert.equal(grade('stopline'), sev, `amber came ${bumper} m before the line`);
  }
});
test('amber at the bumper stays amber when the centre reaches the junction on red', () => {
  for (const [begin, offset, code] of [
    [-180, 6, 'yellow'],
    [-10, 6, null],
    [-10, -2, 'red'],
  ]) {
    reset();
    const e = MAP.edges.h02;
    const n = MAP.nodes.K12;
    let t = 3;
    while (sigState(n, e.id, t, 'straight') !== 'r') t += dt;
    for (let j = begin; j < 16; j++) {
      TR.time = t + j * dt;
      pose(e, 0, -(j + offset) * dt * 13, 13);
    }
    assert.equal(grade('red'), code === 'red' ? 3 : undefined);
    assert.equal(grade('yellow'), code === 'yellow' ? 2 : undefined);
  }
});
test('amber right after setting off on green is no fault, rolling into it is', () => {
  for (const [acc, code] of [
    [2, undefined],
    [0, 2],
  ]) {
    const P = reset();
    const e = MAP.edges.h02;
    const n = MAP.nodes.K12;
    let t = 3;
    while (sigState(n, e.id, t, 'straight') !== 'r') t += dt;
    while (sigState(n, e.id, t, 'straight') !== 'y') t -= dt;
    while (sigState(n, e.id, t, 'straight') === 'y') t -= dt;
    let v = 0.7;
    let d = 0.9;
    for (let j = 0; j < 100; j++) {
      TR.time = t + j * dt;
      P.acc = acc;
      pose(e, 0, d, v);
      v += acc * dt;
      d -= v * dt;
    }
    pose(e, 0, -4, v);
    assert.equal(grade('yellow'), code);
  }
});
test('a car that stands when amber comes may only roll on if it was just setting off', () => {
  for (const [after, code] of [
    [0.2, undefined],
    [1, 2],
  ]) {
    const P = reset();
    const e = MAP.edges.h02;
    const n = MAP.nodes.K12;
    let t = 3;
    while (sigState(n, e.id, t, 'straight') !== 'r') t += dt;
    while (sigState(n, e.id, t, 'straight') !== 'y') t -= dt;
    while (sigState(n, e.id, t, 'straight') === 'y') t -= dt;
    let v = 0;
    let d = 0.5;
    for (let j = 0; j < 130; j++) {
      TR.time = t + j * dt;
      P.acc = j * dt < after ? 0 : 1.8;
      v += P.acc * dt;
      d -= v * dt;
      pose(e, 0, d, v);
    }
    assert.ok(P.jx || d < 0);
    pose(e, 0, -4, v);
    assert.equal(grade('yellow'), code);
  }
});
test('waiting on a green arrow is timed only after the exit clears', () => {
  const P = reset();
  const c = MAP.nodeList.flatMap((n) => n.conns).find((c) => c.node.arrows && c.appr && c.turn === 'left' && !c.bike);
  const n = c.node;
  const e = c.in;
  const q = c.appr.at(c.appr.len - P.len / 2 - 1);
  Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), ind: -1, v: 0, sv: 0 });
  updatePlayerNav(P);
  EX.plan = [{ node: n.id, out: c.out.id }];
  const car = mkVeh('car');
  placeOnLane(car, c.out, c.outIdx, 4);
  car.v = 0;
  TR.veh.push(car);
  while (sigState(n, e.id, TR.time, 'left') !== 'g') TR.time += dt;
  for (let i = 0; i < 230; i++) exStep(dt);
  assert.equal(grade('dawdle'), undefined);
  TR.veh = [];
  for (let i = 0; i < 200; i++) exStep(dt);
  assert.equal(grade('dawdle'), undefined);
  for (let i = 0; i < 15; i++) exStep(dt);
  assert.equal(grade('dawdle'), 1);
});
test('an extra mirror check after movement never erases an earlier valid one', (t) => {
  reset();
  cameraOn();
  t.after(() => cameraOn(false));
  EX.t = 20;
  exLook('mirror');
  assert.equal(mirrorOk(-1, 15), false);
  assert.equal(mirrorOk(-1, 19.81), true);
  EX.t = 26;
  exLook('mirror');
  assert.equal(mirrorOk(-1, 21), true);
});
test('the first roundabout exit needs a fresh signal after entering', () => {
  for (const [entry, after] of [
    [1, 1],
    [0, 1],
    [0, 0],
  ]) {
    const P = reset();
    const n = MAP.nodeList.find((n) => n.type === 'roundabout');
    const c = n.conns.find(
      (c) => !c.bike && (n.arms.indexOf(c.ai) - n.arms.indexOf(c.ao) + n.arms.length) % n.arms.length === 1,
    );
    EX.plan = [{ node: n.id, out: c.out.id }];
    const jx = { node: n, inEdge: c.in };
    P.jx = jx;
    P.ind = entry;
    P.navEv.push({ type: 'enter', node: n, inEdge: c.in, jx });
    exStep(dt);
    P.ind = after;
    exStep(dt);
    P.jx = null;
    P.navEv.push({ type: 'exit', node: n, inEdge: c.in, outEdge: c.out, jx });
    exStep(dt);
    assert.equal(grade('rbind'), entry ? 1 : undefined);
    assert.equal(grade('rbexit'), !entry && after ? undefined : 1);
  }
});
test('emergency braking waits for room at about thirty and missing the command is serious', () => {
  for (const [k, blocked, ready] of [
    [20, false, false],
    [29, false, true],
    [29, true, false],
    [35, false, false],
  ]) {
    const P = reset();
    pose(MAP.edges[MAP.role.gb], 0, 55, 0);
    P.apDist = 55;
    P.v = P.sv = k / 3.6;
    EX.task = { type: 'gb', st: 1, t: -10 };
    if (blocked) TR.veh.push({ ...mkVeh('car'), h: P.h, x: P.x + 15 * Math.cos(P.h), z: P.z + 15 * Math.sin(P.h) });
    exStep(dt);
    assert.equal(EX.task.st === 2, ready);
    if (ready) {
      EX.t += 6.1;
      exStep(dt);
      assert.equal(grade('gb'), 2);
    }
  }
});
test('a late shoulder check on a shallow turn cannot wait until the exit', () => {
  for (const delay of [0.4, 1]) {
    const P = reset();
    const c = MAP.nodeList.flatMap((n) => n.conns).find((c) => !c.bike && c.turn === 'right' && c.node.type === 'prio');
    const node = c.node;
    const jx = { node, inEdge: c.in };
    P.jx = jx;
    P.ind = 1;
    P.h = Math.atan2(
      c.in.lane[c.inIdx].at(c.in.lane[c.inIdx].len).dz,
      c.in.lane[c.inIdx].at(c.in.lane[c.inIdx].len).dx,
    );
    P.navEv.push({ type: 'enter', node, inEdge: c.in, jx });
    exStep(dt);
    P.h = jx.h0 + 0.18;
    exStep(dt);
    EX.t += delay;
    exLook('shR');
    P.jx = null;
    P.navEv.push({ type: 'exit', node, inEdge: c.in, outEdge: c.out, jx });
    exStep(dt);
    assert.equal(grade('sh'), delay > 0.6 ? 1 : undefined);
  }
});
