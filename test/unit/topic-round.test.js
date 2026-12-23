import test from 'node:test';
import assert from 'node:assert/strict';
import {
  lastRound,
  loadProgress,
  nextAfterDrive,
  recordTopicRound,
  rememberRound,
  saveProgress,
  skillStatus,
  topicSkill,
} from '../../js/core/learning.js';
import { chooseRound, enoughPlaces, minutesFor, roundResult } from '../../js/core/topic-round.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32 } from '../../js/core/util.js';
import { TOPICS } from '../../js/data/topics.js';
import { EX } from '../../js/sim/examiner.js';
import { judgePlace, runInit, runStep } from '../../js/sim/topic-run.js';
import { lessonAgain, noteResult, openTopicRound, recordRound, topicLesson } from '../../js/ui/again.js';
import { LESSON_RUN, lessonCard, lessonClear, lessonStart, lessonTick } from '../../js/ui/lesson-run.js';
import { placeOutcome, topicVerdict } from '../../js/ui/verdict.js';

const place = (i, more = {}) => ({ id: 'p' + i, site: 's' + i, kind: i % 2 ? 'left' : 'straight', secs: 45, ...more });
const some = (n, more) => Array.from({ length: n }, (_, i) => place(i, more));
const ids = (round) => round.map(({ id }) => id).sort();

test('a session has four or five different places and lasts 5 to 10 minutes', () => {
  const places = some(12);
  for (let seed = 0; seed < 50; seed++) {
    const round = chooseRound(places, mulberry32(seed));
    assert.ok(round.length >= 4 && round.length <= 5);
    assert.equal(new Set(round.map(({ site }) => site)).size, round.length);
    assert.equal(new Set(round.map(({ kind }) => kind)).size, 2, 'different kinds of place');
  }
  assert.ok(minutesFor(places) >= 5 && minutesFor(places) <= 10);
});

test('another seed takes other places, the same seed the same, and never the last set again', () => {
  for (const places of [some(3), some(4), some(8), some(24)]) {
    const sets = new Set();
    let last = [];
    for (let seed = 0; seed < 60; seed++) {
      const round = ids(chooseRound(places, mulberry32(seed), last));
      assert.deepEqual(round, ids(chooseRound(places, mulberry32(seed), last)));
      assert.notDeepEqual(round, last);
      sets.add(round.join());
      last = round;
    }
    assert.ok(sets.size >= 2, `${places.length} places gave ${sets.size} sets`);
  }
});

test('a session has at most one long drive, at its end', () => {
  const places = [...some(4), ...some(2, { secs: 240 }).map((q, i) => ({ ...q, id: 'l' + i, site: 'l' + i }))];
  const long = [];
  for (let seed = 0; seed < 20; seed++) {
    const round = chooseRound(places, mulberry32(seed));
    assert.ok(round.slice(0, -1).every(({ secs }) => secs < 100));
    long.push(round.at(-1).secs > 100);
  }
  assert.ok(long.includes(true));
});

test('two places at one junction are not enough for a topic', () => {
  assert.equal(enoughPlaces(some(3)), true);
  assert.equal(enoughPlaces([place(1), place(2), place(3, { site: 's2' })]), false);
});

const road = { id: 'b', oneway: false, trimA: 0, trimB: 0, len: 100 };
const car = (id, es) => ({ e: { ...road, id }, dir: 0, es, jx: null });
const target = { id: 'x', kind: 'left', way: ['a', 'b'], finish: { edge: 'b', dir: 0, s: 50 }, name: ['Ort', 'Place'] };

function drive(...steps) {
  const run = runInit(target);
  Object.assign(EX, { faults: [], dist: 0, plan: [], phase: 'drive' });
  for (const [id, es, dist] of steps) {
    EX.dist = dist;
    if (runStep(run, car(id, es))) break;
  }
  return run;
}
const fault = (sev, code = 'ind') => ({ code, sev, t: 1, de: 'Blinker vergessen', en: 'No indicator' });

test('a place is done when the learner drives the shown way to its end without a fault', () => {
  const run = drive(['a', 10, 10], ['b', 20, 120], ['b', 60, 160]);
  assert.equal(run.done, true);
  assert.equal(judgePlace(run, []).state, 'done');
  assert.equal(judgePlace(run, [fault(0)]).state, 'done', 'praise is no fault');
  assert.equal(judgePlace(run, [fault(1)]).state, 'nearly');
  assert.equal(judgePlace(run, [fault(1), fault(2, 'sh')]).fault.code, 'sh');
  assert.equal(judgePlace(run, [fault(2)]).state, 'fault');
});

test('another way or an early end is not done, and the place ends by itself soon after', () => {
  const lost = drive(['a', 10, 10], ['z', 10, 100], ['z', 50, 120], ['z', 90, 160]);
  assert.equal(lost.done, true);
  assert.equal(judgePlace(lost, []).state, 'way');
  assert.equal(judgePlace(drive(['a', 10, 10]), []).state, 'open');
});

test('the result says in one line why it went well or not', () => {
  const lesson = topicLesson('rvl', target, 0, 4);
  const say = (state, f = null, early = false) => topicVerdict(lesson, { state, fault: f }, early);
  assert.deepEqual(say('done').title, ['Geschafft', 'Done']);
  assert.match(say('done').reason[0], /rechts beachtet/);
  assert.deepEqual(say('way').reason, ['Einen anderen Weg gefahren.', 'Took another way.']);
  assert.equal(say('open', null, true).state, 'early');
  assert.deepEqual(say('fault', fault(2)).title, ['Noch nicht', 'Not yet']);
  assert.notEqual(say('fault', fault(2)).reason[0], '.');
  assert.deepEqual(placeOutcome({ state: 'way' }, { kind: 'leave' }), ['Ausfahrt verpasst', 'Missed the exit']);
  assert.deepEqual(placeOutcome({ state: 'done' }, target), ['geschafft', 'done']);
  assert.deepEqual(roundResult([{ state: 'done' }, { state: 'nearly' }]), { good: 1, of: 2 });
});

test('after each place the next one waits, and after the last one other places', () => {
  const step = (at, clean) => nextAfterDrive({ kind: 'again', clean, round: { topic: 'rvl', at, of: 2 } });
  assert.deepEqual(step(0, true), { main: 'again:1', second: 'again:0' });
  assert.deepEqual(step(0, false), { main: 'again:1', second: 'again:0' });
  assert.deepEqual(step(1, true), { main: 'topic:rvl', second: 'choose' });
  assert.deepEqual(step(1, false), { main: 'topic:rvl', second: 'again:1' });
});

test('the card names the task, the place in the round and how far it still is', () => {
  const lesson = topicLesson('left', { ...target, metres: 200 }, 1, 5);
  const card = lessonCard({ lesson, phase: 'start', done: false }, 80);
  assert.deepEqual(card, {
    de: 'Links abbiegen',
    en: 'Turn left',
    subDe: 'Stelle 2 von 5 · Noch 120 m',
    subEn: 'Place 2 of 5 · 120 m to go',
  });
  const far = lessonCard({ lesson: { ...lesson, minDist: 1260 }, phase: 'start', done: false }, 0);
  assert.equal(far.subDe, 'Stelle 2 von 5 · Noch 1,3 km');
});

test('a drive after the session is not judged as one of its places', () => {
  lessonStart(topicLesson('left', target, 0, 4));
  assert.equal(LESSON_RUN.place.place.id, target.id);
  lessonClear();
  assert.equal(LESSON_RUN.place, null);
});

test('a pause or an explanation right at the end of a place does not swallow its result', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { state } = SIM;
  try {
    for (const interruption of ['pause', 'tip', 'crash']) {
      let results = 0;
      const finish = () => lessonTick(car('b', 60), EX, 0.1, () => results++);
      lessonStart(topicLesson('left', target, 0, 4));
      Object.assign(EX, { faults: [], dist: 0, plan: [], phase: 'drive' });
      SIM.state = 'drive';
      finish();
      SIM.state = interruption;
      t.mock.timers.tick(5000);
      assert.equal(results, 0, `no result during ${interruption}`);
      SIM.state = 'drive';
      finish();
      t.mock.timers.tick(1000);
      assert.equal(results, 1, `one result after ${interruption}`);
    }
  } finally {
    lessonClear();
    SIM.state = state;
  }
});

test('the browser remembers the last places and how the topic went', () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  const results = [{ state: 'done' }, { state: 'nearly' }];
  saveProgress(recordTopicRound(rememberRound(loadProgress(), 'offenbach', 'left', ['p1', 'p2']), 'left', results));
  assert.deepEqual(lastRound(loadProgress(), 'offenbach', 'left'), ['p1', 'p2']);
  assert.deepEqual(lastRound(loadProgress(), 'frankfurt', 'left'), []);
  assert.equal(skillStatus(loadProgress(), topicSkill('left')), 'practised');
  saveProgress(recordTopicRound(loadProgress(), 'left', [{ state: 'fault' }]));
  assert.equal(skillStatus(loadProgress(), topicSkill('left')), 'review');
  store.set('fahrsimLearn', JSON.stringify({ lastRounds: { 'offenbach:left': ['p1', 7, {}], x: 'no' } }));
  assert.deepEqual(loadProgress().lastRounds, { 'offenbach:left': ['p1'], x: [] });
  delete globalThis.localStorage;
});

test('every topic explains itself in both languages', () => {
  for (const { de, en, noteDe, noteEn, goodDe, goodEn, goals } of TOPICS) {
    const texts = [de, en, noteDe, noteEn, goodDe, goodEn, ...Object.values(goals).flat(2)];
    for (const text of texts) assert.doesNotMatch(text, /[–—]|^$/);
  }
});

test('driving the last place of a session again corrects its result and does not count as a second session', () => {
  const topic = 'left';
  const about = { name: ['Ort', 'Place'], metres: 100, spot: {} };
  const drive = (progress, states) => {
    states.forEach((state, at) => {
      lessonAgain(at);
      noteResult({ state });
    });
    return recordRound(progress);
  };
  openTopicRound(topic, some(2, about));
  let progress = drive({ skills: {} }, ['done', 'fault']);
  assert.equal(skillStatus(progress, topicSkill(topic)), 'review');
  lessonAgain(1);
  noteResult({ state: 'done' });
  progress = recordRound(progress);
  const once = progress.skills[topicSkill(topic)];
  assert.deepEqual([once.attempts, once.clean, once.needsReview], [1, 1, false]);
  progress = recordRound(progress);
  assert.equal(progress.skills[topicSkill(topic)].clean, 1);
});
