import test from 'node:test';
import assert from 'node:assert/strict';
import { exam } from '../helpers/game.js';
import { EX, exStep, followCheck, secondsToPass } from '../../js/sim/examiner.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';
import { MAP } from '../../js/core/map.js';
const dt = 1 / 60;
function reset() {
  exam();
  EX.started = true;
  TR.ab = [];
  TR.peds = [];
  return EX.P;
}
const grade = (code) => EX.faults.find((f) => f.code === code)?.sev;
function pose(e, i, s, v) {
  const q = e.lane[i].at(s);
  Object.assign(EX.P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: Math.abs(v), sv: v });
  updatePlayerNav(EX.P);
}
test('a cleared car or a stopped learner causes no narrow-road danger', () => {
  for (const [offset, v, result] of [
    [-6, 1, undefined],
    [6, 1, 3],
    [6, 0, undefined],
  ]) {
    const P = reset();
    const e = MAP.edges.v45;
    pose(e, 0, e.narrow.s0 - 1.6 - e.trimA, v);
    const q = e.lane[1].at(e.len - e.trimB - P.es - offset);
    TR.veh.push({ type: 'car', e, idx: 1, v: 5, x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), len: 4.3, wid: 1.8 });
    exStep(dt);
    assert.equal(grade('narrow'), result);
  }
});
test('moving off for a narrow section with a distant oncoming car is fair, right in front of it is not', () => {
  for (const [seconds, result] of [
    [5.5, undefined],
    [3, 2],
  ]) {
    reset();
    const e = MAP.edges.v45;
    pose(e, 0, e.narrow.s0 - 2 - e.trimA, 3.2);
    const v = 5;
    const q = e.lane[1].at(e.len - e.trimB - (e.narrow.s1 + v * seconds + 2.15));
    TR.veh.push({ type: 'car', e, idx: 1, v, x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), len: 4.3, wid: 1.8 });
    EX.look.mirror = EX.t;
    exStep(dt);
    assert.equal(grade('narrow'), result, `${seconds} s before the oncoming car arrives`);
  }
});
test('moving off for a narrow section is fair while the oncoming car stops to let the learner through', () => {
  for (const [letThrough, metres, result] of [
    [false, 24, 2],
    [true, 24, undefined],
    [true, 12, 2],
  ]) {
    reset();
    const e = MAP.edges.v45;
    Object.assign(e.narrow, { letThrough });
    pose(e, 0, e.narrow.s0 - 2 - e.trimA, 1);
    const q = e.lane[1].at(e.len - e.trimB - (e.narrow.s1 + metres));
    TR.veh.push({ type: 'car', e, idx: 1, v: 5, x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), len: 4.3, wid: 1.8 });
    exStep(dt);
    assert.equal(grade('narrow'), result, `lets the learner through: ${letThrough}, ${metres} m away`);
    e.narrow.letThrough = false;
  }
});
test('time to pass a narrow section counts on gentle acceleration', () => {
  assert.equal(secondsToPass(30, 10), 3);
  assert.ok(secondsToPass(12, 0) > 4.5 && secondsToPass(12, 0) < 5.2);
  assert.ok(secondsToPass(12, 3) < 12 / 3);
});
test('bus hazards apply across the same road in either direction as soon as there is time to react', () => {
  for (const i of [0, 1])
    for (const [k, t, result] of [
      [7, 2, undefined],
      [12, 2, 2],
      [21, 2, 3],
      [50, 0.1, undefined],
    ]) {
      reset();
      const e = TR.bus.e;
      Object.assign(TR.bus, { haz: true, boardT: t });
      pose(e, i, i ? e.len - e.trimB - e.bus.s : e.bus.s - e.trimA, k / 3.6);
      exStep(dt);
      assert.equal(grade('bus'), result);
      assert.equal(grade('busok'), k === 7 ? 0 : undefined);
    }
});
test('cyclist clearance applies alongside while gaining forward', () => {
  for (const [sv, d, result] of [
    [-2, 2, undefined],
    [0, 2, undefined],
    [2, 3.9, undefined],
    [2, 2, 2],
    [2, -1, 2],
  ]) {
    const P = reset();
    Object.assign(P, { v: Math.abs(sv), sv, h: 0 });
    TR.veh.push({ type: 'bike', x: P.x + d, z: P.z + 2, h: 0, v: 0.3, wid: 0.6, carLane: true });
    followCheck(dt);
    assert.equal(grade('bikegap'), result);
  }
});
test('only continuous close following of the same nearest cyclist counts', () => {
  for (const swap of [true, false]) {
    const P = reset();
    Object.assign(P, { v: 4, sv: 4, h: 0 });
    const bike = (x) => ({ type: 'bike', carLane: true, h: 0, v: 4, len: 1.8, wid: 0.6, x: P.x + x, z: P.z });
    const a = bike(5);
    const b = bike(50);
    const run = (list, n) => {
      TR.veh = list;
      for (let i = 0; i < n; i++) exStep(dt);
    };
    run([a], 60);
    run([], 1);
    run([a], 60);
    run([bike(5)], 60);
    assert.equal(grade('bikefollow'), undefined);
    run(swap ? [b, a] : [a, b], 110);
    assert.equal(grade('bikefollow'), 1);
  }
});
test('a blocked siren timing out earns no praise, a clear passage does', () => {
  for (const clear of [false, true]) {
    const P = reset();
    Object.assign(P, { v: 0, h: 0 });
    TR.siren = { x: P.x - 15, z: P.z + (clear ? 3 : 0), h: 0, v: 0 };
    exStep(dt);
    EX.t += 22.1;
    if (clear) TR.siren.x = P.x + 8;
    exStep(dt);
    assert.equal(grade('sirenok'), clear ? 0 : undefined);
  }
});
