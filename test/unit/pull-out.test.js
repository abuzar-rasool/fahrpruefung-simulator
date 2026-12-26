import test from 'node:test';
import assert from 'node:assert/strict';
import { DT, SIM } from '../../js/core/state.js';
import { INPUT, inputLoadMap } from '../../js/input/controls.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep } from '../../js/sim/drive.js';
import { EX, calmStart, exLook } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { pullOutSide } from '../../js/sim/pull-out.js';
import { TR, spawnSiren } from '../../js/sim/traffic.js';
import { lookNeed } from '../../js/ui/lookneed.js';
import { cameraOn } from '../helpers/camera.js';
import { across, afterEmergencyStop, kerbStop, leftKerbOfOneWay, outOfLayBy } from '../helpers/examiner-scenes.js';
import { drive, startAt } from '../helpers/scene-driver.js';
import { car, lampShows, standingCar } from '../helpers/scene-traffic.js';
import { streetId, streetOf, useSceneTown } from '../helpers/scene-town.js';
import { gameBot } from '../helpers/testbot.js';
import { demoFrom } from '../helpers/topic-drive.js';

const BLIND = { signal: false, mirror: false, shoulder: false };
const ALL_THREE = ['pullInd', 'pullMir', 'pullSh'];
const TO_KERB = kerbStop.moves[0];

test.before(() => cameraOn());

const play = (scene, change) => {
  useSceneTown();
  return drive(scene, change);
};
const pullFaults = ({ faults }) => faults.filter((code) => code.startsWith('pull')).toSorted();

test('a driver who does nothing before pulling out from the kerb gets each of the three faults once', () => {
  const result = play(kerbStop, BLIND);
  assert.deepEqual(result.faults.toSorted(), ALL_THREE);
  for (const code of ALL_THREE) assert.equal(result.times(code), 1);
});

const NO_PULL_OUT = [
  {
    when: 'stops in the middle of the lane and drives on',
    scene: { ...kerbStop, moves: [] },
  },
  {
    when: 'stops at the kerb for one second',
    scene: { ...kerbStop, stands: { at: 81, seconds: 1 } },
  },
  {
    when: 'waits close to the kerb behind a car',
    scene: {
      ...kerbStop,
      traffic: () => standingCar({ on: 'townStreet', at: 111 }),
      act: (D) => {
        if (D.stood > 5) TR.veh = [];
      },
    },
  },
  {
    when: 'stops close to the kerb to let an ambulance pass',
    scene: {
      ...kerbStop,
      at: 80,
      stopShort: 150,
      stands: { at: 81, seconds: 12 },
      act: (D) => {
        if (D.stood > 0) D.siren ??= spawnSiren(P);
        assert.ok(D.siren || !D.stood, 'the ambulance comes');
      },
    },
  },
  {
    when: 'stalls close to the kerb and starts again',
    scene: {
      ...kerbStop,
      act: (D) => {
        P.stalled = D.stood > 0 && D.stood < 3;
      },
    },
  },
  {
    when: 'stops close to the kerb before a zebra crossing',
    scene: { ...kerbStop, from: 'zebra', at: 129, stopShort: 60 },
  },
  {
    when: 'waits at a red light close to the kerb',
    scene: {
      ...across('light'),
      moves: [{ at: 5, by: 0.4, over: 20 }],
      traffic: (D) => lampShows(D.way.conns[0], 'r', 8),
    },
  },
  {
    when: 'gives way close to the kerb',
    scene: {
      from: 'yield.south',
      to: 'yield.north',
      back: 70,
      moves: [{ at: 5, by: 0.4, over: 20 }],
      traffic: () => car({ on: 'yield.east', to: 'yield.west', metres: 120, kmh: 48 }),
    },
  },
];

const beforeTheNarrowPlace = (metres) => {
  const { s0, s1 } = streetOf('parkedCars').narrow;
  return Math.abs((P.dir ? P.es - s1 : s0 - P.es) - metres) < 1;
};
for (const metres of [13, 23, 33])
  NO_PULL_OUT.push({
    when: `waits close to the kerb ${metres} m before a narrow place for an oncoming car`,
    scene: {
      from: 'parkedCars',
      dir: 1,
      stopShort: 60,
      traffic: () => car({ on: 'parkedCars', dir: 0, at: 15, kmh: 28 }),
      moves: [
        { at: 20, by: 0.4, over: 12, side: 0 },
        { at: 68 - metres, by: -0.4, over: 15, side: -1 },
      ],
      stands: { at: 66 - metres, seconds: 8 },
      act: (D) => {
        if (D.stood > 0 && D.stood < 7) assert.ok(beforeTheNarrowPlace(metres), `stands at ${P.es}`);
      },
    },
  });

for (const { when, scene } of NO_PULL_OUT)
  test(`a driver who ${when} does not pull out from the kerb`, () => {
    let stood = 0;
    const act = (D, ...rest) => {
      scene.act?.(D, ...rest);
      if (P.v < 0.05) stood += DT;
      assert.ok(!EX.pullOut, 'the examiner expects a pull-out ' + EX.pullOut?.from);
    };
    assert.deepEqual(pullFaults(play({ ...scene, act }, BLIND)), []);
    assert.ok(stood > 0.5 || when.includes('gives way'), 'stood for ' + stood);
  });

test('a driver who signals and then waits half a minute for a gap gets no fault', () => {
  assert.deepEqual(play({ ...kerbStop, stands: { at: 81, seconds: 30 } }).faults, []);
});

const looksOnlyAt = (from, to) => ({
  ...BLIND,
  act: (D) => {
    if (D.stood > 0) P.ind = -1;
    if (D.stood > 0) exLook('mirror');
    if (D.stood > from && D.stood < to) exLook('shL');
  },
});

test('a shoulder check long before pulling out does not count, one just before does', () => {
  const early = play({ ...kerbStop, stands: { at: 81, seconds: 14 } }, looksOnlyAt(3, 3.5));
  assert.deepEqual(early.faults, ['pullSh']);
  assert.match(EX.faults.find((f) => f.code === 'pullSh').en, /too early/);
  assert.deepEqual(play({ ...kerbStop, stands: { at: 81, seconds: 14 } }, looksOnlyAt(11, 11.5)).faults, []);
});

test('a signal that comes on while the car already leaves the kerb is late, not missing', () => {
  const late = (D) => {
    if (EX.pullOut && EX.pullOut.lat - P.lat > 0.1) P.ind = -1;
  };
  assert.deepEqual(play(kerbStop, { signal: false, act: late }).faults, ['pullInd']);
  assert.match(EX.faults.find((f) => f.code === 'pullInd').en, /^Indicated too late/);
});

test('after a stop at the left kerb of a one-way street the driver signals and looks to the right', () => {
  const sides = new Set();
  const act = () => {
    if (EX.pullOut) sides.add(EX.pullOut.side);
  };
  assert.deepEqual(play({ ...leftKerbOfOneWay, act }).faults, []);
  assert.deepEqual([...sides], [1]);
  play(leftKerbOfOneWay, BLIND);
  assert.match(EX.faults.find((f) => f.code === 'pullSh').de, /nach rechts/);
});

test('pulling out from the kerb straight into the second lane is one manoeuvre, not also a lane change', () => {
  const moves = [TO_KERB, { at: 83, by: -3.6, over: 30 }];
  assert.deepEqual(play({ ...kerbStop, from: 'widening', moves }, BLIND).faults.toSorted(), ALL_THREE);
});

test('a driver who only rolls forward along the kerb after a stop gets no fault', () => {
  const slowly = { kmh: (D) => (D.stood > 0 ? 6 : 27) };
  const result = play({ ...kerbStop, moves: [TO_KERB], stopShort: 330 }, { ...BLIND, ...slowly });
  assert.ok(result.arrived);
  assert.deepEqual(result.faults, []);
});

test('the car rolls back a little at the kerb and pulls out: one check, and looks before that still count', () => {
  const back = (D, h, pad) => {
    if (D.stood > 5 && D.stood < 5.6) {
      P.x -= Math.cos(P.h) * 0.01;
      P.z -= Math.sin(P.h) * 0.01;
    }
    pad.brake = Math.max(pad.brake, 0);
  };
  assert.deepEqual(play({ ...kerbStop, act: back }).faults, []);
  assert.deepEqual(play({ ...kerbStop, act: back }, BLIND).faults.toSorted(), ALL_THREE);
});

test('pulling out of a parking place in front of a car is a fault of its own', () => {
  const act = (D) => {
    if (D.stood >= 4) D.other ??= car({ on: 'start', at: 65, kmh: 48 });
  };
  assert.deepEqual(play({ ...outOfLayBy, act }).faults, ['pullcut']);
});

const towardsJunction = {
  from: 'rightBeforeLeft.south',
  to: 'rightBeforeLeft.north',
  back: 100,
  moves: [
    { at: 43, by: 0.4, over: 15 },
    { at: 66, by: -0.4, over: 8 },
  ],
  stands: { at: 64, seconds: 6 },
};
function setsOffBefore(crossing, change) {
  let braked = false;
  const act = (D) => {
    if (D.stood >= 6) D.other ??= car({ kmh: 28, ...crossing });
    braked ||= D.other?.brakesFor === P && D.other.acc < -4;
  };
  const { faults } = play({ ...towardsJunction, act }, change);
  assert.ok(braked, 'the other car does not have to brake');
  return faults;
}

test('a car from the left at the next junction must wait anyway: pulling out before it is no fault', () => {
  const fromLeft = { on: 'rightBeforeLeft.west', to: 'rightBeforeLeft.east', metres: 30 };
  assert.deepEqual(setsOffBefore(fromLeft), []);
});

test('a driver who pulls out and then takes the way of a car from the right gets one fault for it, not two', () => {
  const fromRight = { on: 'rightBeforeLeft.east', to: 'rightBeforeLeft.west', metres: 65 };
  assert.deepEqual(setsOffBefore(fromRight, { givesWay: false }), ['rowH']);
});

test('the introduction does not judge how the learner pulls out', () => {
  const quiet = () => {
    EX.quiet = true;
  };
  assert.deepEqual(play(kerbStop, { ...BLIND, act: quiet }).faults, []);
  assert.ok(!EX.pullOut);
});

test('a later stop at the kerb does not make the start of the test calm again', () => {
  const act = (D) => {
    EX.mode = 'exam';
    if (D.stood > 5) EX.pullOutT = EX.t - 100;
  };
  play({ ...kerbStop, act });
  assert.equal(calmStart(), false);
});

function hintsIn(scene) {
  const asked = [];
  play(scene, {
    ...BLIND,
    act: (D, ...rest) => {
      scene.careful?.act(D, ...rest);
      assert.equal(pullOutSide(), EX.pullOut?.side ?? 0);
      const need = P.v < 0.05 && EX.pullOut ? lookNeed() : null;
      const text = need && [need.side, need.mirror && 'mirror', need.shoulder && 'shoulder'].filter(Boolean).join(' ');
      if (text && asked.at(-1) !== text) asked.push(text);
      if (need?.mirror) exLook('mirror');
    },
  });
  return asked;
}

test('the hints ask for the mirror and the shoulder check before the car sets off', () => {
  assert.deepEqual(hintsIn(kerbStop), ['-1 mirror shoulder', '-1 shoulder']);
  assert.deepEqual(hintsIn(leftKerbOfOneWay), ['1 mirror shoulder', '1 shoulder']);
  assert.deepEqual(hintsIn(afterEmergencyStop), ['-1 mirror shoulder', '-1 shoulder']);
});

test('without the camera neither the examiner nor a hint asks for the mirror', (t) => {
  cameraOn(false);
  t.after(() => cameraOn());
  assert.deepEqual(play(kerbStop, BLIND).faults.toSorted(), ['pullInd', 'pullSh']);
  assert.deepEqual(hintsIn(kerbStop), ['-1 shoulder']);
});

function brakingOn(street, start) {
  useSceneTown();
  const spot = { edgeId: streetId(street), dir: 0, s: 20, v: 0 };
  startAt(spot, {}, 1);
  start(spot);
  EX.task = { type: 'gb', st: 0, t: EX.t, edge: streetId(street) };
}
const goneOn = () => !EX.task && !EX.pullOut && P.v > 4;
const blamed = () => EX.faults.filter((f) => f.sev > 0).map((f) => f.code);

test('the demo driver signals and looks after the emergency stop', () => {
  brakingOn('townStreet', demoFrom);
  while (!goneOn() && EX.t < 60) driveStep(DT, { keySteer: false }, null);
  AP.on = false;
  assert.ok(goneOn(), 'the demo driver does not drive on');
  assert.deepEqual(blamed(), []);
});

function botAfterBrake(wrong) {
  const bot = gameBot();
  bot.wrong = wrong;
  inputLoadMap(null);
  INPUT.held.clear();
  SIM.state = 'drive';
  brakingOn('townStreet', () => {
    P.hand = false;
  });
  const e = streetOf('townStreet');
  const step = e.nb.connMap[e.id].find((c) => c.turn === 'straight') || e.nb.connMap[e.id][0];
  EX.plan = [{ node: e.nb.id, out: step.out.id }];
  bot.run(goneOn, 60);
  assert.ok(goneOn(), 'the test bot does not drive on');
  return blamed();
}

test('the test bot signals and looks after the emergency stop, unless it is told not to', (t) => {
  cameraOn(false);
  t.after(() => cameraOn());
  assert.deepEqual(botAfterBrake({}), []);
  assert.deepEqual(botAfterBrake({ pullInd: true }), ['pullInd']);
  assert.deepEqual(botAfterBrake({ pullSh: true }), ['pullSh']);
});
