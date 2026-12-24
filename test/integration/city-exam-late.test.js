import assert from 'node:assert/strict';
import { EX, EXAM_MAX_S } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { clock, inOffenbach, properEnd } from '../helpers/exam-checks.js';

inOffenbach(
  'a driver at two thirds of the usual speed gets a shorter way, not a cut-off exam: the country road and the emergency stop still happen',
  36,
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

const timesLeft = () => EX.faults.filter(({ code }) => code === 'nav').length;
const leavesFrom = (from, to, times) => EX.t > from && (EX.t < to || timesLeft() < times);

inOffenbach(
  'a driver who twice leaves the announced way for a minute still ends at a standstill in time',
  3,
  {
    each: () => {
      AP.astray = leavesFrom(200, 290, 1) || leavesFrom(520, 580, 2);
    },
  },
  (r) => {
    properEnd(r);
    assert.ok(r.end < EXAM_MAX_S + 60, `ended at ${clock(r.end)}`);
    assert.ok(r.wrongWays >= 2, `left the announced way ${r.wrongWays} times`);
    assert.ok(r.fastAt != null, 'the country road');
  },
);
