import test from 'node:test';
import assert from 'node:assert/strict';
import { addNote, cardAway, cardBack, cardNow, makeNote, noteActive, roundDistance } from '../../js/ui/direction.js';

const TURN = 'Bitte biegen Sie an der Ampel nach links ab.';
const step = { node: 'a', out: 'b' };
const later = { node: 'c', out: 'd' };
const base = { t: 10, dist: 100, plan: [step, later], zone: false, task: false, practice: true, junctionIn: 83 };
const route = (until = step, more = {}) =>
  makeNote({ de: TURN, en: 'At the lights, turn left.', icon: '↰', said: { until, ...more }, t: 0 });

test('before the first instruction and while just following the road there is no card', () => {
  assert.equal(cardNow([], base), null);
});

test('a turn stays on the card until the turn is done, however long it takes', () => {
  assert.equal(noteActive(route(), { ...base, t: 500 }), true);
  assert.equal(noteActive(route(), { ...base, t: 1, plan: [later] }), false);
});

test('practice shows the manoeuvre, the place and the distance', () => {
  const card = cardNow([route()], base);
  assert.deepEqual([card.arrow, card.de, card.subDe, card.metres], ['left', 'Links abbiegen', 'An der Ampel', 80]);
});

test('a mock test repeats the sentence of the examiner without metres', () => {
  const card = cardNow([route()], { ...base, practice: false });
  assert.deepEqual([card.arrow, card.de, card.subDe, card.metres], ['left', 'An der Ampel links', 'Prüfer', null]);
  assert.equal(card.say.de, TURN);
});

test('in the wrong lane the second line names the lane to take', () => {
  const wrong = { ...base, lane: { side: -1 } };
  assert.equal(cardNow([route()], wrong).subDe, 'Links einordnen');
  const back = cardNow([], { ...base, lane: { side: 1 } });
  assert.deepEqual([back.arrow, back.de, back.metres], ['laneR', 'Rechts einordnen', null]);
  assert.equal(cardNow([], { ...wrong, practice: false }), null);
});

const LANE = 'Bitte ordnen Sie sich links ein.';
const laneNote = () =>
  makeNote({ de: LANE, en: 'Please move into the left lane.', icon: '⇖', said: { until: step, lane: true }, t: 0 });

test('a lane call shows the lane arrow and nothing about the turn, in a mock test and in practice', () => {
  for (const practice of [false, true]) {
    const s = { ...base, practice, lane: { side: -1 } };
    const card = cardNow([laneNote()], s);
    assert.deepEqual([card.arrow, card.de, card.metres], ['laneL', 'Links einordnen', null]);
    assert.doesNotMatch([card.de, card.subDe, card.en, card.subEn].join(), /abbiegen|turn/);
  }
});

test('the lane call leaves the card once the car is in its lane, and the turn call replaces it', () => {
  assert.equal(cardNow([laneNote()], { ...base, lane: null }), null);
  assert.equal(cardNow([laneNote(), route()], { ...base, lane: { side: -1 } }).de, 'Links abbiegen');
});

test('too late to change lanes, the card follows the lane the car is in', () => {
  const card = cardNow([route()], { ...base, lane: { side: -1, late: true } });
  assert.deepEqual([card.arrow, card.de, card.en], ['straight', 'In dieser Spur bleiben', 'Stay in this lane']);
});

test('a short announcement shows over the turn and then gives the card back', () => {
  const info = makeNote({ de: 'Danke. Bitte fahren Sie weiter.', en: 'Thank you. Please drive on.', t: 9 });
  const notes = [route(), info];
  assert.equal(cardNow(notes, base).de, 'Danke – weiterfahren');
  assert.equal(cardNow(notes, { ...base, t: 40 }).de, 'Links abbiegen');
});

test('the start card goes a few metres after pulling out', () => {
  const start = makeNote({ de: 'Freies Fahren. Bitte fahren Sie los.', en: '', t: 0, dist: 100 });
  assert.equal(cardNow([start], { ...base, t: 300, dist: 101 }).de, 'Bitte losfahren');
  assert.equal(cardNow([start], { ...base, dist: 105 }), null);
});

test('in a lesson the goal owns the card and a due turn replaces it', () => {
  const lesson = { de: 'Ampel beachten', en: 'Obey the traffic lights', subDe: 'Noch 80 m', subEn: '80 m to go' };
  assert.equal(cardNow([], { ...base, lesson }).de, 'Ampel beachten');
  assert.equal(cardNow([route()], { ...base, lesson }).de, 'Links abbiegen');
  assert.equal(cardNow([route()], { ...base, lesson, plan: [later] }).de, 'Ampel beachten');
});

test('a turn announced one junction ahead adds the way beyond the first junction', () => {
  const card = cardNow([route(later, { preview: { turn: 'left', distance: 60 } })], base);
  assert.equal(card.metres, 140);
});

test('a repeated sentence shows again for a moment even when its turn is over', () => {
  const again = makeNote({ de: TURN, en: '', said: { until: step }, t: 8, repeated: true });
  assert.equal(noteActive(again, { ...base, plan: [later] }), true);
  assert.equal(noteActive(again, { ...base, plan: [later], t: 20 }), false);
});

test('distances move in calm steps and vanish at the junction', () => {
  assert.deepEqual([348, 212, 83, 47, 12, 4, 2, null].map(roundDistance), [350, 200, 80, 45, 10, 5, null, null]);
});

test('only the latest announcements are kept', () => {
  let notes = [];
  for (let i = 0; i < 20; i++) notes = addNote(notes, route());
  assert.ok(notes.length <= 6);
});

test('the card steps back when stopped and close to a junction, not at every glance to the side', () => {
  const s = { v: 10, junction: false, junctionIn: 60, fresh: false };
  assert.equal(cardBack(false, s), false);
  assert.equal(cardBack(false, { ...s, v: 0 }), true);
  assert.equal(cardBack(false, { ...s, v: 0, fresh: true }), false);
  assert.equal(cardBack(false, { ...s, junctionIn: 8 }), true);
  assert.equal(cardBack(false, { ...s, junction: true }), true);
});

test('at the stop line the small card fades while the head is turned far to a side', () => {
  assert.equal(cardAway(true, 0.7), true);
  assert.equal(cardAway(true, -0.7), true);
  assert.equal(cardAway(true, 0.3), false);
  assert.equal(cardAway(false, 0.7), false);
});

test('the card does not flicker around the limits of stepping back', () => {
  const s = { v: 0.6, junction: false, junctionIn: 60, fresh: false };
  assert.equal(cardBack(false, s), false);
  assert.equal(cardBack(true, s), true);
});
