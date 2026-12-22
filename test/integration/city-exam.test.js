import test from 'node:test';
import assert from 'node:assert/strict';
import { EX, EXAM_MAX_S } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { closeCity, driveExam } from '../helpers/exam-drive.js';

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const inOffenbach = (name, seed, options, check) =>
  test(name, () => {
    try {
      check(driveExam(seed, options));
    } finally {
      closeCity();
      AP.astray = false;
    }
  });
const properEnd = (r) => {
  assert.equal(r.crash, null, 'crash: ' + r.crash);
  assert.equal(r.phase, 'done', `not finished at ${clock(r.end)}`);
  assert.deepEqual(r.serious, []);
  assert.ok(r.speedAtEnd < 0.1, `cut off at ${Math.round(r.speedAtEnd * 3.6)} km/h`);
};

for (const seed of [1, 2, 3, 4, 5, 6])
  inOffenbach(
    `the 20-minute exam in Offenbach, seed ${seed}: town, a 30 zone, a country road and every planned task before the time is up`,
    seed,
    {},
    (r) => {
      properEnd(r);
      assert.ok(r.end < EXAM_MAX_S, `ended at ${clock(r.end)}`);
      assert.ok(r.end > EXAM_MAX_S * 0.55, `over already at ${clock(r.end)}`);
      assert.ok(r.townMetres > 1500, `${Math.round(r.townMetres)} m on streets with 50 km/h`);
      assert.ok(r.zoneAt != null && r.zoneMetres > 400, `${Math.round(r.zoneMetres)} m in a 30 zone`);
      assert.ok(r.fastSeconds >= 50, `${Math.round(r.fastSeconds)} s of faster driving on a country road`);
      assert.ok(r.planned.includes('gb') && r.planned.length >= 2, 'planned: ' + r.planned);
      assert.deepEqual(r.done, r.planned, 'every planned task was driven');
      assert.equal(r.left, 0, 'the drive ended with its last task');
      assert.equal(r.note, null);
    },
  );

inOffenbach(
  'a driver at two thirds of the usual speed gets a shorter way, not a cut-off exam: the country road and the emergency stop still happen',
  3,
  {
    each: () => {
      if (!AP.g) return;
      const again = EX.clock.again && EX.task?.type === 'gb';
      AP.g.v0f = again ? 0.93 : 0.62;
    },
  },
  (r) => {
    properEnd(r);
    assert.ok(r.end < EXAM_MAX_S + 60, `ended at ${clock(r.end)}`);
    assert.ok(r.fastAt != null && r.fastSeconds >= 30, 'the country road');
    assert.ok(r.said.includes('Die Gefahrbremsung holen wir später nach. Bitte fahren Sie weiter.'));
    assert.ok(r.done.includes('gb'), 'the second try at the emergency stop');
  },
);

inOffenbach(
  'a driver who twice leaves the announced way for a minute still ends at a standstill in time',
  3,
  {
    each: () => {
      AP.astray = (EX.t > 200 && EX.t < 290) || (EX.t > 520 && EX.t < 580);
    },
  },
  (r) => {
    properEnd(r);
    assert.ok(r.end < EXAM_MAX_S + 60, `ended at ${clock(r.end)}`);
    assert.ok(r.wrongWays >= 2, `left the announced way ${r.wrongWays} times`);
    assert.ok(r.fastAt != null, 'the country road');
  },
);
