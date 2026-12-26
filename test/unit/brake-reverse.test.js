import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { brakeReverse } from '../../js/sim/brake-reverse.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { P, playerAction } from '../../js/sim/player.js';
import { roamFromStart } from '../../js/sim/roam.js';
import { TR } from '../../js/sim/traffic.js';
import { gearNeed } from '../../js/ui/gearneed.js';
import { DT, useTown } from '../helpers/district.js';

const GAS = { gas: true };
const BRAKE = { brake: true };

test.before(() => useTown('offenbach'));
test.afterEach(() => (SIM.opt.trans = 'auto'));

function drive(seconds, ctl = {}, brakeReverses = true) {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    TR.veh.length = 0;
    driveStep(DT, { brakeReverses, ...ctl }, null);
  }
}
function standing() {
  Object.assign(SIM, { mode: 'free', help: true, lesson: null });
  setRng(mulberry32(1));
  startSimDrive('free', true, roamFromStart(MAP, START));
  P.hand = false;
  drive(3, GAS);
  drive(4, BRAKE);
  assert.deepEqual([P.v, P.gear], [0, 'D'], 'the brake that stops the car never goes on into reverse');
}
const brakeAgain = (seconds, ctl = {}, on = true) => {
  drive(0.3, {}, on);
  drive(seconds, { ...BRAKE, ...ctl }, on);
};

test('a new long press on the brake drives back, letting go stops the car', () => {
  standing();
  brakeAgain(0.4);
  assert.equal(P.gear, 'D', 'a short press is only a brake');
  assert.equal(gearNeed(true).id, 'brakeBack');
  drive(2, BRAKE);
  assert.equal(P.gear, 'R');
  assert.ok(P.sv < -0.5, `rolls back with ${P.sv} m/s`);
  drive(3);
  assert.deepEqual([P.v, P.gear], [0, 'R']);
  assert.equal(gearNeed(true).id, 'gasForward');
});

test('the accelerator stops the car that goes back and then drives forward', () => {
  standing();
  brakeAgain(3);
  const back = P.sv;
  drive(0.3, GAS);
  assert.ok(P.sv > back, 'slows down first');
  drive(4, GAS);
  assert.equal(P.gear, 'D');
  assert.ok(P.sv > 1, `drives forward with ${P.sv} m/s`);
});

test('two short presses do not add up to a long one', () => {
  standing();
  for (let i = 0; i < 4; i++) brakeAgain(0.5);
  assert.equal(P.gear, 'D');
});

test('the car stays where it is when going back would surprise the driver', () => {
  const stays = {
    'the emergency brake is trained': [() => (EX.task = { type: 'gb' })],
    'the setting is off': [() => {}, false],
    'the handbrake is on': [() => (P.hand = true)],
    'a pedal is the brake': [() => {}, true, { pad: { brake: 1 } }],
    'a car stands in front in the queue': [() => Object.assign(EX, { lead: {}, leadGap: 3 })],
    'the car waits at a junction': [() => (P.jx = { node: { type: 'signal' } })],
  };
  standing();
  drive(0.6);
  for (let i = 0; i < 120; i++) brakeReverse(DT, { ...BRAKE, brakeReverses: true });
  assert.equal(P.gear, 'R', 'nothing speaks against it');
  for (const [name, [set, on = true, ctl = {}]] of Object.entries(stays)) {
    standing();
    drive(0.6, {}, on);
    set();
    for (let i = 0; i < 120; i++) brakeReverse(DT, { ...BRAKE, brakeReverses: on, ...ctl });
    assert.equal(P.gear, 'D', name);
  }
});

test('the reverse key and its gear keep the pedals as they are in a real car', () => {
  standing();
  brakeAgain(0.1);
  playerAction('gear');
  playerAction('gear');
  assert.equal(P.gear, 'R');
  drive(2, GAS);
  assert.ok(P.sv < -0.5, 'the accelerator drives back');
  drive(3, BRAKE);
  assert.deepEqual([P.v, P.gear], [0, 'R']);
});

test('the hazard lights go on and off with one key and a new drive starts without them', () => {
  standing();
  playerAction('hazard');
  assert.equal(P.haz, true);
  playerAction('hazard');
  assert.equal(P.haz, false);
  playerAction('hazard');
  standing();
  assert.equal(P.haz, false);
});
