import test from 'node:test';
import assert from 'node:assert/strict';
import { mirrorPace, mirrorRound } from '../../js/render/mirror-pace.js';
import { P, playerReset } from '../../js/sim/player.js';
import { stillPicture } from '../../js/render/still.js';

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

test('a slow processor redraws each mirror with every fourth picture', () => {
  for (const hz of [24, 30, 50, 60, 120]) {
    const { drawn } = drive(steady(hz), { relaxed: true });
    for (const times of drawn) {
      assert.ok(Math.abs(perSecond(times) - hz / 4) < 1.5, `${hz} Hz: ${perSecond(times)}`);
      assert.ok(longest(times) < 4000 / hz + 1);
    }
  }
});

test('mirror work is spread over the pictures', () => {
  const most = (hz, relaxed) => Math.max(...drive(steady(hz), { relaxed }).load.slice(20));
  assert.equal(most(60, false), 2);
  assert.equal(most(120, false), 2);
  assert.equal(most(60, true), 2);
  assert.deepEqual(drive(steady(30), { relaxed: true }).load.slice(20, 28).sort(), [0, 0, 0, 0, 1, 1, 2, 2]);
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
      assert.equal(Math.max(...load.slice(30)), 2);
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

const usualLoad = (hz) => drive(steady(hz)).load.slice(40, 100);
const sum = (list) => list.reduce((a, b) => a + b, 0);

test('after a real pause the mirrors go on at the pace from before', () => {
  for (const hz of [60, 75, 120])
    for (const wait of [3000, 3050, 3120]) {
      const driven = drive(steady(hz));
      const still = stillPicture();
      const paused = [];
      let last = driven.now;
      for (let now = driven.now; now < driven.now + wait; now += 1000 / hz)
        if (still.due('pause', now)) {
          paused.push(now - last);
          last = now;
        }
      assert.ok(paused.length > 12);
      const standing = drive(paused, { pace: driven.pace, from: driven.now, frame: driven.frame });
      const resumed = drive([driven.now + wait - last, ...steady(hz, 2)], {
        pace: standing.pace,
        from: standing.now,
        frame: standing.frame,
      });
      const load = resumed.load.slice(1, 61);
      assert.ok(Math.max(...load) <= 2, `${hz} Hz: ${load.slice(0, 12)}`);
      assert.ok(sum(load) <= sum(usualLoad(hz)) + 3, `${hz} Hz: ${sum(load)}`);
      for (const times of resumed.drawn) assert.ok(longest(times.slice(1)) < 34);
    }
});

test('one late picture costs no further mirror work', () => {
  for (const late of [50, 90, 180, 240]) {
    const before = drive(steady(60));
    const { load, drawn } = drive([late, ...steady(60, 2)], { ...before, from: before.now });
    assert.ok(Math.max(...load.slice(1)) <= 2, `${late} ms: ${load.slice(0, 12)}`);
    assert.ok(sum(load.slice(1, 61)) <= sum(usualLoad(60)) + 3, `${late} ms: ${sum(load.slice(1, 61))}`);
    for (const times of drawn) assert.ok(longest(times) < 34);
  }
});

test('mirrors keep moving while a computer switches between full and lowered quality', () => {
  let state = drive(steady(60, 1));
  const all = [[], [], []];
  const load = [];
  for (const relaxed of [true, false, true, false]) {
    state = drive(steady(60, 1), { pace: state.pace, from: state.now, frame: state.frame, relaxed });
    state.drawn.forEach((times, i) => all[i].push(...times));
    load.push(...state.load);
  }
  for (const times of all) assert.ok(longest(times) < 4 * (1000 / 60) + 1, String(longest(times)));
  assert.equal(Math.max(...load), 3);
  assert.ok(load.filter((n) => n === 3).length <= 2, String(load.filter((n) => n === 3).length));
});

test('every mirror shows the new place at once when the car is put elsewhere, however near', () => {
  for (const relaxed of [false, true]) {
    const before = drive(steady(60, 1), { relaxed });
    playerReset(P.x + 2, P.z, P.h, 0);
    const { load } = drive(steady(60, 1), { ...before, from: before.now, relaxed });
    assert.equal(load[0], 3);
    assert.ok(Math.max(...load.slice(1)) < 3, String(load));
  }
});

test('back from ten to sixty pictures a second the mirrors soon take turns again', () => {
  const slow = drive(steady(10));
  const { load } = drive(steady(60), { ...slow, from: slow.now });
  assert.ok(load.lastIndexOf(3) < 10, `all three until picture ${load.lastIndexOf(3)}`);
});

function round(draw, { visible = () => true, due = () => true, missing = new Set() } = {}) {
  const state = { glow: null, target: 'screen', drew: [] };
  const mirrors = ['inside', 'left', 'right'].map((rt) => ({ rt, inView: true }));
  const tools = {
    renderer: { setRenderTarget: (rt) => (state.target = rt) },
    glow: (on) => (state.glow = on),
    pace: { drew: (i) => state.drew.push(i), missing: (i) => missing.has(i) },
    visible,
    due,
    draw: (m) => draw(m, state),
  };
  return { state, mirrors, run: () => mirrorRound(mirrors, tools) };
}

test('an error in one mirror leaves the glow and the screen ready for the picture, and the mirror stays due', () => {
  const { state, mirrors, run } = round((m, now) => {
    assert.deepEqual([now.glow, now.target], [true, m.rt]);
    if (m.rt === 'left') throw new Error('mirror');
  });
  assert.throws(run, /mirror/);
  assert.deepEqual([state.glow, state.target, state.drew], [false, null, [0]]);
  mirrors.pop();
  mirrors.splice(1, 1);
  run();
  assert.deepEqual([state.glow, state.target, state.drew], [false, null, [0, 0]]);
});

test('a mirror coming into view is drawn although it is not its turn, a hidden one never', () => {
  let seen = false;
  const drawn = [];
  const { mirrors, run } = round((m) => drawn.push(m.rt), {
    visible: (m) => m.rt !== 'left' || seen,
    due: () => false,
  });
  run();
  assert.deepEqual(drawn, []);
  assert.equal(mirrors[1].inView, false);
  seen = true;
  run();
  run();
  assert.deepEqual(drawn, ['left']);
});

test('outside the cities, too, a mirror without a picture of this place is drawn at once', () => {
  const drawn = [];
  const missing = new Set([1, 2]);
  const { run } = round((m) => drawn.push(m.rt), { due: () => false, missing });
  run();
  missing.clear();
  run();
  assert.deepEqual(drawn, ['left', 'right']);
});
