import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultProgress, recordExamOutcome, recordLessonAttempt, skipOnboarding } from '../../js/core/learning.js';
import { LESSONS } from '../../js/data/lessons.js';
import { PLACES, PLACE_CITIES } from '../../js/data/places.js';
import { mapOf } from '../../js/core/place-maps.js';
import { SIM } from '../../js/core/state.js';
import { cityButtonLabel, homeView } from '../../js/ui/home.js';
import { chosenCity, rememberPlace } from '../../js/ui/seedui.js';
import { practiceItems } from '../../js/ui/practice-list.js';

const seasoned = skipOnboarding(defaultProgress());
const spot = (id) => ({ id, de: id, en: id, x: 0, z: 0, h: 0 });
const ALL_SPOTS = ['start', 'roundabout', 'light', 'rvl', 'zone30', 'main50', 'zebra', 'land'].map(spot);
const ids = (items) => items.map((i) => i.id);

test('a new learner starts with the intro, and free roam and the mock test are open too', () => {
  const view = homeView(defaultProgress());
  assert.ok(view.intro);
  assert.ok(view.text, 'one line says what the intro is');
  assert.ok(view.roam && view.exam);
  assert.equal(view.lesson, null);
  assert.equal(view.practice, null);
});

test('a returning learner chooses between free roam and the mock test, and each says what happens', () => {
  const view = homeView(seasoned);
  assert.equal(view.intro, false);
  assert.deepEqual(view.title, ['Wie möchtest du fahren?', 'How do you want to drive?']);
  assert.equal(view.text, null, 'nothing above the choices belongs to only one of them');
  const ready = PLACE_CITIES.filter(({ id }) => PLACES.some((place) => place.city === id && mapOf(place)));
  assert.ok(!ready.some(({ id }) => id === 'muenchen'), 'Munich has no map yet');
  assert.match(view.roam[0], new RegExp(`^${ready.length}\\u00a0Städte`), 'only cities with a map are counted');
  assert.match(view.roam[1], new RegExp(`^${ready.length}\\u00a0cities`));
  assert.deepEqual(view.exam, [
    'Du wählst die Stadt, der Prüfer sagt den Weg an. Bis zu 30\u00a0Min.',
    'Pick a city and follow the examiner. Up to 30\u00a0min.',
  ]);
  assert.ok(view.practice);
});

test('the city button names the city that every start screen offers first, and never one without a map', () => {
  const saved = { ...SIM.opt };
  const kept = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    value: { setItem() {}, getItem: () => null },
    configurable: true,
  });
  const name = () => homeView(seasoned).town;
  rememberPlace('bamberg-start');
  assert.deepEqual(name(), ['Bamberg', 'Bamberg']);
  for (const purpose of ['roam', 'exam', 'practice', 'city']) assert.equal(chosenCity(purpose).id, 'bamberg', purpose);
  rememberPlace('tuev-kalbach');
  assert.deepEqual(homeView(defaultProgress()).town, ['Frankfurt', 'Frankfurt'], 'also at the first visit');
  rememberPlace('dorf');
  assert.deepEqual(name(), ['Dorf', 'Village']);
  Object.assign(SIM.opt, { city: true, town: 'muenchen', place: 'muenchen' });
  assert.deepEqual(name(), ['Bamberg', 'Bamberg'], 'Munich has no map yet, so the nearest city stands there');
  SIM.opt.lang = 'de';
  assert.equal(cityButtonLabel(...name()), 'Stadt wechseln, jetzt Bamberg');
  SIM.opt.lang = 'en';
  assert.equal(cityButtonLabel(...name()), 'Change city, now Bamberg');
  Object.assign(SIM.opt, saved);
  if (kept) Object.defineProperty(globalThis, 'localStorage', kept);
  else delete globalThis.localStorage;
});

test('the lesson of the last fault is offered while it is open', () => {
  assert.equal(homeView(seasoned).lesson, null);

  const failed = recordExamOutcome(seasoned, { completed: true, verdict: 'fail', topFaultCode: 'sh', topFaultSev: 2 });
  assert.equal(homeView(failed).lesson.id, 'pull-out');
  const practised = recordLessonAttempt(failed, 'pull-out', { completed: true, serious: 0, minor: 0 });
  assert.equal(homeView(practised).lesson, null);
});

test('every lesson can be reached from the practice list, with its status', () => {
  const progress = recordLessonAttempt(seasoned, 'zone30', { completed: true, serious: 0, minor: 0 });
  const items = practiceItems({ spots: ALL_SPOTS, progress });
  for (const id of ids(items)) assert.match(id, /^(topic|lesson|spot):/);
  for (const id of ['spot:roam', 'spot:start', 'route'])
    assert.ok(!ids(items).includes(id), id + ' is a drive, not an exercise');
  for (const l of LESSONS) assert.ok(ids(items).includes('lesson:' + l.id), l.id);
  assert.deepEqual(ids(items).slice(-4), ['spot:roundabout', 'spot:zebra', 'spot:land', 'lesson:first-drive']);
  const status = (id) => items.find((i) => i.id === id).status;
  assert.deepEqual(status('lesson:zone30'), ['geübt', 'practised']);
  assert.equal(status('lesson:rvl'), null);
});

test('the practice list leaves out what this town does not have', () => {
  const items = practiceItems({ spots: [spot('start'), spot('zone30')], progress: seasoned });
  assert.deepEqual(ids(items), ['lesson:pull-out', 'lesson:zone30', 'lesson:first-drive']);
});
