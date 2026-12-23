import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { CALM_START_S, EX, calmStart } from '../../js/sim/examiner.js';
import { STREET } from '../../js/sim/street-events.js';
import { closeCity } from '../helpers/exam-drive.js';
import { DT, useTown } from '../helpers/district.js';

const STAGED = /^(sit_|door|ball|pullout|rvlcar|bikeRight|zebraTurn)/;
const staged = () => [
  ...Object.keys(EX.seen).filter((key) => STAGED.test(key)),
  ...(TRAFFIC_EVENTS.some((key) => EX[key]) ? ['event'] : []),
  ...(STREET.van ? ['van'] : []),
];
const TRAFFIC_EVENTS = ['sit', 'doorEv', 'pullEv', 'ballEv'];

for (const { id } of CITIES)
  test(`the first minute of a mock test in ${id} has no staged situation and no exercise`, () => {
    try {
      for (const seed of [1, 2, 3]) {
        useTown(id, seed);
        startSimDrive('demo');
        assert.ok(calmStart(), 'calm before the car has pulled out');
        while (!EX.started && EX.t < 120) driveStep(DT, {}, null);
        const from = EX.pullOutT;
        while (EX.t < from + CALM_START_S - 1) {
          assert.ok(calmStart());
          driveStep(DT, {}, null);
          assert.deepEqual(staged(), [], `${id} seed ${seed} at ${EX.t.toFixed(0)} s`);
          assert.equal(EX.task, null, `${id} seed ${seed}: an exercise at ${EX.t.toFixed(0)} s`);
        }
        while (EX.t < from + CALM_START_S + 0.1) driveStep(DT, {}, null);
        assert.equal(calmStart(), false);
      }
    } finally {
      closeCity();
    }
  });

test('a practice drive is not kept calm, so that its situation comes at once', () => {
  useTown(CITIES[0].id);
  try {
    startSimDrive('free', true);
    assert.equal(calmStart(), false);
    assert.ok(MAP.built);
  } finally {
    closeCity();
  }
});
