import test from 'node:test';
import assert from 'node:assert/strict';
import { MOST_PLACES, placeBefore, placesToRetry, trailReset, trailStep } from '../../js/core/retry.js';
import { againLesson } from '../../js/ui/again.js';
import { driveVerdict } from '../../js/ui/verdict.js';
import { nextAfterDrive } from '../../js/core/learning.js';

const road = { id: 'q1', kind: 'town', lane: [{ project: (x) => ({ s: x }) }] };
const at = (x, more = {}) => ({ x, z: 0, e: road, dir: 0, jx: null, ...more });
const exam = (dist, more = {}) => ({
  dist,
  plan: [{ node: 'n1', out: 'q2', said: true }],
  ab: { zone: null },
  ...more,
});

function drive(from, to, car = {}, state = {}) {
  for (let d = from; d <= to; d++) trailStep(at(d, car), exam(d, state));
}

test('the place to try again lies far enough before the mistake, further back at speed', () => {
  trailReset();
  drive(0, 300);
  const slow = placeBefore(300, 8);
  assert.ok(slow.ahead >= 80 && slow.ahead < 90, String(slow.ahead));
  assert.deepEqual(slow.plan, [{ node: 'n1', out: 'q2' }]);
  const fast = placeBefore(300, 27);
  assert.ok(fast.ahead >= 216 && fast.ahead < 226, String(fast.ahead));
});

test('soon after the start the first metres are the place; without any road there is none', () => {
  trailReset();
  assert.equal(placeBefore(0, 0), null);
  drive(0, 30);
  assert.equal(placeBefore(30, 8).ahead, 30);
});

test('after free roam the place is reached on the way the learner drove, also through the junction itself', () => {
  trailReset();
  const roam = { plan: [], roam: true, lastExit: null };
  const exit = (node, out) => ({ node: { id: node }, conn: { out: { id: out } } });
  drive(0, 60, {}, roam);
  drive(61, 90, {}, { ...roam, lastExit: exit('n1', 'q2') });
  const place = placeBefore(90, 5);
  assert.deepEqual(place.plan, [{ node: 'n1', out: 'q2' }]);
  drive(91, 100, {}, { ...roam, lastExit: exit('n2', 'q3') });
  assert.deepEqual(againLesson({ code: 'ind', fault: { code: 'ind' }, back: place }, 0, 1).spot.plan, [
    { node: 'n1', out: 'q2' },
    { node: 'n2', out: 'q3' },
  ]);
});

test('after a jump to another street no earlier place counts any more', () => {
  trailReset();
  drive(0, 200);
  for (let d = 201; d <= 230; d++) trailStep(at(d + 900), exam(d));
  assert.ok(placeBefore(230, 8).s > 1100);
});

test('parking tasks, junctions and the Autobahn are no places to start from', () => {
  trailReset();
  drive(0, 50, {}, { task: {} });
  drive(51, 100, { jx: {} });
  drive(101, 150, { e: { ...road, kind: 'ab' } });
  assert.equal(placeBefore(150, 8), null);
  drive(151, 160);
  assert.equal(placeBefore(900, 8), null);
});

test('each kind of mistake is tried once, the worst first, and never more than five', () => {
  const back = { road: 'q1', dir: 0, s: 4, plan: [], ahead: 80 };
  const ranked = Array.from({ length: 8 }, (_, i) => ({ fault: { code: 'f' + i, back: i === 1 ? null : back } }));
  const places = placesToRetry(ranked);
  assert.equal(places.length, MOST_PLACES);
  assert.deepEqual(
    places.slice(0, 2).map((p) => p.code),
    ['f0', 'f2'],
  );
});

const place = {
  code: 'ind',
  fault: { code: 'ind', de: 'Blinker vergessen', en: 'No indicator' },
  back: { road: 'q1', dir: 0, s: 4, plan: [], ahead: 80 },
};

test('the place counts as done only when the learner passes it without the same mistake', () => {
  const lesson = againLesson(place, 0, 3);
  assert.deepEqual([lesson.de, lesson.en], ['Stelle 1 von 3', 'Place 1 of 3']);
  const say = (more) => driveVerdict({ kind: 'again', summary: {}, lesson, ...more }).state;
  assert.equal(say({ completed: true }), 'done');
  assert.equal(say({ completed: true, repeated: true }), 'nearly');
  assert.equal(say({ completed: true, fatal: {} }), 'early');
  assert.equal(say({ completed: false }), 'early');
});

test('after a mock test the way leads through the places and back to the result', () => {
  const failed = { kind: 'exam', verdict: 'fail', topFault: 'sh', places: 2 };
  assert.deepEqual(nextAfterDrive(failed), { main: 'again:0', second: 'exam' });
  const step = (at, clean) => nextAfterDrive({ kind: 'again', clean, round: { at, of: 2 } });
  assert.deepEqual(step(0, false), { main: 'again:0', second: 'again:1' });
  assert.deepEqual(step(0, true), { main: 'again:1', second: 'result' });
  assert.deepEqual(step(1, false), { main: 'again:1', second: 'result' });
  assert.deepEqual(step(1, true), { main: 'exam', second: 'result' });
  assert.deepEqual(nextAfterDrive({ kind: 'exam', verdict: 'pass', places: 1 }), { main: 'exam', second: 'again:0' });
});
