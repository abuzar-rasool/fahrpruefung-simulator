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

test('a new learner starts with the intro, and free roam and the mock test are open too', () => {
  const view = homeView(defaultProgress(), { where });
  assert.ok(view.intro);
  assert.ok(view.text, 'one line says what the intro is');
  assert.ok(view.roam && view.exam);
  assert.equal(view.lesson, null);
  assert.equal(view.practice, false);
});

test('a returning learner chooses between free roam and the mock test, and each says what happens', () => {
  const view = homeView(seasoned, { where });
  assert.equal(view.intro, false);
  assert.deepEqual(view.title, ['Wie möchtest du fahren?', 'How do you want to drive?']);
  assert.equal(view.text, null, 'nothing above the choices belongs to only one of them');
  assert.match(view.roam[0], /Karte/);
  assert.match(view.roam[1], /map/);
  assert.deepEqual(view.exam, [
    'Bis zu 30\u00a0Min in Offenbach. Der Prüfer sagt den Weg an.',
    'Up to 30\u00a0min in Offenbach. The examiner gives directions.',
  ]);
  assert.ok(view.practice);
});

test('the lesson of the last fault is offered while it is open', () => {
  assert.equal(homeView(seasoned, { where }).lesson, null);

  const failed = recordExamOutcome(seasoned, { completed: true, verdict: 'fail', topFaultCode: 'sh', topFaultSev: 2 });
  assert.equal(homeView(failed, { where }).lesson.id, 'pull-out');
  const practised = recordLessonAttempt(failed, 'pull-out', { completed: true, serious: 0, minor: 0 });
  assert.equal(homeView(practised, { where }).lesson, null);
});

test('a place without a mock test does not offer one', () => {
  const view = homeView(seasoned, { hasExam: false, where });
  assert.equal(view.exam, null);
  assert.ok(view.roam && view.practice);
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
