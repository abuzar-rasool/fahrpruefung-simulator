import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultProgress, recordExamOutcome, recordLessonAttempt, skipOnboarding } from '../../js/core/learning.js';
import { LESSONS } from '../../js/data/lessons.js';
import { homeView } from '../../js/ui/home.js';
import { practiceItems } from '../../js/ui/free-picker.js';
import { ALL_PLACES, placeIn } from '../../js/ui/places.js';

const where = ['in Offenbach', 'in Offenbach'];
const seasoned = skipOnboarding(defaultProgress());
const spot = (id) => ({ id, de: id, en: id, x: 0, z: 0, h: 0 });
const ALL_SPOTS = ['start', 'roundabout', 'light', 'rvl', 'zone30', 'main50', 'zebra', 'land'].map(spot);
const ids = (items) => items.map((i) => i.id);

test('a new learner sees the intro and nothing else to choose', () => {
  const view = homeView(defaultProgress(), { where });
  assert.equal(view.kind, 'lesson');
  assert.equal(view.lessonId, 'first-drive');
  assert.deepEqual(view.main, ['Einführung starten', 'Start the intro']);
  assert.equal(view.lesson, null);
  assert.equal(view.practice, false);
});

test('a returning learner gets the mock test, and the lesson of the last fault while it is open', () => {
  const calm = homeView(seasoned, { where });
  assert.equal(calm.kind, 'exam');
  assert.match(calm.text[0], /in Offenbach\. Der Prüfer/);
  assert.equal(calm.lesson, null);
  assert.ok(calm.practice);

  const failed = recordExamOutcome(seasoned, { completed: true, verdict: 'fail', topFaultCode: 'sh', topFaultSev: 2 });
  assert.equal(homeView(failed, { where }).lesson.id, 'pull-out');
  const practised = recordLessonAttempt(failed, 'pull-out', { completed: true, serious: 0, minor: 0 });
  assert.equal(homeView(practised, { where }).lesson, null);
});

test('a place without a mock test says so and leads to the practice list', () => {
  const view = homeView(seasoned, { hasExam: false, where });
  assert.equal(view.kind, 'practice');
  assert.deepEqual(view.text, [
    'In Offenbach gibt es noch keine Probeprüfung.',
    'There is no mock test in Offenbach yet.',
  ]);
  assert.equal(view.practice, false, 'the main button already leads there');
  for (const key of ALL_PLACES) for (const text of placeIn(key)) assert.match(text, /^(in|im) \S/, key);
});

test('every lesson can be reached from the practice list, with its status', () => {
  const progress = recordLessonAttempt(seasoned, 'zone30', { completed: true, serious: 0, minor: 0 });
  const items = practiceItems({ spots: ALL_SPOTS, hasRoute: true, progress });
  assert.deepEqual(ids(items).slice(0, 2), ['spot:roam', 'route']);
  for (const l of LESSONS) assert.ok(ids(items).includes('lesson:' + l.id), l.id);
  assert.deepEqual(ids(items).slice(-4), ['spot:roundabout', 'spot:zebra', 'spot:land', 'lesson:first-drive']);
  const status = (id) => items.find((i) => i.id === id).status;
  assert.deepEqual(status('lesson:zone30'), ['geübt', 'practised']);
  assert.equal(status('lesson:rvl'), null);
});

test('the practice list leaves out what this town does not have', () => {
  const items = practiceItems({ spots: [spot('start'), spot('zone30')], hasRoute: false, progress: seasoned });
  assert.deepEqual(ids(items), ['spot:roam', 'lesson:pull-out', 'lesson:zone30', 'lesson:first-drive']);
});
