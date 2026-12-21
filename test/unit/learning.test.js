import test from 'node:test';
import assert from 'node:assert/strict';
import { LESSONS } from '../../js/data/lessons.js';
import {
  defaultProgress,
  lessonForFault,
  progressSummary,
  recordExamOutcome,
  recordLessonAttempt,
  recommendNext,
  skillStatus,
} from '../../js/core/learning.js';
import { SIM } from '../../js/core/state.js';
import { LESSON_RUN, lessonClear, lessonStart, lessonTick } from '../../js/ui/lesson-run.js';

test('new learners start with a 1-minute guided first drive instead of a strict exam', () => {
  const prog = defaultProgress();
  const rec = recommendNext(prog, { hasExamRoute: true });
  assert.equal(rec.kind, 'lesson');
  assert.equal(rec.lessonId, 'first-drive');
  assert.equal(rec.minutes, 1);
});

test('completing lessons advances the path and two clean runs earn mastery', () => {
  let prog = defaultProgress();
  prog = recordLessonAttempt(prog, 'first-drive', { completed: true, serious: 0, minor: 0 });
  assert.equal(skillStatus(prog, 'first-drive'), 'practised');
  assert.equal(recommendNext(prog).lessonId, 'pull-out');
  assert.deepEqual(recommendNext(prog).kicker, ['Schritt 2 von 6', 'Step 2 of 6']);

  prog = recordLessonAttempt(prog, 'first-drive', { completed: true, serious: 0, minor: 0 });
  assert.equal(skillStatus(prog, 'first-drive'), 'mastered');

  const incomplete = recordLessonAttempt(defaultProgress(), 'pull-out', { completed: false, serious: 0, minor: 0 });
  assert.equal(skillStatus(incomplete, 'pull-out'), 'open');
});

test('incomplete exams never count as passes and one minor exam fault does not reduce completed foundations', () => {
  let prog = defaultProgress();
  for (const l of LESSONS) prog = recordLessonAttempt(prog, l.id, { completed: true, serious: 0, minor: 0 });
  assert.equal(recommendNext(prog, { hasExamRoute: true }).kind, 'exam');
  assert.equal(recommendNext(prog, { hasExamRoute: false }).kind, 'lesson');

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
  const next = recommendNext(failed, { hasExamRoute: true });
  assert.equal(next.kind, 'lesson');
  assert.equal(next.lessonId, 'pull-out');
  assert.equal(next.reason, 'review');
  assert.equal(progressSummary(failed).done, LESSONS.length);
});

test('first-drive braking phase completes cleanly without deadlock and pull-out requires signal and look', () => {
  const prevState = SIM.state;
  try {
    SIM.state = 'drive';
    const first = LESSONS[0];
    lessonStart(first, 0);
    let completed = false;
    lessonTick({ v: 0, throttle: 0, brakeIn: 0, hand: true, ind: 0 }, { dist: 0 }, 0.1, () => {
      completed = true;
    });
    assert.equal(LESSON_RUN.phase, 'start');
    lessonTick({ v: 3, throttle: 0.4, brakeIn: 0, hand: false, ind: 0 }, { dist: 15 }, 0.1, () => {
      completed = true;
    });
    assert.equal(LESSON_RUN.phase, 'drive');
    lessonTick({ v: 5, throttle: 0.2, brakeIn: 0, hand: false, ind: 0 }, { dist: 37 }, 0.1, () => {
      completed = true;
    });
    assert.equal(LESSON_RUN.phase, 'brake');
    lessonTick({ v: 0.1, throttle: 0, brakeIn: 0.5, hand: false, ind: 0 }, { dist: 38 }, 0.1, () => {
      completed = true;
    });
    assert.equal(LESSON_RUN.done, true);
    lessonClear();
    assert.equal(completed, false);

    const pull = LESSONS[1];
    lessonStart(pull, 0);
    lessonTick({ v: 6, throttle: 0.4, brakeIn: 0, hand: false, ind: 0 }, { dist: 200 }, 0.1, () => {});
    assert.equal(LESSON_RUN.done, false, 'pull-out must not pass without indicator and look');
    LESSON_RUN.sawLook = true;
    lessonTick({ v: 6, throttle: 0.4, brakeIn: 0, hand: false, ind: -1 }, { dist: 200 }, 0.1, () => {});
    assert.equal(LESSON_RUN.done, true);
    lessonClear();
  } finally {
    lessonClear();
    SIM.state = prevState;
  }
});
