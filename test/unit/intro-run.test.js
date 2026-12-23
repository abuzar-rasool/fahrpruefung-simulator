import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { jumpToSpot, startSimDrive } from '../../js/sim/drive.js';
import { EX, fadeLevel } from '../../js/sim/examiner.js';
import { INTRO } from '../../js/sim/intro-run.js';
import { P } from '../../js/sim/player.js';
import { TR } from '../../js/sim/traffic.js';
import { discoverSpots } from '../../js/sim/spots.js';
import { DISTRICTS, useTown } from '../helpers/district.js';
import { town } from '../helpers/game.js';
import { learnIntro, startIntro } from '../helpers/intro-learner.js';

const TASKS = 'gas left right lane stop indL count offL indR offR shL shR turn'.split(' ');
const tasksOf = (log) => log.map(([, task]) => task);

function boxTown(seed) {
  Object.assign(MAP, { town: 'auto', city: false, cityOnly: false, built: false });
  SIM.opt.townStyle = 'auto';
  town(seed);
}

test('a new player gets through the intro in every city, one thing after the other and without a fault', () => {
  for (const id of ['offenbach', ...DISTRICTS]) {
    useTown(id);
    const { I, seconds, log, faults } = learnIntro();
    assert.ok(I.done, `${id}: ${tasksOf(log).at(-1)}`);
    assert.deepEqual(tasksOf(log), TASKS, id);
    assert.ok(seconds > 30 && seconds < 120, `${id}: ${seconds.toFixed(0)} s`);
    assert.equal(faults, 0, id);
  }
});

test('the intro works on small invented towns, with a manual gearbox and for a slow player who holds keys down', () => {
  for (const seed of [3, 7]) {
    boxTown(seed);
    assert.ok(learnIntro().I.done, 'town ' + seed);
  }
  assert.ok(learnIntro({ trans: 'manual' }).I.done, 'manual gearbox');
  const slow = learnIntro({ delay: 0.7, tap: 0.4 });
  assert.ok(slow.I.done);
  assert.ok(tasksOf(slow.log).length >= TASKS.length);
});

test('the next thing only comes after the player has managed the one before', () => {
  boxTown(3);
  for (const cue of ['gas', 'left', 'right', 'stop', 'indL', 'offL', 'indR', 'offR', 'shL', 'shR']) {
    const { I, log } = learnIntro({ ignores: [cue], watchesRoad: !['left', 'right'].includes(cue), seconds: 45 });
    assert.equal(I.done, false, cue);
    assert.equal(TASKS[Math.max(...tasksOf(log).map((task) => TASKS.indexOf(task)))], cue);
  }
});

test('running out of road or standing still by itself does not count as braking', () => {
  boxTown(3);
  let stood = 0;
  const { I, log } = learnIntro({
    ignores: ['stop'],
    seconds: 60,
    each: () => {
      if (P.v < 0.05) stood++;
    },
  });
  assert.ok(stood > 0, 'the car was put back and stood still');
  assert.ok(!tasksOf(log).includes('indL'));
  assert.equal(I.done, false);
});

test('the car waits at the junction until the player has signalled for 3 s and looked over the shoulder', () => {
  boxTown(3);
  for (const cue of ['turn:indL', 'turn:shL']) {
    let nearest = Infinity;
    const { I } = learnIntro({ ignores: [cue], seconds: 75, each: (now) => (nearest = Math.min(nearest, now.room)) });
    assert.equal(I.task, 'turn', cue);
    assert.equal(I.done, false, cue);
    assert.ok(I.held && P.v < 0.1 && nearest > 2, `${cue}: ${nearest.toFixed(1)} m`);
    assert.equal(cue, 'turn:' + I.cue, 'and the prompt still says what is missing');
  }
});

test('after a crash the car stands on the line again, the same task goes on and no fault is noted', () => {
  boxTown(3);
  const I = startIntro();
  let crashedAt = null;
  const run = learnIntro({
    each: (now, t) => {
      if (now.task === 'lane' && crashedAt == null) {
        crashedAt = t;
        EX.crash = { de: 'Kollision', en: 'Collision', t: EX.t };
      } else if (crashedAt != null && t < crashedAt + 0.1) {
        assert.equal(EX.crash, null, 'no crash screen');
        assert.equal(now.task, 'lane');
        assert.ok(fadeLevel() > 0.8, 'the jump happens in the dark');
      }
    },
  });
  assert.notEqual(INTRO.now, I, 'every start is a new run');
  assert.ok(crashedAt != null && run.I.done);
  assert.equal(run.faults, 0);
});

test('the instructor steers along only after a failed try and only until that thing is managed', () => {
  boxTown(3);
  const helped = new Set();
  const swerves = learnIntro({ delay: 0.5, tap: 0.4, each: (I) => I.helped && helped.add(I.task) });
  assert.ok(swerves.I.done);
  assert.ok(helped.has('lane'), 'a player who holds the key too long needs it');
  assert.ok(!helped.has('stop'));
  const careful = learnIntro({ delay: 0.25, tap: 0.2, each: (I) => assert.equal(I.helped, false) });
  assert.ok(careful.I.done);
});

test('the intro street is empty, and traffic and the examiner come back with the next drive', () => {
  boxTown(3);
  startIntro();
  assert.equal(TR.veh.length, 0);
  assert.equal(TR.density, 0);
  assert.equal(EX.quiet, true);
  const elsewhere = discoverSpots(MAP).find((s) => s.id === 'zone30');
  assert.ok(jumpToSpot(elsewhere));
  assert.deepEqual([INTRO.now, EX.quiet, TR.density], [null, false, +SIM.cond.dens]);

  startIntro();
  startSimDrive('free', true, elsewhere);
  assert.deepEqual([INTRO.now, EX.quiet], [null, false]);
  assert.ok(TR.veh.length > 0);
});
