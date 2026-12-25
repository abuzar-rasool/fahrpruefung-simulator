import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { INPUT, inputLoadMap } from '../../js/input/controls.js';
import { lookStep } from '../../js/input/look.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';

const DT = 1 / 60;
const SPEED = 5;
const keys = (more = {}) => ({ keySteer: true, ...more });
const LOOK = () => INPUT.map.shR[0];

function drive(seconds, ctl, speed = SPEED) {
  for (let t = 0; t < seconds - DT / 2; t += DT) {
    P.sv = P.v = speed;
    driveStep(DT, ctl, (dt) => lookStep(dt, null));
  }
}

function inARightTurn({ speed = SPEED, ctl = keys({ right: true }) } = {}) {
  inputLoadMap(null);
  INPUT.held.clear();
  INPUT.lookKeys = true;
  Object.assign(SIM.opt, { keyAssist: 'off', steer: 'keys' });
  SIM.cond.dens = '0';
  setRng(mulberry32(7919));
  startSimDrive('free');
  TR.veh.length = TR.peds.length = 0;
  Object.assign(EX, { task: null, inBay: false });
  const turn = MAP.nodeList
    .filter((n) => ['rvl', 'prio', 'light'].includes(n.type))
    .flatMap((n) => n.conns)
    .find((c) => !c.bike && c.turn === 'right' && c.poly.len > 9);
  const q = turn.poly.at(1);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), speed);
  Object.assign(P, { hand: false, gear: 'D', lastEdge: turn.in, lookYaw: 0 });
  updatePlayerNav(P);
  assert.ok(P.jx, 'the car is in the junction');
  drive(0.3, ctl, speed);
  return P.wheel;
}

function startToLook() {
  INPUT.held.add(LOOK());
  drive(DT, keys({ right: true }));
  return P.wheel;
}

test('letting go of the steering key during a shoulder check in a turn: the wheel keeps its angle until the road is back', () => {
  inARightTurn();
  const wheel = startToLook();
  assert.ok(wheel > 1);
  drive(0.5, keys());
  assert.equal(P.wheel, wheel);
  drive(1.5, keys());
  assert.ok(Math.abs(P.wheel) < 0.1, `then it goes back, ${P.wheel}`);
});

test('without a look the wheel goes back at once, as before', () => {
  const wheel = inARightTurn();
  drive(0.25, keys());
  assert.ok(P.wheel < wheel / 2, `${wheel} → ${P.wheel}`);
});

test('a steering key held through the look still steers', () => {
  inARightTurn();
  const wheel = startToLook();
  drive(0.5, keys({ right: true }));
  assert.ok(P.wheel > wheel + 1, `${wheel} → ${P.wheel}`);
});

test('the opposite key and a key pressed again work at once during the look', () => {
  for (const [key, direction] of [
    ['left', -1],
    ['right', 1],
  ]) {
    const wheel = inARightTurn();
    INPUT.held.add(LOOK());
    drive(0.2, keys());
    drive(0.1, keys({ [key]: true }));
    assert.ok((P.wheel - wheel) * direction > 0.2, `${key}: ${wheel} → ${P.wheel}`);
  }
});

test('the brake works during the look', () => {
  inARightTurn();
  INPUT.held.add(LOOK());
  drive(0.2, keys());
  for (let t = 0; t < 0.5; t += DT) driveStep(DT, keys({ brake: true }), (dt) => lookStep(dt, null));
  assert.ok(P.v < SPEED - 1, `${P.v}`);
});

test('the wheel is never held longer than 1.5 seconds', () => {
  const wheel = inARightTurn();
  for (let t = 0; t < 1.9; t += DT) {
    P.lookKey = 'shR';
    P.lookKeyT = 1;
    drive(DT, keys());
    if (t < 1.4) assert.equal(P.wheel, wheel);
  }
  assert.ok(P.wheel < wheel / 2);
});

test('at walking pace, in reverse and in a basic task the wheel goes back as before', () => {
  const cases = { walking: { speed: 1 }, reverse: { gear: 'R' }, task: { task: { type: 'turn' } } };
  for (const [name, { speed = SPEED, gear, task }] of Object.entries(cases)) {
    const wheel = inARightTurn({ speed });
    P.gear = gear || 'D';
    if (task) EX.task = task;
    INPUT.tap = 'shR';
    P.lookYaw = -1.8;
    P.sv = P.v = speed;
    driveStep(DT, keys(), null);
    assert.ok(P.wheel < wheel, `${name}: ${wheel} → ${P.wheel}`);
  }
});

test('a stick, a mouse and a steering wheel turn the wheel during the look as before', () => {
  const pad = (steer, wheel) => ({
    keySteer: false,
    pad: { steer, wheel, gas: null, brake: null, clutch: null, look: null },
  });
  for (const [name, turned, straight] of [
    ['stick', pad(0.6, false), pad(0, false)],
    ['steering wheel', pad(0.2, true), pad(0, true)],
  ]) {
    const wheel = inARightTurn({ ctl: turned });
    INPUT.held.add(LOOK());
    drive(0.3, straight);
    assert.ok(P.wheel < wheel / 2, `${name}: ${wheel} → ${P.wheel}`);
  }
  inARightTurn({ ctl: keys() });
  SIM.opt.steer = 'mouse';
  drive(0.3, { ...keys(), mouseX: 0.6 });
  const wheel = P.wheel;
  INPUT.held.add(LOOK());
  drive(0.3, { ...keys(), mouseX: 0 });
  SIM.opt.steer = 'keys';
  assert.ok(P.wheel < wheel / 2, `mouse: ${wheel} → ${P.wheel}`);
});

test('a small head turn to the other side of the turn hides the road, so the wheel keeps its angle there too', () => {
  const wheel = inARightTurn();
  P.lookYaw = 0.75;
  for (let i = 0; i < 12; i++) {
    P.sv = P.v = SPEED;
    driveStep(DT, keys(), null);
  }
  assert.equal(P.wheel, wheel);
});

test('a look that comes again because the car gets slow does not hold the wheel a second time', () => {
  for (const pressed of [DT, 0.6]) {
    inARightTurn();
    INPUT.held.add(LOOK());
    drive(1.2, keys({ right: true }));
    const wheel = P.wheel;
    drive(pressed, keys(), 1.5);
    INPUT.held.delete(LOOK());
    drive(0.6 - pressed, keys(), 1.5);
    assert.ok(P.wheel < wheel / 2, `the key held ${pressed} s longer: ${wheel} → ${P.wheel}`);
  }
});
