import test from 'node:test';
import assert from 'node:assert/strict';
import { LESSONS, LESSON_BY_ID } from '../../js/data/lessons.js';
import {
  defaultProgress,
  isOnboardingDone,
  lessonForFault,
  loadProgress,
  nextAfterDrive,
  progressSummary,
  recordDrive,
  recordExamOutcome,
  recordLessonAttempt,
  saveProgress,
  situationNeed,
  skillStatus,
  skipOnboarding,
} from '../../js/core/learning.js';
import { SIM } from '../../js/core/state.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { LESSON_RUN, lessonClear, lessonStart, lessonTick } from '../../js/ui/lesson-run.js';
import { useTown } from '../helpers/district.js';
import { learnIntro } from '../helpers/intro-learner.js';

test('new learners get a 2-minute controls intro and can skip it', () => {
  const prog = defaultProgress();
  assert.equal(isOnboardingDone(prog), false);
  const skipped = skipOnboarding(prog);
  assert.equal(isOnboardingDone(skipped), true);
});

test('completing onboarding is remembered and two clean runs earn mastery', () => {
  let prog = defaultProgress();
  prog = recordLessonAttempt(prog, 'first-drive', { completed: true, serious: 0, minor: 0 });
  assert.equal(isOnboardingDone(prog), true);
  assert.equal(skillStatus(prog, 'first-drive'), 'practised');

  prog = recordLessonAttempt(prog, 'first-drive', { completed: true, serious: 0, minor: 0 });
  assert.equal(skillStatus(prog, 'first-drive'), 'mastered');

  const incomplete = recordLessonAttempt(defaultProgress(), 'pull-out', { completed: false, serious: 0, minor: 0 });
  assert.equal(skillStatus(incomplete, 'pull-out'), 'open');
});

test('incomplete exams never count as passes and one minor exam fault does not reduce completed foundations', () => {
  let prog = defaultProgress();
  for (const l of LESSONS) prog = recordLessonAttempt(prog, l.id, { completed: true, serious: 0, minor: 0 });

  const aborted = recordExamOutcome(prog, { completed: false, verdict: 'pass', topFaultCode: null, topFaultSev: 0 });
  assert.equal(aborted.examsPassed, 0);
  assert.equal(aborted.examsTaken, 0);

  const minorPass = recordExamOutcome(prog, {
    completed: true,
    verdict: 'pass',
    topFaultCode: 'speed1',
    topFaultSev: 1,
  });
  assert.equal(minorPass.examsPassed, 1);
  assert.equal(progressSummary(minorPass).done, LESSONS.length);
  assert.equal(skillStatus(minorPass, 'zone30'), 'practised');

  const failed = recordExamOutcome(prog, { completed: true, verdict: 'fail', topFaultCode: 'sh', topFaultSev: 2 });
  assert.equal(lessonForFault('sh'), 'pull-out');
  assert.equal(lessonForFault('shoulder'), null);
  assert.equal(progressSummary(failed).done, LESSONS.length);
});

test('the intro is done with its last step, and leaving it at once shows no result', () => {
  const prevState = SIM.state;
  let results = 0;
  try {
    SIM.state = 'drive';
    useTown('offenbach');
    lessonStart(LESSONS[0], 0);
    learnIntro({
      each: (I) => {
        lessonTick(P, EX, () => results++);
        assert.equal(LESSON_RUN.done, I.done, I.task);
      },
    });
    assert.equal(LESSON_RUN.done, true);
    lessonClear();
    assert.equal(LESSON_RUN.timer, null);
    assert.equal(results, 0);
  } finally {
    lessonClear();
    SIM.state = prevState;
  }
});

test('moving off counts only with the indicator and a look over the shoulder', () => {
  const prevState = SIM.state;
  const car = (ind) => ({ v: 6, throttle: 0.4, hand: false, ind });
  try {
    SIM.state = 'drive';
    lessonStart(LESSON_BY_ID['pull-out'], 0);
    lessonTick(car(0), { dist: 200 }, () => {});
    assert.equal(LESSON_RUN.done, false);
    LESSON_RUN.sawLook = true;
    lessonTick(car(-1), { dist: 200 }, () => {});
    assert.equal(LESSON_RUN.done, true);
  } finally {
    lessonClear();
    SIM.state = prevState;
  }
});

const ALL_DONE = LESSONS.reduce(
  (p, l) => recordLessonAttempt(p, l.id, { completed: true, serious: 0, minor: 0 }),
  defaultProgress(),
);

const FIRST_DRIVE = { kind: 'lesson', lessonId: 'first-drive', clean: true };
const AFTER_DRIVE = [
  ['first drive', FIRST_DRIVE, 'hints', 'roam'],
  ['first drive again', { ...FIRST_DRIVE, progress: { ...defaultProgress(), hintsFirst: false } }, 'roam', 'exam'],
  ['intro, ended early', { kind: 'lesson', lessonId: 'first-drive', clean: false }, 'retry', 'roam'],
  ['lesson, clean', { kind: 'lesson', lessonId: 'pull-out', clean: true }, 'lesson:zone30', 'exam'],
  ['lesson, clean, none open', { kind: 'lesson', lessonId: 'rvl', clean: true, progress: ALL_DONE }, 'exam', 'choose'],
  ['lesson, with faults', { kind: 'lesson', lessonId: 'rvl', clean: false, topFault: 'row' }, 'retry', 'choose'],
  ['mock test failed, lesson known', { kind: 'exam', verdict: 'fail', topFault: 'sh' }, 'lesson:pull-out', 'exam'],
  ['mock test borderline, lesson known', { kind: 'exam', verdict: 'border', topFault: 'red' }, 'lesson:lights', 'exam'],
  ['mock test failed, no lesson', { kind: 'exam', verdict: 'fail', topFault: 'train' }, 'exam', 'same'],
  ['mock test passed', { kind: 'exam', verdict: 'pass', topFault: 'speed1' }, 'exam', 'same'],
  ['mock test ended early', { kind: 'exam', verdict: 'fail', incomplete: true, topFault: 'sh' }, 'exam', 'same'],
  ['free practice, lesson known', { kind: 'free', topFault: 'row' }, 'continue', 'lesson:rvl'],
  ['free practice, no lesson', { kind: 'free' }, 'continue', 'exam'],
];

for (const [name, drive, main, second] of AFTER_DRIVE)
  test(`after a drive the next step fits the result: ${name}`, () => {
    assert.deepEqual(nextAfterDrive({ progress: defaultProgress(), ...drive }), { main, second });
  });

test('after the examiner stopped a mock test the learner can keep driving first', () => {
  const stopped = { kind: 'exam', verdict: 'fail', topFault: 'speed3', canGoOn: true, progress: defaultProgress() };
  assert.deepEqual(nextAfterDrive(stopped), { main: 'driveOn', second: 'exam' });
  assert.deepEqual(nextAfterDrive({ ...stopped, places: 2 }), { main: 'driveOn', second: 'again:0' });
});

test('no drive other than the intro ever leads back to the intro', () => {
  for (const [name, drive] of AFTER_DRIVE) {
    const next = nextAfterDrive({ progress: defaultProgress(), ...drive });
    assert.ok(!Object.values(next).includes('lesson:first-drive'), name);
  }
});

test('a place without a mock test is never offered one after practice', () => {
  for (const drive of [
    { kind: 'lesson', lessonId: 'first-drive', clean: true },
    { kind: 'lesson', lessonId: 'rvl', clean: true, progress: ALL_DONE },
    { kind: 'free' },
  ]) {
    const next = nextAfterDrive({ progress: defaultProgress(), ...drive, hasExamRoute: false });
    assert.ok(!['exam', 'hints'].some((id) => Object.values(next).includes(id)), JSON.stringify(next));
    assert.notEqual(next.main, next.second);
  }
});

test('any drive of 500 m or more counts as knowing the controls', () => {
  assert.equal(isOnboardingDone(recordDrive(defaultProgress(), 499, [])), false);
  assert.equal(isOnboardingDone(recordDrive(defaultProgress(), 500, [])), true);
});

const [WRONG, WELL, APART] = ['missed', 'met', 'apart'].map((state) => [{ id: 'bikeRight', state }]);
const OTHER = [{ id: 'turnPeds', state: 'met' }];
const afterDrives = (...drives) => drives.reduce((progress, done) => recordDrive(progress, 0, done), defaultProgress());
const needOf = (progress, done = []) => situationNeed(progress, 'bikeRight', done);
const falls = (list) => list.every((x, i) => i === 0 || x < list[i - 1]);

test('a traffic situation that went wrong is needed most, then one never met, and least of all one that went well three times', () => {
  const histories = [[WRONG, OTHER], [], [WELL, OTHER], [WELL, WELL, WELL, OTHER]];
  const needs = histories.map((drives) => needOf(afterDrives(...drives)));
  assert.ok(falls(needs), needs.join(' '));
  assert.equal(needOf(afterDrives(WELL, WELL, WELL, WRONG, OTHER)), needs[0]);
});

test('the same traffic situation does not come again too soon', () => {
  const earlier = afterDrives(WRONG, OTHER);
  const needs = [needOf(earlier), needOf(afterDrives(WRONG)), needOf(earlier, WRONG)];
  assert.ok(falls(needs), needs.join(' '));
});

test('a traffic situation that did not really take place does not count', () => {
  assert.deepEqual(afterDrives(APART), defaultProgress());
  assert.equal(needOf(defaultProgress(), APART), needOf(defaultProgress()));
});

test('the first mock test comes with hints only for a player who has not driven before', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, text) => store.set(key, text) };
  const hintsFirst = (saved) => {
    store.set('fahrsimLearn', JSON.stringify(saved));
    return loadProgress().hintsFirst;
  };
  try {
    assert.equal(loadProgress().hintsFirst, true, 'nothing is stored yet');
    for (const old of [{ onboardingDone: true }, { examsTaken: 1 }, { skills: { 'first-drive': { completed: 1 } } }])
      assert.equal(hintsFirst(old), false, JSON.stringify(old));
    assert.equal(hintsFirst(skipOnboarding(defaultProgress())), true, 'skipping keeps the hints');
    assert.equal(hintsFirst({ ...defaultProgress(), hintsFirst: false }), false);
    assert.equal(hintsFirst({ hintsFirst: 'x' }), true);
  } finally {
    delete globalThis.localStorage;
  }
});

test('how traffic situations went is part of the learning progress and is gone when that is deleted', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, text) => store.set(key, text) };
  try {
    const progress = afterDrives(WELL, WRONG, OTHER);
    saveProgress(progress);
    assert.deepEqual(loadProgress(), progress);
    assert.deepEqual([...store.keys()], ['fahrsimLearn']);

    const broken = { situations: { bikeRight: 99, turnPeds: 'x' }, lastSituations: [7, 'bikeRight'] };
    store.set('fahrsimLearn', JSON.stringify(broken));
    const { situations, lastSituations } = loadProgress();
    assert.deepEqual({ situations, lastSituations }, { situations: { bikeRight: 3 }, lastSituations: ['bikeRight'] });

    store.clear();
    assert.deepEqual(loadProgress(), defaultProgress());
  } finally {
    delete globalThis.localStorage;
  }
});
