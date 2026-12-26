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
import { TR, laneS, mkVeh, navInfo, placeOnLane } from '../../js/sim/traffic.js';
import { gearNeed } from '../../js/ui/gearneed.js';
import { DT, putCar, useTown } from '../helpers/district.js';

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

const WAITS = {
  'at a zebra crossing': (e, len) => e.zebra != null && len - laneS(e, 0, e.zebra) + 3,
  'at a red light': (e) => e.nb.type === 'light' && 1,
  'far before a red light': (e) => e.nb.type === 'light' && 20,
  'at a give-way line or a stop sign': (e) => ['prio', 'rvl'].includes(e.nb.type) && 1,
  'at a bus stop': (e, len) => e.bus && len - laneS(e, 0, e.bus.s) + 8,
  'behind a parked car': (e) => !e.bus && e.zebra == null && 40,
};
const waitsAt = (front) => {
  const places = MAP.edgeList.flatMap((e) => {
    const len = e.lane[0]?.len;
    const metres = len > 45 && !['motorway', 'ramp'].includes(e.kind) && front(e, len);
    return metres && metres > 0 && len - metres > 25 ? [{ e, metres }] : [];
  });
  return places.filter((_, i) => i % Math.ceil(places.length / 5) === 0);
};
function brakeOnceMore() {
  drive(0.8, BRAKE);
  drive(0.6);
  drive(3, BRAKE);
}
function waitAt({ e, metres }) {
  Object.assign(SIM, { mode: 'free', help: true, lesson: null });
  putCar(e, 0, metres);
}

const standsBehind = ({ x, z }) => {
  const along = (x - P.x) * Math.cos(P.h) + (z - P.z) * Math.sin(P.h);
  const side = (z - P.z) * Math.cos(P.h) - (x - P.x) * Math.sin(P.h);
  return along < 0 && along > -15 && Math.abs(side) < 1.2;
};

test('a driver who waits with somebody behind never drives back when the brake is pressed once more', () => {
  for (const [name, front] of Object.entries(WAITS)) {
    const places = waitsAt(front);
    let waited = 0;
    for (const place of places)
      for (const [type, gap] of [
        ['car', 1],
        ['car', 6],
        ['bike', 3],
      ]) {
        waitAt(place);
        const behind = mkVeh(type);
        placeOnLane(behind, place.e, 0, place.e.lane[0].len - place.metres - P.len - gap - behind.len / 2);
        navInfo(behind);
        TR.veh.push(behind);
        for (const ctl of [BRAKE, {}, BRAKE, {}, BRAKE])
          for (let i = 0; i < 1.2 / DT; i++) {
            driveStep(DT, { brakeReverses: true, ...ctl }, null);
            if (P.gear === 'R') assert.ok(!standsBehind(behind), `${name}, ${place.e.id}, ${type} ${gap} m behind`);
          }
        if (standsBehind(behind)) waited++;
      }
    assert.ok(waited > 4, `${name}: somebody stayed behind only ${waited} times`);
  }
});

test('a driver who waits at a crossing does not drive back, also with nobody behind', () => {
  for (const name of ['at a zebra crossing', 'at a red light']) {
    const places = waitsAt(WAITS[name]);
    for (const place of places) {
      waitAt(place);
      brakeOnceMore();
      assert.equal(P.gear, 'D', `${name}, ${place.e.id}`);
    }
  }
});
