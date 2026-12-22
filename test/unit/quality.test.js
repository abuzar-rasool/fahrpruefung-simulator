import test from 'node:test';
import assert from 'node:assert/strict';
import { DT } from '../../js/core/state.js';
import {
  FULL,
  levelToRemember,
  pictureLadder,
  pixelRatioAt,
  rememberedLevel,
  shadowPause,
  slowSide,
} from '../../js/render/quality.js';

const seconds = (n) => n * 1000;
const full = ({ graphics, script, hold }) => !graphics && !script && !hold;

function computer({ hz = 60, script = 5, graphics = 5, measured = true, ladder = pictureLadder() } = {}) {
  const state = { now: 1000, script, graphics, hz, ladder, changes: [], shown: [], jitter: () => 0 };
  let work = null;
  let shownAt = 0;
  state.run = (ms) => {
    const until = state.now + ms;
    while (state.now < until) {
      const refresh = 1000 / state.hz;
      const before = ladder.level;
      const reading = work && { script: work.script, graphics: measured ? work.graphics : null };
      const drawn = ladder.tick(state.now, reading ?? {});
      if (ladder.level !== before) state.changes.push(state.now);
      let busy = 1;
      work = null;
      if (drawn) {
        state.shown.push({ at: state.now, gap: state.now - shownAt });
        shownAt = state.now;
        work = { script: state.script(ladder.level), graphics: state.graphics(ladder.level) };
        busy = Math.max(work.script, work.graphics) + state.jitter();
      }
      state.now += refresh * Math.max(1, Math.ceil(busy / refresh - 0.02));
    }
    return state;
  };
  state.changesAfter = (at) => state.changes.filter((t) => t > at).length;
  state.gaps = (from) => state.shown.filter(({ at }) => at > from).map(({ gap }) => gap);
  for (const key of ['script', 'graphics']) {
    const value = state[key];
    state[key] = typeof value === 'function' ? value : () => value;
  }
  return state;
}
const pixels = (level) => pixelRatioAt(level.graphics, 1, 0.65) ** 2;
const even = (gaps, ms) => gaps.filter((gap) => Math.abs(gap - ms) < 1).length / gaps.length;

for (const measured of [true, false]) {
  const how = measured ? 'with a graphics clock' : 'without a graphics clock';

  test(`a weak graphics card gets fewer pixels until the picture is smooth, ${how}`, () => {
    const pc = computer({ measured, graphics: (level) => 3 + 20 * pixels(level) }).run(seconds(60));
    assert.ok(pc.ladder.level.graphics > 0);
    assert.equal(pc.ladder.level.script, 0);
    assert.equal(pc.ladder.level.hold, false);
    assert.ok(even(pc.gaps(seconds(20)), 1000 / 60) > 0.9);
    pc.run(seconds(600));
    assert.ok(pc.changesAfter(seconds(330)) <= 8, `${pc.changesAfter(seconds(330))} changes in the last 5 minutes`);
  });

  test(`a weak processor keeps every pixel and gets fewer mirrors, vehicles and props, ${how}`, () => {
    const seen = [];
    const pc = computer({ measured, script: (level) => 22 - 3 * level.script });
    for (let i = 0; i < 60; i++) seen.push(pc.run(seconds(1)).ladder.level.graphics);
    assert.deepEqual([...new Set(seen)], [0]);
    assert.ok(pc.ladder.level.script >= 2);
    assert.equal(pc.ladder.level.hold, false);
    assert.ok(even(pc.gaps(seconds(20)), 1000 / 60) > 0.9);
  });

  test(`when nothing helps, the picture is sharp again and comes at an even 30, ${how}`, () => {
    const pc = computer({ measured, script: 21, graphics: 24 }).run(seconds(30));
    assert.deepEqual({ ...pc.ladder.level }, { graphics: 0, script: 0, hold: true });
    const start = pc.now;
    pc.run(seconds(600));
    assert.ok(even(pc.gaps(start), 1000 / 30) > 0.9, `${even(pc.gaps(start), 1000 / 30)}`);
    assert.ok(pc.changesAfter(seconds(330)) <= 6, `${pc.changesAfter(seconds(330))} changes in the last 5 minutes`);
  });

  test(`a computer that is weak on both sides reaches 60 with both kinds of steps, ${how}`, () => {
    const pc = computer({
      measured,
      script: (level) => 20 - 2.2 * level.script,
      graphics: (level) => 4 + 22 * pixels(level),
    }).run(seconds(40));
    assert.ok(pc.ladder.level.graphics > 0 && pc.ladder.level.script > 0, JSON.stringify(pc.ladder.level));
    assert.equal(pc.ladder.level.hold, false);
  });

  test(`a battery saver at a steady 30 Hz settles sharp, and a full rate comes back with the mains, ${how}`, () => {
    const pc = computer({ measured, hz: 30 }).run(seconds(40));
    assert.deepEqual({ ...pc.ladder.level }, { graphics: 0, script: 0, hold: true });
    assert.equal(pc.ladder.slow.side, 'screen');
    assert.equal(pc.ladder.settled(pc.now), null);
    const settledAt = pc.now;
    pc.run(seconds(600));
    assert.equal(pc.changesAfter(settledAt), 0);
    pc.hz = 60;
    pc.run(seconds(20));
    assert.ok(full(pc.ladder.level));
  });
}

test('with a graphics clock a battery saver never costs a single pixel', () => {
  const pc = computer({ hz: 30 });
  for (let i = 0; i < 60; i++) {
    pc.run(seconds(1));
    assert.equal(pc.ladder.level.graphics + pc.ladder.level.script, 0);
  }
});

test('a 40 Hz screen shows every picture instead of every second one', () => {
  const pc = computer({ hz: 40 }).run(seconds(60));
  assert.ok(even(pc.gaps(seconds(5)), 25) > 0.95);
});

test('a short hitch and a row of loading stalls change nothing', () => {
  const pc = computer();
  pc.run(seconds(10));
  for (const stall of [120, 300, 340, 800]) {
    pc.now += stall;
    pc.run(seconds(3));
  }
  for (let i = 0; i < 6; i++) {
    pc.now += 700;
    pc.run(650);
  }
  assert.deepEqual(pc.changes, []);
});

test('a 120 Hz screen counts as smooth at 120 and at 60 pictures, and holds an even 30 when nothing helps', () => {
  const easy = computer({ hz: 120, script: 4, graphics: 6 }).run(seconds(60));
  const half = computer({ hz: 120, script: 9, graphics: 13 }).run(seconds(60));
  assert.deepEqual([...easy.changes, ...half.changes], []);
  const slow = computer({ hz: 120, script: 24, graphics: 27 }).run(seconds(30));
  const start = slow.now;
  slow.run(seconds(60));
  assert.equal(slow.ladder.level.hold, true);
  assert.ok(even(slow.gaps(start), 1000 / 30) > 0.9);
});

test('screens at 50, 75 and 144 Hz stay sharp and keep an even hold', () => {
  for (const hz of [50, 75, 144]) {
    const fast = computer({ hz }).run(seconds(120));
    assert.deepEqual(fast.changes, [], `${hz} Hz`);
    const slow = computer({ hz, script: 23, graphics: 23 }).run(seconds(30));
    const start = slow.now;
    slow.run(seconds(20));
    assert.equal(slow.ladder.level.hold, true, `${hz} Hz`);
    const gaps = slow.gaps(start + 50).slice(0, 200);
    assert.ok(Math.max(...gaps) - Math.min(...gaps) < 1, `${hz} Hz`);
  }
});

test('a tab that comes back from the background keeps its level, and an unfinished trial is undone', () => {
  const pc = computer({ graphics: (level) => 3 + 20 * pixels(level) }).run(seconds(60));
  const { level } = pc.ladder;
  pc.now += seconds(600);
  pc.run(seconds(2));
  assert.equal(pc.ladder.level, level);

  const trial = computer({ graphics: 40 });
  while (full(trial.ladder.level)) trial.run(16);
  trial.now += seconds(5);
  trial.run(16);
  assert.ok(full(trial.ladder.level));
});

test('after a heavy junction the sharpness and the full rate come back', () => {
  let load = 20;
  const pc = computer({ graphics: (level) => 3 + load * pixels(level) }).run(seconds(40));
  assert.ok(pc.ladder.level.graphics > 0);
  load = 6;
  pc.run(seconds(240));
  assert.ok(full(pc.ladder.level), JSON.stringify(pc.ladder.level));
  load = 60;
  pc.run(seconds(60));
  assert.equal(pc.ladder.level.hold, true);
  load = 6;
  pc.run(seconds(400));
  assert.ok(full(pc.ladder.level), JSON.stringify(pc.ladder.level));
});

test('a very weak computer goes on lowering its steps to reach an even 30', () => {
  const pc = computer({ graphics: (level) => 4 + 52 * pixels(level), script: 14 }).run(seconds(90));
  assert.equal(pc.ladder.level.hold, true);
  assert.ok(pc.ladder.level.graphics > 0);
  const start = pc.now;
  pc.run(seconds(60));
  assert.ok(even(pc.gaps(start), 1000 / 30) > 0.85);
});

test('uneven load near the limit does not make the picture flip back and forth', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const base of [12, 13, 14, 15, 16, 17]) {
    const pc = computer({ graphics: (level) => base * (0.3 + 0.7 * pixels(level)) });
    pc.jitter = () => 5 * random();
    pc.run(seconds(900));
    const late = pc.changesAfter(seconds(600));
    assert.ok(late <= 14, `${base} ms: ${late} changes in the last 5 minutes`);
  }
});

test('the simulation keeps its 60 steps a second and the car moves the same distance in every held picture', () => {
  for (const hz of [60, 120, 144]) {
    const ladder = pictureLadder({ start: Object.freeze({ graphics: 0, script: 0, hold: true }) });
    const seen = [];
    let acc = 0;
    let steps = 0;
    for (let i = 0; i < hz * 4; i++) {
      acc += 1 / hz;
      while (acc >= DT) {
        acc -= DT;
        steps++;
      }
      if (ladder.tick(1000 + (i * 1000) / hz)) seen.push(steps * DT + acc);
    }
    assert.ok(Math.abs(steps - 240) <= 1);
    const moved = seen.slice(1).map((at, i) => at - seen[i]);
    assert.ok(Math.max(...moved) - Math.min(...moved) < 1e-6, `${hz} Hz`);
  }
});

test('a remembered level starts at once and tries one step up after a calm minute', () => {
  const start = Object.freeze({ graphics: 4, script: 0, hold: false });
  const weak = computer({
    graphics: (level) => 3 + 32 * pixels(level),
    ladder: pictureLadder({ start, remembered: true }),
  });
  weak.run(seconds(58));
  assert.equal(weak.ladder.level, start);
  weak.run(seconds(12));
  assert.deepEqual({ ...weak.ladder.level }, { ...start });
  assert.equal(weak.changes.length, 2);
  weak.run(seconds(150));
  assert.equal(weak.changes.length, 2);

  const recovered = computer({ ladder: pictureLadder({ start, remembered: true }) }).run(seconds(120));
  assert.ok(full(recovered.ladder.level));

  const held = computer({ ladder: pictureLadder({ start: { ...FULL, hold: true }, remembered: true }) });
  held.run(seconds(58));
  assert.equal(held.ladder.level.hold, true);
  held.run(seconds(12));
  assert.ok(full(held.ladder.level));
});

test('only a level that stood for a while is offered for remembering', () => {
  const pc = computer({ script: 21, graphics: 24 });
  pc.run(seconds(20));
  assert.equal(pc.ladder.settled(pc.now), null);
  pc.run(seconds(30));
  assert.deepEqual({ ...pc.ladder.settled(pc.now) }, { graphics: 0, script: 0, hold: true });
});

test('a stored level counts for a week, for this device only, and never when damaged', () => {
  const now = Date.UTC(2026, 11, 22);
  const day = 24 * 3600 * 1000;
  const level = { graphics: 3, script: 1, hold: false };
  const text = levelToRemember(level, 'webgpu|chip|1366x768', now);
  const read = (value, device = 'webgpu|chip|1366x768', at = now + day, most = undefined) =>
    rememberedLevel(value, device, at, most);
  assert.deepEqual({ ...read(text) }, level);
  assert.equal(read(text, 'webgl|chip|1366x768'), null);
  assert.equal(read(text, undefined, now + 8 * day), null);
  assert.equal(read(text, undefined, now - day), null);
  assert.equal(read(text, undefined, undefined, { graphics: 2 }), null);
  const saved = JSON.parse(text);
  for (const damage of [
    { graphics: 99 },
    { graphics: 1.5 },
    { graphics: '2' },
    { script: -1 },
    { hold: 'yes' },
    { at: null },
    { v: 2 },
  ])
    assert.equal(read(JSON.stringify({ ...saved, ...damage })), null, JSON.stringify(damage));
  for (const junk of [null, '', '{', 'null', '[]', '7']) assert.equal(read(junk), null);
});

test('resolution goes down to its floor first, shadows rest only after that', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6].map((step) => +pixelRatioAt(step, 1.5, 0.75).toFixed(4)),
    [1.5, 1.3125, 1.125, 0.9375, 0.75, 0.75, 0.75],
  );
  assert.equal(pixelRatioAt(4, 0.5, 0.65), 0.5);
  assert.deepEqual([0, 4, 5, 6].map(shadowPause), [0, 0, 2, 4]);
});

test('the slow side is named from script and graphics time', () => {
  assert.equal(slowSide({ tick: 16.7, script: 6, graphics: 24 }), 'graphics');
  assert.equal(slowSide({ tick: 16.7, script: 24, graphics: 6 }), 'script');
  assert.equal(slowSide({ tick: 33.3, script: 5, graphics: 5 }), 'screen');
  assert.equal(slowSide({ tick: 33.3, script: 8, graphics: 11 }), 'graphics');
  assert.equal(slowSide({ tick: 16.7, script: 5, graphics: 5 }), 'other');
  assert.equal(slowSide({ tick: 16.7, script: 5, graphics: null }), 'graphics');
  assert.equal(slowSide({ tick: 16.7, script: 15, graphics: null }), 'script');
});
