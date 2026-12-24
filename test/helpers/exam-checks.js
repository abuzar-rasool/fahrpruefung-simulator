import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAM_MAX_S } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { closeCity, driveExam } from './exam-drive.js';
import { assertFair } from './road-watch.js';

export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const inOffenbach = (name, seed, options, check) =>
  test(name, () => {
    try {
      check(driveExam(seed, options));
    } finally {
      closeCity();
      AP.astray = false;
    }
  });
export const properEnd = (r) => {
  assert.equal(r.crash, null, 'crash: ' + r.crash);
  assert.equal(r.phase, 'done', `not finished at ${clock(r.end)}`);
  assert.deepEqual(r.serious, []);
  assert.equal(r.said.at(-1), 'Danke. Damit ist die Prüfungsfahrt beendet.');
  assert.ok(!r.said.includes('Bitte wenden Sie, sobald es möglich ist.'), 'asked to turn round');
  assertFair(r.road);
  assert.ok(r.speedAtEnd < 0.1, `cut off at ${Math.round(r.speedAtEnd * 3.6)} km/h`);
};

export const completeExam = (seed) =>
  inOffenbach(
    `the exam in Offenbach, seed ${seed}: town, a 30 zone, a fast road and every planned task before the time is up`,
    seed,
    {},
    (r) => {
      properEnd(r);
      assert.ok(r.end < EXAM_MAX_S, `ended at ${clock(r.end)}`);
      assert.ok(r.end > EXAM_MAX_S * 0.55, `over already at ${clock(r.end)}`);
      assert.ok(r.townMetres > 1500, `${Math.round(r.townMetres)} m on streets with 50 km/h`);
      assert.ok(r.zoneAt != null && r.zoneMetres > 400, `${Math.round(r.zoneMetres)} m in a 30 zone`);
      if (r.autobahn) assert.ok(r.fastest > 78, `at most ${Math.round(r.fastest)} km/h on the Autobahn`);
      else assert.ok(r.fastSeconds >= 50, `${Math.round(r.fastSeconds)} s of faster driving on a country road`);
      assert.ok(r.planned.includes('gb') && r.planned.length >= 2, 'planned: ' + r.planned);
      assert.deepEqual(r.done, r.planned, 'every planned task was driven');
      assert.equal(r.left, 0, 'the drive ended with its last task');
      assert.equal(r.note, null);
    },
  );
