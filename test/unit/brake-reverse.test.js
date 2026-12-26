import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { brakeReverse } from '../../js/sim/brake-reverse.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { P, playerAction, playerStep } from '../../js/sim/player.js';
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
function onAnOpenRoad() {
  Object.assign(SIM, { mode: 'free', help: true, lesson: null });
  setRng(mulberry32(1));
  startSimDrive('free', true, roamFromStart(MAP, START));
  P.hand = false;
}
function standing() {
  onAnOpenRoad();
  drive(3, GAS);
  while (P.v > 0) drive(DT, BRAKE);
  drive(0.5);
  assert.deepEqual([P.v, P.gear], [0, 'D']);
}

test('the held brake stops the car and drives back after a short stand', () => {
  onAnOpenRoad();
  drive(3, GAS);
  assert.ok(P.v > 3);
  while (P.v > 0) drive(DT, BRAKE);
  drive(0.2, BRAKE);
  assert.deepEqual([P.v, P.gear], [0, 'D'], 'it stands first');
  drive(1.5, BRAKE);
  assert.equal(P.gear, 'R');
  assert.ok(P.sv < -0.5, `rolls back with ${P.sv} m/s`);
});

test('from standing the brake drives back at once and letting go stops the car', () => {
  standing();
  drive(0.5);
  drive(0.1, BRAKE);
  assert.equal(P.gear, 'R');
  drive(1.5, BRAKE);
  assert.ok(P.sv < -0.5);
  drive(3);
  assert.deepEqual([P.v, P.gear], [0, 'R']);
  assert.equal(gearNeed(true).id, 'gasForward');
  drive(1, BRAKE);
  assert.ok(P.sv < -0.3, 'and back once more');
});

test('the accelerator stops the car that goes back and then drives forward', () => {
  standing();
  drive(3, BRAKE);
  const back = P.sv;
  assert.ok(back < -1);
  drive(0.3, GAS);
  assert.ok(P.sv > back, 'slows down first');
  drive(4, GAS);
  assert.equal(P.gear, 'D');
  assert.ok(P.sv > 1, `drives forward with ${P.sv} m/s`);
});

const hold = (seconds, ctl = {}) => {
  for (let i = 0; i < seconds / DT; i++) brakeReverse(DT, { ...BRAKE, brakeReverses: true, ...ctl });
};
const letGo = () => hold(DT, { brake: false });
const beside = (metres, side = 0) => ({
  x: P.x + Math.cos(P.h) * metres - Math.sin(P.h) * side,
  z: P.z + Math.sin(P.h) * metres + Math.cos(P.h) * side,
});

const REASONS = {
  'the handbrake is on': [() => (P.hand = true), () => (P.hand = false)],
  'the emergency brake is trained': [() => (EX.task = { type: 'gb' }), () => (EX.task = null)],
  'the examiner wants the car at the side': [() => (EX.task = { type: 'halt' }), () => (EX.task = null)],
  'an ambulance comes': [() => (TR.siren = {}), () => (TR.siren = null)],
  'a car door opens ahead': [() => (EX.doorEv = {}), () => (EX.doorEv = null)],
  'a child runs after a ball': [() => (EX.ballEv = {}), () => (EX.ballEv = null)],
  'the drive is over': [() => (EX.phase = 'done'), () => (EX.phase = 'drive')],
  'a car stands in front in the queue': [
    () => Object.assign(EX, { lead: {}, leadGap: 6 }),
    () => Object.assign(EX, { lead: null, leadGap: 99 }),
  ],
  'the car waits in a junction': [() => (P.jx = { node: { type: 'light' } }), () => (P.jx = null)],
  'somebody is on the road ahead': [() => (TR.peds = [beside(8)]), () => (TR.peds = [])],
  'a car is close behind': [() => (TR.veh = [{ ...beside(-8), h: P.h, v: 0, len: 4, wid: 1.8 }]), () => (TR.veh = [])],
  'a car comes the other way beside a parked car': [
    () => {
      TR.parked = [{ ...beside(10), h: P.h, len: 4, wid: 1.8 }];
      TR.veh = [{ ...beside(25, -3.5), h: P.h + Math.PI, v: 8, len: 4, wid: 1.8 }];
    },
    () => Object.assign(TR, { parked: [], veh: [] }),
  ],
  'a tram stands beside the car': [
    () => (TR.trams = [{ ...beside(10, 5), h: P.h, v: 0, len: 30 }]),
    () => (TR.trams = []),
  ],
};
for (const [name, [set, clear]] of Object.entries(REASONS))
  test(`the held brake keeps the car standing when ${name}, and a new press is needed afterwards`, () => {
    standing();
    clear();
    set();
    hold(2);
    assert.equal(P.gear, 'D', 'the car stands');
    clear();
    hold(2);
    assert.equal(P.gear, 'D', 'nothing starts by itself');
    letGo();
    hold(0.5);
    assert.equal(P.gear, 'R', 'the new press drives back');
  });

test('an emergency stop never goes on into reverse until the brake was let go', () => {
  onAnOpenRoad();
  drive(3, GAS);
  drive(0.5, { ...BRAKE, kick: true });
  drive(4, BRAKE);
  assert.deepEqual([P.v, P.gear], [0, 'D']);
  drive(0.1);
  drive(0.5, BRAKE);
  assert.equal(P.gear, 'R');
});

test('a car that comes close from behind stops the way back', () => {
  standing();
  drive(1, BRAKE);
  assert.ok(P.sv < -0.3);
  TR.veh = [{ ...beside(-6), h: P.h, v: 0, len: 4, wid: 1.8 }];
  const pedals = brakeReverse(DT, { ...BRAKE, brakeReverses: true });
  assert.deepEqual([pedals.gas, pedals.brake], [false, true]);
});

test('without the setting and with a pedal the brake is only a brake', () => {
  for (const ctl of [{ brakeReverses: false }, { pad: { brake: 1 } }]) {
    standing();
    hold(2, ctl);
    assert.equal(P.gear, 'D');
  }
});

test('in a reversing exercise the driver stops, looks round and then presses again', () => {
  onAnOpenRoad();
  drive(3, GAS);
  EX.task = { type: 'box', phase: 'in' };
  const press = (seconds, ctl) => {
    for (let i = 0; i < seconds / DT; i++) playerStep(DT, SIM.opt, brakeReverse(DT, { brakeReverses: true, ...ctl }));
  };
  press(5, BRAKE);
  assert.deepEqual([P.v, P.gear], [0, 'D']);
  press(0.2, {});
  press(1, BRAKE);
  assert.equal(P.gear, 'R');
});

test('while turning round at a side street the brake may drive back', () => {
  standing();
  Object.assign(P, { jx: { node: { type: 'prio' } } });
  EX.task = { type: 'turn', corner: true, passed: true, revT: null };
  hold(0.5);
  assert.equal(P.gear, 'R');
});

test('the reverse key and its gear keep the pedals as they are in a real car', () => {
  standing();
  drive(0.5);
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
  drive(3, BRAKE);
  drive(0.6);
  drive(3, BRAKE);
}
test('a second press 12 m before a zebra crossing never hits the car behind', () => {
  for (const { e, metres } of waitsAt((road, len) => road.zebra != null && len - laneS(road, 0, road.zebra) + 12)) {
    putCar(e, 0, metres, 0, 'exam');
    const behind = mkVeh('car');
    placeOnLane(behind, e, 0, e.lane[0].len - metres - P.len - 8 - behind.len / 2);
    navInfo(behind);
    TR.veh.push(behind);
    for (const [seconds, ctl] of [
      [2, BRAKE],
      [0.25, {}],
      [4, BRAKE],
    ])
      for (let i = 0; i < seconds / DT; i++) driveStep(DT, { brakeReverses: true, ...ctl }, null);
    assert.deepEqual([P.gear, EX.faults.some((f) => f.code.startsWith('crash'))], ['D', false], e.id);
  }
});
function waitAt({ e, metres }) {
  Object.assign(SIM, { mode: 'free', help: true, lesson: null });
  putCar(e, 0, metres);
}

const standsBehind = ({ x, z }) => {
  const along = (x - P.x) * Math.cos(P.h) + (z - P.z) * Math.sin(P.h);
  const side = (z - P.z) * Math.cos(P.h) - (x - P.x) * Math.sin(P.h);
  return along < 0 && along > -15 && Math.abs(side) < 1.2;
};

test('a driver who waits with somebody behind never drives back, with a held brake or a new press', () => {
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
  for (const name of [
    'at a zebra crossing',
    'at a red light',
    'far before a red light',
    'at a give-way line or a stop sign',
  ]) {
    const places = waitsAt(WAITS[name]);
    for (const place of places) {
      waitAt(place);
      brakeOnceMore();
      assert.equal(P.gear, 'D', `${name}, ${place.e.id}`);
    }
  }
});
