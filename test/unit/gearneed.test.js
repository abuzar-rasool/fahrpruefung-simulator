import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX, exStep } from '../../js/sim/examiner.js';
import { P, playerAction, playerStep } from '../../js/sim/player.js';
import { roamFromStart } from '../../js/sim/roam.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';
import { gearNeed } from '../../js/ui/gearneed.js';
import { DT, moveTo, putCar, useTown } from '../helpers/district.js';

const AUTOMATIC = { trans: 'auto' };
const MANUAL = { trans: 'manual' };
const GAS = { gas: true };
const BRAKE = { brake: true };
const PEDAL = { pad: { brake: 0.6 } };
const NOTHING = [null];

test.before(() => useTown('offenbach'));

function shownWhile(seconds, step) {
  const shown = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    step();
    const hint = gearNeed(true)?.id ?? null;
    if (shown.at(-1) !== hint) shown.push(hint);
  }
  return shown;
}

function freeRoam() {
  Object.assign(SIM, { mode: 'free', help: true, lesson: null });
  setRng(mulberry32(1));
  startSimDrive('free', true, roamFromStart(MAP, START));
}
const drive = (seconds, ctl = {}) =>
  shownWhile(seconds, () => {
    TR.veh.length = 0;
    driveStep(DT, ctl, null);
  });
function driveAndStop() {
  P.hand = false;
  drive(3, GAS);
  assert.ok(P.v > 3);
  assert.deepEqual(drive(4, BRAKE), NOTHING);
  assert.equal(P.v, 0);
}

const roadTo = (type) =>
  MAP.edgeList.find((e) => e.nb.type === type && e.lane[0].len > 90 && !['motorway', 'ramp'].includes(e.kind));
function rollOn(e, metresToJunction) {
  putCar(e, 0, metresToJunction, 2);
  EX.roam = true;
}
const press = (seconds, ctl = {}, opt = AUTOMATIC) =>
  shownWhile(seconds, () => {
    playerStep(DT, opt, ctl);
    updatePlayerNav(P);
    exStep(DT);
  });
function stopAndBrakeAgain(ctl = BRAKE, opt = AUTOMATIC) {
  press(2.5, ctl, opt);
  assert.equal(P.v, 0);
  press(0.2, { ...ctl, brake: false, pad: null }, opt);
  return press(0.3, ctl, opt);
}

test('braking again while standing in free roam shows the key for reverse until the car can go back', () => {
  freeRoam();
  driveAndStop();
  assert.deepEqual(drive(1), NOTHING);
  assert.deepEqual(drive(0.2, BRAKE), ['reverse']);
  assert.deepEqual(gearNeed(true).keys, ['gear']);
  assert.deepEqual(drive(1), ['reverse'], 'it stays when the brake is let go');
  playerAction('gear');
  assert.deepEqual(drive(1), ['reverseAgain']);
  assert.deepEqual(gearNeed(true).keys, ['gear']);
  playerAction('gear');
  assert.deepEqual(drive(2, GAS), NOTHING);
  assert.ok(P.sv < -0.5, 'the car drives backwards');
  assert.deepEqual(drive(2, BRAKE), NOTHING);
  playerAction('gear');
  assert.equal(P.gear, 'D');
  drive(1, BRAKE);
  drive(0.2);
  assert.deepEqual(drive(0.2, BRAKE), NOTHING, 'who has just been in reverse knows the key');
});

test('a driver who goes back with the brake is never shown the gear key', () => {
  const ctl = { ...BRAKE, brakeReverses: true };
  freeRoam();
  driveAndStop();
  drive(1, { brakeReverses: true });
  P.hand = true;
  drive(0.3, ctl);
  P.hand = false;
  assert.deepEqual([P.gear, drive(1, ctl)], ['D', NOTHING]);
  drive(0.1, { brakeReverses: true });
  assert.deepEqual([drive(1, ctl), P.gear], [NOTHING, 'R']);
});

test('an ordinary stop says nothing about reverse, however long or in how many taps the driver brakes', () => {
  freeRoam();
  driveAndStop();
  assert.deepEqual(drive(15, BRAKE), NOTHING);
  assert.deepEqual(drive(5), NOTHING);
  drive(3, GAS);
  const tap = () => assert.deepEqual([drive(0.15, BRAKE), drive(0.1)], [NOTHING, NOTHING]);
  while (P.v > 0) tap();
  tap();
  tap();
});

test('a foot on the brake to let the handbrake go says nothing about reverse', () => {
  freeRoam();
  const moveOff = () => {
    assert.equal(P.hand, true);
    assert.deepEqual([drive(1, BRAKE), drive(0.2), drive(1, BRAKE)], [NOTHING, NOTHING, NOTHING]);
    P.hand = false;
    assert.deepEqual([drive(2, BRAKE), drive(1, GAS)], [NOTHING, NOTHING]);
  };
  moveOff();
  driveAndStop();
  P.hand = true;
  drive(2);
  moveOff();
});

test('the key for reverse goes after some seconds, and at once when the car drives on', () => {
  freeRoam();
  driveAndStop();
  drive(0.5);
  drive(0.2, BRAKE);
  assert.deepEqual(drive(6), ['reverse']);
  assert.deepEqual(drive(4), ['reverse', null]);
  assert.deepEqual(drive(0.2, BRAKE), ['reverse'], 'the next press shows it again');
  assert.deepEqual(drive(1.5, GAS), ['reverse', null]);
  assert.ok(P.v > 0.5 && P.v < 5);
});

test('the key for reverse is a hint for free roam: not for other drives, the autobahn or a driver without hints', () => {
  for (const [name, state, helping, expected] of [
    ['free roam', {}, true, 'reverse'],
    ['another drive', { roam: false }, true, null],
    ['the autobahn', { ab: { zone: 1 } }, true, null],
    ['hints switched off', {}, false, null],
  ]) {
    rollOn(roadTo('prio'), 40);
    stopAndBrakeAgain();
    Object.assign(EX, state);
    assert.equal(gearNeed(helping)?.id ?? null, expected, name);
  }
});

test('who waits at a junction, in it or behind another car is not told to reverse', () => {
  const light = roadTo('light');
  const left = light.nb.conns.find((c) => !c.bike && !c.closed && c.turn === 'left');
  for (const [name, place, metresToCar, expected] of [
    ['on an open road', () => rollOn(roadTo('prio'), 40), 200, ['reverse']],
    ['where a street only changes its name', () => rollOn(roadTo('pass'), 3), 200, ['reverse']],
    ['at a traffic light', () => rollOn(light, 3), 200, NOTHING],
    ['at a give-way line', () => rollOn(roadTo('prio'), 3), 200, NOTHING],
    ['turning left in the junction', () => moveTo(left.poly, left.poly.len / 2, 2), 200, NOTHING],
    ['behind another car', () => rollOn(roadTo('prio'), 40), 4, NOTHING],
    ['far behind another car', () => rollOn(roadTo('prio'), 40), 20, ['reverse']],
  ]) {
    place();
    const ahead = metresToCar + P.len;
    const at = { x: P.x + Math.cos(P.h) * ahead, z: P.z + Math.sin(P.h) * ahead, h: P.h };
    TR.veh = [{ type: 'car', ...at, v: 0, len: P.len, wid: 1.8 }];
    assert.deepEqual(stopAndBrakeAgain(), expected, name);
    assert.equal(!!P.jx, name === 'turning left in the junction');
  }
});

test('in neutral the shown key takes the driver on in the direction they were heading for', () => {
  const pressShownKey = () => playerAction(gearNeed(true).keys[0]);

  rollOn(roadTo('prio'), 60);
  press(2, BRAKE);
  playerAction('gear');
  assert.deepEqual(press(3, BRAKE), ['reverseAgain'], 'on the way to reverse');
  pressShownKey();
  assert.equal(P.gear, 'R');

  press(0.5, BRAKE);
  playerAction('gearUp');
  assert.deepEqual(press(3, BRAKE), ['forwardNeutral'], 'on the way back to drive');
  pressShownKey();
  assert.equal(P.gear, 'D');

  press(3, GAS);
  playerAction('gearDn');
  assert.equal(P.gear, 'N');
  assert.deepEqual(press(1), NOTHING, 'no gear can be selected while the car rolls');
  press(5, BRAKE);
  assert.equal(P.v, 0);
  assert.deepEqual(press(1), ['forwardNeutral'], 'neutral by mistake while driving');
  pressShownKey();
  assert.equal(P.gear, 'D');
});

test('neutral ends reverse parking without a word about gears', () => {
  rollOn(roadTo('prio'), 40);
  press(2, BRAKE);
  EX.task = { type: 'park', revT: null };
  gearNeed(true);
  EX.task.revT = 1;
  gearNeed(true);
  playerAction('gear');
  assert.equal(P.gear, 'N');
  assert.equal(gearNeed(true), null);
  EX.task = null;
  assert.equal(gearNeed(true).id, 'forwardNeutral', 'out of the space the way is forwards');
  EX.phase = 'done';
  assert.equal(gearNeed(true), null);
});

test('parking in a bay has its own hints, so neutral adds none there', () => {
  rollOn(roadTo('prio'), 40);
  press(2, BRAKE);
  playerAction('gear');
  assert.equal(P.gear, 'N');
  for (const phase of ['in', 'out']) {
    EX.task = { type: 'box', phase };
    assert.equal(gearNeed(false), null, phase);
  }
  EX.task = { type: 'box', phase: 'soon' };
  assert.ok(gearNeed(false), 'the bay is not there yet');
  EX.task = null;
});

test('a manual car is shown the clutch and the gear key', () => {
  rollOn(roadTo('prio'), 40);
  assert.deepEqual(stopAndBrakeAgain({ ...BRAKE, clutch: true }, MANUAL), ['reverseManual']);
  assert.deepEqual(gearNeed(true).keys, ['clutch', 'gearDn']);
});

test('a quick second press on a pedal counts although the car starts to creep', () => {
  rollOn(roadTo('prio'), 40);
  press(2, PEDAL);
  assert.equal(P.v, 0);
  press(0.25);
  assert.ok(P.v > 0);
  assert.deepEqual(press(0.3, PEDAL), ['reverse']);
});

test('a car that is put somewhere else starts without the hint', () => {
  rollOn(roadTo('prio'), 40);
  assert.deepEqual(stopAndBrakeAgain(), ['reverse']);
  putCar(roadTo('prio'), 0, 60);
  EX.roam = true;
  assert.deepEqual([press(1), press(1, BRAKE)], [NOTHING, NOTHING]);
});
