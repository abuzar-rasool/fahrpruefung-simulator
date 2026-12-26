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
  shadowTurn,
  treeReach,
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

test('a low level gets an early trial and goes back quickly on a weak computer, with longer pauses between tries', () => {
  const start = Object.freeze({ graphics: 4, script: 0, hold: false });
  const weak = computer({
    graphics: (level) => 3 + 32 * pixels(level),
    ladder: pictureLadder({ start, remembered: true }),
  });
  assert.equal(weak.ladder.level, start);
  weak.run(seconds(10));
  assert.deepEqual(weak.ladder.level, start);
  assert.equal(weak.changes.length, 2);
  assert.ok(weak.changes[1] - weak.changes[0] < seconds(2.5));
  weak.run(seconds(150));
  const [first, , second, , third] = weak.changes;
  assert.ok(second - first >= seconds(20));
  assert.ok(third - second > second - first);
});

test('a fast computer gets every pixel, mirror and frame back soon after a slow start', () => {
  const start = { graphics: 6, script: 3, hold: true };
  const pc = computer({ ladder: pictureLadder({ start, remembered: true }) }).run(seconds(15));
  assert.deepEqual(pc.ladder.level, FULL);
  assert.equal(pc.changes.length, 10);
});

test('work outside the game can delay pictures without lowering them', () => {
  const pc = computer({ script: 6, graphics: 8 });
  let frame = 0;
  pc.jitter = () => (++frame % 3 ? 17 : 0);
  pc.run(seconds(90));
  assert.equal(pc.ladder.slow.side, 'other');
  assert.deepEqual(pc.changes, []);
});

test('broken or implausibly long graphics samples cannot cause a cut', () => {
  for (const graphics of [0, -1, NaN, Infinity, 200, 5000]) {
    const ladder = pictureLadder();
    for (let frame = 0; frame < 300; frame++) {
      ladder.tick(frame * 25, { script: 5, graphics });
      assert.deepEqual(ladder.level, FULL);
    }
  }
});

test('a real spike takes just one step at a time and the full picture returns in ten calm seconds', () => {
  const pc = computer({ graphics: (level) => 3 + 30 * pixels(level) });
  for (const step of [0, 1, 2, 3]) {
    pc.run(step ? seconds(1) : seconds(2.7));
    assert.equal(pc.ladder.level.graphics, step);
  }
  pc.graphics = () => 6;
  pc.run(seconds(10));
  assert.deepEqual(pc.ladder.level, FULL);
  assert.equal(pc.ladder.settled(pc.now), null);
  assert.equal(pc.changes.length, 6);
});

test('a cut that saves neither work nor time is undone after one step', () => {
  const pc = computer({ graphics: 24 });
  pc.run(seconds(3.5));
  assert.equal(pc.ladder.level.graphics, 1);
  pc.run(seconds(1.2));
  assert.equal(pc.ladder.level.graphics, 0);
  assert.equal(pc.ladder.level.script, 0);
});

for (const lane of ['graphics', 'script'])
  test(`steady ${lane} overload reaches 60, proves the level and starts there next time`, () => {
    const pc = computer({ [lane]: (level) => 23 - 3.5 * level[lane] });
    pc.run(seconds(3.5));
    assert.equal(pc.ladder.level[lane], 1);
    pc.run(seconds(1.5));
    assert.equal(pc.ladder.level[lane], 2);
    assert.ok(even(pc.gaps(pc.now - 500), 1000 / 60) > 0.9);
    pc.run(seconds(24));
    assert.equal(pc.ladder.settled(pc.now), null);
    pc.run(seconds(10));
    const level = pc.ladder.settled(pc.now);
    assert.equal(level?.[lane], 2);
    const text = levelToRemember(level, 'chip', pc.now);
    const start = rememberedLevel(text, 'chip', pc.now + 100);
    assert.deepEqual(pictureLadder({ start, remembered: true }).level, level);
  });

test('an unfinished drive or a background tab cannot prove a low level', () => {
  const pc = computer({ graphics: (level) => 23 - 3.5 * level.graphics }).run(seconds(15));
  pc.now += seconds(90);
  pc.run(seconds(2));
  assert.equal(pc.ladder.settled(pc.now), null);
});

test('a level from the previous release is discarded even on the same device', () => {
  const level = { ...FULL, graphics: 4 };
  const old = JSON.stringify({ ...level, device: 'chip', v: 1, at: 1000 });
  assert.equal(rememberedLevel(old, 'chip', 2000), null);
});

test('automatic and high graphics never inherit one another’s cuts', () => {
  const level = { ...FULL, graphics: 4 };
  for (const gfx of ['auto', 'high']) {
    const text = levelToRemember(level, 'chip', 1000, gfx);
    assert.deepEqual(rememberedLevel(text, 'chip', 2000, { gfx }), level);
    assert.equal(rememberedLevel(text, 'chip', 2000, { gfx: gfx === 'auto' ? 'high' : 'auto' }), null);
  }
});

test('short drives keep the original expiry and carry progress towards full detail', () => {
  const low = { graphics: 4, script: 3, hold: false };
  let text = levelToRemember(low, 'chip', 1000);
  for (let drive = 1; drive <= 5; drive++) {
    const now = drive * 60000;
    const start = rememberedLevel(text, 'chip', now);
    const pc = computer({ ladder: pictureLadder({ start, remembered: true }) }).run(seconds(5.5));
    const next = pc.ladder.settled(pc.now);
    assert.ok(next && next.graphics + next.script < start.graphics + start.script);
    if (full(next)) return;
    text = levelToRemember(next, 'chip', now + 5500, 'auto', text);
    assert.equal(JSON.parse(text).at, 1000);
  }
  assert.fail('still blurry');
});

test('a failed attempt to improve a carried level never extends its week', () => {
  const start = { ...FULL, graphics: 2 };
  const text = levelToRemember(start, 'chip', 1000);
  const pc = computer({
    graphics: (level) => 23 - 3.5 * level.graphics,
    ladder: pictureLadder({ start, remembered: true }),
  }).run(seconds(65));
  const next = pc.ladder.settled(pc.now);
  assert.deepEqual(next, start);
  assert.equal(levelToRemember(next, 'chip', pc.now, 'auto', text), text);
  const week = seconds(7 * 24 * 3600);
  assert.equal(levelToRemember(next, 'chip', week + 2000, 'auto', text), text);
  const lower = levelToRemember({ ...next, graphics: 3 }, 'chip', pc.now, 'auto', text);
  assert.equal(JSON.parse(lower).at, pc.now);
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
    { v: 3 },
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

test('shadows rest longer in an even 30 only while that spares the processor, never longer than for the graphics card alone', () => {
  const turns = (base, { script = 0, hold = false, lowEnd = false } = {}) =>
    [0, 1, 2, 3, 4, 5, 6].map((graphics) => shadowTurn(base, { graphics, script, hold }, lowEnd));
  assert.deepEqual(turns(1), [1, 1, 1, 1, 1, 3, 5]);
  assert.deepEqual(turns(2), [2, 2, 2, 2, 2, 4, 6]);
  assert.deepEqual(turns(2, { script: 3 }), turns(2));
  assert.deepEqual(turns(2, { hold: true }), turns(2));
  assert.deepEqual(turns(2, { script: 1, hold: true }), [4, 4, 4, 4, 4, 4, 6]);
  assert.deepEqual(turns(3, { script: 3, hold: true }), [4, 4, 4, 4, 4, 5, 7]);
  assert.deepEqual(turns(2, { lowEnd: true }), [4, 4, 4, 4, 4, 6, 8]);
  assert.deepEqual(turns(2, { lowEnd: true, script: 3, hold: true }), turns(2, { lowEnd: true }));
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

test('after a stored cut clears a later spike must prove any new cut all over again', () => {
  const start = { ...FULL, graphics: 4 };
  const pc = computer({ ladder: pictureLadder({ start, remembered: true }) }).run(seconds(25));
  assert.deepEqual(pc.ladder.settled(pc.now), FULL);
  pc.graphics = (level) => 3 + 30 * pixels(level);
  pc.run(seconds(5.7));
  assert.ok(pc.ladder.level.graphics >= 2);
  pc.graphics = () => 6;
  for (let second = 0; second < 10; second++) {
    pc.run(seconds(1));
    const saved = pc.ladder.settled(pc.now);
    assert.ok(!saved || full(saved));
  }
  assert.deepEqual(pc.ladder.level, FULL);
});

for (const fps of [8, 10, 12, 15, 20, 30])
  test(`at ${fps} fps a slow graphics card gets protection with frequent, sparse or missing timer readings`, () => {
    for (const every of [1, 6, 0]) {
      const ladder = pictureLadder();
      const gap = () => {
        const ratio = pixelRatioAt(ladder.level.graphics, 1.5, 0.75) / 1.5;
        return Math.max(1000 / 60, 3 + (1000 / fps - 3) * ratio ** 2);
      };
      let now = 0;
      let frame = 0;
      while (now < seconds(40)) {
        const elapsed = gap();
        now += elapsed;
        ladder.tick(now, { script: 6, graphics: every && frame % every === 0 ? elapsed - 1 : null });
        frame++;
      }
      assert.ok(1000 / gap() >= Math.max(24, fps * 1.5), `timer interval ${every}, reached ${1000 / gap()} fps`);
      assert.equal(ladder.level.script, 0);
    }
  });

test('sparse readings showing spare graphics time still protect the picture from unrelated load', () => {
  const ladder = pictureLadder();
  for (let frame = 0; frame < 300; frame++) {
    ladder.tick(frame * 100, { script: 6, graphics: frame % 6 === 0 ? 5 : null });
    assert.equal(ladder.level.graphics, 0);
    assert.equal(ladder.level.script, 0);
  }
});

test('going full screen keeps the running level until the new window proves its own', () => {
  const graphics = (level) => 23 - 3.5 * level.graphics;
  const pc = computer({ graphics }).run(seconds(8));
  const current = pc.ladder.level;
  assert.equal(current.graphics, 2);
  const text = levelToRemember(current, 'small', pc.now);
  const start = rememberedLevel(text, 'large', pc.now);
  const ladder = pictureLadder({ current, start, remembered: !!start });
  assert.equal(ladder.level, current);
  const resized = computer({ ladder, graphics }).run(seconds(8));
  assert.deepEqual(resized.changes, []);
  assert.equal(ladder.settled(resized.now), null);
  const saved = { ...FULL, graphics: 3 };
  assert.equal(pictureLadder({ current, start: saved, remembered: true }).level, saved);
});

test('a slow computer shows full trees only half as far, a fast one keeps them', () => {
  const at = (graphics, script, lowEnd = false) => treeReach({ graphics, script }, lowEnd);
  assert.deepEqual([at(0, 0), at(1, 1), at(2, 0), at(0, 2), at(0, 0, true)], [1, 1, 0.5, 0.5, 0.5]);
});

test('the ladder reports the usual work of a drive and forgets it for the next one', () => {
  const pc = computer({ script: 7, graphics: 9 }).run(seconds(10));
  assert.deepEqual(pc.ladder.usual, { script: 7, graphics: 9, changes: 0 });
  pc.graphics = (level) => 3 + 30 * pixels(level);
  pc.run(seconds(10));
  assert.ok(pc.ladder.usual.changes > 0);
  pc.ladder.forgetSlow();
  assert.deepEqual(pc.ladder.usual, { script: null, graphics: null, changes: 0 });
  assert.equal(computer({ measured: false }).run(seconds(5)).ladder.usual.graphics, null);
});
