import test from 'node:test';
import assert from 'node:assert/strict';
import { FAULT_TITLES } from '../../js/ui/faulttitles.js';
import { SCENES } from '../helpers/examiner-scenes.js';
import { faultCalls } from '../helpers/fault-calls.js';
import { drive } from '../helpers/scene-driver.js';
import { doTask } from '../helpers/scene-tasks.js';
import { useSceneTown } from '../helpers/scene-town.js';
import { car } from '../helpers/scene-traffic.js';

const MOST_WITHOUT_SCENE = 10;
const NO_SCENE_YET = {
  closed: 'needs a staged road closure, see signtrap.test.js',
  gore: 'the examiner can never give it: past the exit the car already counts as on the ramp',
  indearly: 'needs a side street shortly before the turn, see turnfaults.test.js',
  kerbLow: 'needs a driveway, see kerbs.test.js',
  kerbRamp: 'needs a lowered kerb, see kerbs.test.js',
  lookout: 'belongs to a staged junction exercise, see junction-practice.test.js',
  rbfast: 'only the roundabouts of made-up towns have it, the ones in real cities do not',
  train: 'only made-up towns have level crossings',
  trapbrake: 'needs a staged road closure, see signtrap.test.js',
  trapstop: 'needs a staged road closure, see signtrap.test.js',
};

const CROSSINGS = [
  'oneway',
  'rightBeforeLeft',
  'yield',
  'stop',
  'bend',
  'light',
  'greenArrow',
  'cycleLane',
  'twoLanes',
  'leftArrow',
  'ring',
];
const ARMS = ['west', 'north', 'east', 'south'];
const STREETS = [
  'zebra',
  'bus',
  'hatched',
  'busLane',
  'widening',
  'advisoryLane',
  'cycleStreet',
  'quietStreet',
  'townStreet',
  'country',
];

function play(scene, change) {
  useSceneTown();
  return scene.task ? doTask(scene, change) : drive(scene, change);
}

function drivesCleanly(scene, about) {
  const { faults, crash, arrived } = play(scene);
  assert.deepEqual(faults, [], about + ': the careful driver is blamed');
  assert.equal(crash, null, about);
  assert.ok(arrived, about + ': the careful driver does not get through');
}

for (const scene of SCENES)
  test(`a driver who ${scene.when} gets the fault ${scene.fault}, a careful driver gets none`, () => {
    drivesCleanly(scene, scene.fault);
    const { faults, severity } = play(scene, scene.careless);
    assert.deepEqual(faults.toSorted(), [scene.fault, ...(scene.also || [])].toSorted());
    if (scene.severity) assert.equal(severity[scene.fault], scene.severity);
  });

for (const crossing of CROSSINGS)
  test(`a careful driver takes every way through the junction ${crossing} without a fault`, () => {
    for (const from of ARMS)
      for (const to of ARMS)
        if (from !== to && !(crossing === 'oneway' && from === 'north'))
          drivesCleanly({ from: `${crossing}.${from}`, to: `${crossing}.${to}`, back: 110 }, `${from} to ${to}`);
  });

test('a careful driver gets no fault on any street of the test town', () => {
  for (const from of STREETS) drivesCleanly({ from }, from);
});

const acrossPriorityRoad = { from: 'yield.south', to: 'yield.north', back: 70 };
const NOT_TO_BLAME = [
  {
    when: 'brakes hard for the next car that follows the learner across',
    scene: acrossPriorityRoad,
    others: () => {
      Object.assign(car({ on: 'yield.south', to: 'yield.north', metres: 79, kmh: 30 }), { commit: true });
      return car({ on: 'yield.east', to: 'yield.west', metres: 165, kmh: 48 });
    },
    brakes: [-9, -6],
  },
  {
    when: 'has room enough and brakes gently',
    scene: acrossPriorityRoad,
    others: () => car({ on: 'yield.east', to: 'yield.west', metres: 170, kmh: 48 }),
    brakes: [-5, -3],
  },
  {
    when: 'comes too fast to the roundabout the learner is in',
    scene: { from: 'ring.south', to: 'ring.west', back: 70 },
    others: () => car({ on: 'ring.west', metres: 212, kmh: 40 }),
    brakes: [-9, -6],
  },
  {
    when: 'comes out of a side street and hits the learner on the priority road',
    scene: { from: 'yield.west', to: 'yield.east', back: 70, careful: { keepsBack: false } },
    others: () => Object.assign(car({ on: 'yield.south', to: 'yield.north', metres: 45, kmh: 30 }), { commit: true }),
    brakes: [-9, -6],
    faults: ['crash'],
  },
];

for (const { when, scene, others, brakes, faults = [] } of NOT_TO_BLAME)
  test(`the learner gets no right of way fault when another car ${when}`, () => {
    let other;
    let hardest = 0;
    const traffic = () => {
      other = others();
    };
    const act = () => {
      hardest = Math.min(hardest, other.acc);
    };
    assert.deepEqual(play({ ...scene, traffic, act }, { givesWay: false }).faults, faults);
    assert.ok(hardest >= brakes[0] && hardest <= brakes[1], 'the other car brakes with ' + hardest);
  });

test('every fault the examiner can give has a scene, or stands in the list of those without one', () => {
  const calls = faultCalls();
  const given = new Set([...Object.keys(FAULT_TITLES), ...calls.flatMap((c) => c.codes)]);
  const praised = new Set(calls.filter((c) => c.praise).flatMap((c) => c.codes));
  const blamed = new Set(calls.filter((c) => !c.praise).flatMap((c) => c.codes));
  const faults = [...given].filter((code) => blamed.has(code) || !praised.has(code));
  assert.ok(faults.length > 100, 'found ' + faults.length + ' fault codes');
  const played = new Set(SCENES.map((scene) => scene.fault));
  assert.deepEqual(
    faults.filter((code) => !played.has(code)).toSorted(),
    Object.keys(NO_SCENE_YET),
    'write a scene in test/helpers/examiner-scenes.js, and take the code off NO_SCENE_YET when it has one',
  );
  assert.ok(Object.keys(NO_SCENE_YET).length <= MOST_WITHOUT_SCENE, 'the list may only get shorter');
});
