import test from 'node:test';
import assert from 'node:assert/strict';
import { exam } from '../helpers/game.js';
import { EX, exStep } from '../../js/sim/examiner.js';
import { TR } from '../../js/sim/traffic.js';
import { CW } from '../../js/core/carriageway.js';
import { SIM } from '../../js/core/state.js';
function reset() {
  exam();
  EX.started = true;
  TR.ab = [];
  TR.peds = [];
}
const grade = (code) => EX.faults.find((f) => f.code === code)?.sev;
function move(s, k, d = CW.laneE[0]) {
  Object.assign(EX.P, CW.world(s, d), { h: 0, v: k / 3.6, sv: k / 3.6 });
  exStep(1 / 60);
}
function car(s, k, lane) {
  const c = { dir: 1, s, d: CW.laneE[lane], v: k / 3.6, h: 0, len: 4.5, wid: 1.8, ...CW.world(s, CW.laneE[lane]) };
  TR.ab.push(c);
  return c;
}
test('merge speed depends on flow and available acceleration distance', () => {
  for (const [speed, run, result] of [
    [50, 150, undefined],
    [100, 45, undefined],
    [100, 150, 1],
  ]) {
    reset();
    move(780 - run, 50, CW.dAux);
    for (const d of [-36, 36]) car(780 + d, speed, 0);
    move(780, 50);
    assert.equal(grade('mergeslow'), result);
  }
});
test('only a completed pass of the same vehicle on the right counts', () => {
  for (const [k, end, result] of [
    [75, 1202, undefined],
    [75, 1212, 2],
    [45, 1212, undefined],
  ]) {
    reset();
    car(1206, k, 1);
    move(1199, 90);
    move(1200, 90);
    move(end, 90);
    assert.equal(grade('passR'), result);
  }
});
test('unrestricted 145 is advice and slow driving requires a sustained clear opportunity', () => {
  const env = SIM.env;
  const limit = CW.limitAt;
  try {
    for (const [k, fog, posted, traffic, result] of [
      [145, false, Infinity, false, undefined],
      [72, false, Infinity, false, 1],
      [72, true, Infinity, false, undefined],
      [55, false, 60, false, undefined],
      [72, false, Infinity, true, undefined],
    ]) {
      reset();
      SIM.env = { fog };
      CW.limitAt = () => posted;
      if (traffic) car(1220, 35, 0);
      for (let i = 0; i < 510; i++) move(1200, k);
      assert.equal(grade('abslow'), result);
      assert.equal(grade('abfast'), k === 145 ? 0 : undefined);
    }
  } finally {
    SIM.env = env;
    CW.limitAt = limit;
  }
});
test('only measured mainline braking counts before the exit', () => {
  for (const brake of [false, true]) {
    reset();
    move(2110, brake ? 95 : 60);
    EX.P.brakeIn = brake ? 1 : 0;
    move(2170, 60);
    move(2205, 60, CW.dAux);
    assert.equal(grade('exitslow'), brake ? 1 : undefined);
  }
});
