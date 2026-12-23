import test from 'node:test';
import assert from 'node:assert/strict';
import { mirrorPace } from '../../js/render/mirror-pace.js';

function drive(gaps, { relaxed = false, pace = mirrorPace(), from = 1000, frame = 0 } = {}) {
  const drawn = [[], [], []];
  const load = [];
  let now = from;
  for (const gap of gaps) {
    now += gap;
    frame++;
    pace.next(now);
    let n = 0;
    for (const mirror of [0, 1, 2])
      if (pace.due(mirror, frame, relaxed)) {
        pace.drew(mirror);
        drawn[mirror].push(now);
        n++;
      }
    load.push(n);
  }
  return { pace, now, frame, drawn, load };
}
const steady = (hz, seconds = 4) => Array(hz * seconds).fill(1000 / hz);
const waits = (times, skip = 20) =>
  times
    .slice(1)
    .map((t, i) => t - times[i])
    .slice(skip);
const longest = (times) => Math.max(...waits(times));
const perSecond = (times, seconds = 4) => times.length / seconds;

test('three mirrors at once stay fluid on every screen', () => {
  for (const [hz, rate] of [
    [30, 30],
    [50, 50],
    [60, 30],
    [75, 37.5],
    [120, 60],
  ]) {
    const { drawn } = drive(steady(hz));
    for (const times of drawn) {
      assert.ok(Math.abs(perSecond(times) - rate) < 2, `${hz} Hz: ${perSecond(times)}`);
      assert.ok(longest(times) < 34, `${hz} Hz: ${longest(times)} ms`);
    }
  }
});

test('a slow processor redraws the mirrors less often, but never less than every fourth picture', () => {
  for (const [hz, rate] of [
    [24, 8],
    [30, 10],
    [50, 12.5],
    [60, 15],
    [120, 30],
  ]) {
    const { drawn } = drive(steady(hz), { relaxed: true });
    for (const times of drawn) {
      assert.ok(Math.abs(perSecond(times) - rate) < 1.5, `${hz} Hz: ${perSecond(times)}`);
      assert.ok(longest(times) < 4000 / hz + 1);
    }
  }
});

test('mirror work is spread over the pictures', () => {
  const most = (hz, relaxed) => Math.max(...drive(steady(hz), { relaxed }).load.slice(20));
  assert.equal(most(60, false), 2);
  assert.equal(most(120, false), 2);
  assert.equal(most(60, true), 1);
  assert.equal(most(28, true), 1);
});

test('uneven pictures do not make the mirrors stutter', () => {
  const gaps = Array.from({ length: 300 }, (_, i) => (i % 5 === 3 ? 1000 / 30 : 1000 / 60));
  const { drawn } = drive(gaps);
  for (const times of drawn) assert.ok(longest(times) < 51, String(longest(times)));
});

test('changing between even and slow pictures settles at once', () => {
  const first = drive(steady(60));
  const held = drive(steady(30), { pace: first.pace, from: first.now, frame: first.frame });
  for (const times of held.drawn) assert.ok(longest(times) < 34);
  const back = drive(steady(60), { pace: held.pace, from: held.now, frame: held.frame });
  for (const times of back.drawn) assert.ok(longest(times) < 34);
  assert.equal(Math.max(...back.load.slice(40)), 2);
});

test('every mirror is fresh after a pause or a jump in time', () => {
  for (const relaxed of [false, true])
    for (const jump of [60000, -500]) {
      const before = drive(steady(60, 1), { relaxed });
      const { load } = drive([jump, ...steady(60, 2)], { ...before, from: before.now, relaxed });
      assert.equal(load[0], 3);
      assert.equal(Math.max(...load.slice(30)), relaxed ? 1 : 2);
    }
});

test('a mirror drawn out of turn, as when it comes into view, keeps its pace', () => {
  const pace = mirrorPace();
  const { now, frame } = drive(steady(60, 1), { pace });
  for (const mirror of [0, 1, 2]) pace.drew(mirror);
  const { load, drawn } = drive(steady(60), { pace, from: now, frame });
  for (const times of drawn) assert.ok(longest(times) < 34);
  assert.equal(Math.max(...load.slice(4)), 2);
});
