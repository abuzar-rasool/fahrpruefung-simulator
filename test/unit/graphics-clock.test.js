import test from 'node:test';
import assert from 'node:assert/strict';
import { graphicsClock, pictureWork } from '../../js/render/graphics-clock.js';
import { pictureLadder } from '../../js/render/quality.js';

function fakeGl() {
  const gl = {
    QUERY_RESULT_AVAILABLE: 1,
    QUERY_RESULT: 2,
    ready: false,
    disjoint: false,
    ns: 7e6,
    log: [],
    getExtension: (name) =>
      name === 'EXT_disjoint_timer_query_webgl2' ? { TIME_ELAPSED_EXT: 10, GPU_DISJOINT_EXT: 11 } : null,
    createQuery: () => ({}),
    beginQuery: () => gl.log.push('begin'),
    endQuery: () => gl.log.push('end'),
    getQueryParameter: (_, what) => (what === 1 ? gl.ready : gl.ns),
    getParameter: () => gl.disjoint,
  };
  return gl;
}
const webgl = (gl) => graphicsClock({ isWebGLRenderer: true, getContext: () => gl });
const frame = (clock) => {
  clock.begin();
  clock.end();
};

test('the WebGL clock keeps one query open at a time and gives each result once', () => {
  const gl = fakeGl();
  const clock = webgl(gl);
  assert.equal(clock.read(), null);
  for (let i = 0; i < 12; i++) frame(clock);
  assert.deepEqual(gl.log, ['begin', 'end']);
  assert.equal(clock.read(), null);
  gl.ready = true;
  assert.equal(clock.read(), 7);
  assert.equal(clock.read(), null);
  for (let i = 0; i < 4; i++) frame(clock);
  assert.deepEqual(gl.log, ['begin', 'end', 'begin', 'end']);
});

test('interrupted and impossible WebGL times are dropped', () => {
  const gl = fakeGl();
  gl.ready = true;
  const clock = webgl(gl);
  const next = () => {
    for (let i = 0; i < 4; i++) frame(clock);
    return clock.read();
  };
  gl.disjoint = true;
  assert.equal(next(), null);
  gl.disjoint = false;
  for (const ns of [0, 5e12, null]) {
    gl.ns = ns;
    assert.equal(next(), null);
  }
  gl.ns = 12e6;
  assert.equal(next(), 12);
});

test('the WebGPU clock leaves out the time a picture waited behind the one before', async (t) => {
  let now = 100;
  t.mock.method(performance, 'now', () => now);
  const waiting = [];
  const queue = { onSubmittedWorkDone: () => new Promise((ok) => waiting.push(ok)) };
  const clock = graphicsClock({ isWebGPURenderer: true, backend: { device: { queue } } });
  const finish = async (at) => {
    now = at;
    waiting.shift()();
    await Promise.resolve();
  };
  frame(clock);
  now = 110;
  frame(clock);
  await finish(130);
  assert.equal(clock.read(), 30);
  await finish(155);
  assert.equal(clock.read(), 25);
  assert.equal(clock.read(), null);
  for (let i = 0; i < 9; i++) frame(clock);
  assert.equal(waiting.length, 3);
});

test('without the timer extension the graphics time is simply unknown', () => {
  const clock = webgl({ getExtension: () => null });
  frame(clock);
  assert.equal(clock.read(), null);
});

const IN_FLIGHT = 4;
async function visit(t, scenes) {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const sent = [];
  const drawn = [];
  let free = 0;
  const queue = { onSubmittedWorkDone: () => new Promise((ok) => sent.push({ at: free, ok })) };
  const work = pictureWork(graphicsClock({ isWebGPURenderer: true, backend: { device: { queue } } }));
  const drive = pictureLadder();
  const seen = { menu: [], drive: [], other: [], scripts: { menu: new Set(), drive: new Set() }, lowered: 0 };
  const until = async (at) => {
    while (sent.length && sent[0].at <= at) {
      const done = sent.shift();
      now = done.at;
      done.ok();
      await Promise.resolve();
    }
    now = at;
  };
  for (const { side, pictures, gpu, script } of scenes) {
    for (let i = 0; i < pictures; i++) {
      const slot = drawn.at(-IN_FLIGHT) ?? 0;
      await until(Math.ceil((Math.max(now, slot) + 0.001) / (1000 / 60)) * (1000 / 60));
      const startedAt = now;
      const spent = work.of(side);
      if (spent.graphics != null) seen[side].push(+spent.graphics.toFixed(3));
      if (spent.script != null) seen.scripts[side].add(+spent.script.toFixed(3));
      const draw = () => {
        now += script;
        free = Math.max(free, now) + gpu;
        drawn.push(free);
      };
      if (side === 'drive') {
        drive.tick(startedAt, spent);
        seen.lowered = Math.max(seen.lowered, drive.level.graphics);
      }
      if (side === 'other') draw();
      else work.measure(draw, startedAt);
    }
  }
  return seen;
}

for (const [name, gpu] of [
  ['a light menu', 5],
  ['a heavy menu', 14],
  ['a menu whose pictures pile up and finish during the drive', 45],
])
  test(`no graphics or script time crosses between menu, camera setup and drive: ${name}`, async (t) => {
    const menu = { side: 'menu', pictures: 60, gpu, script: 3 };
    const drive = { side: 'drive', pictures: 200, gpu: 8, script: 2 };
    const setup = { side: 'other', pictures: 7, gpu: 30, script: 1 };
    const seen = await visit(t, [menu, drive, menu, setup, drive, setup, menu, drive]);
    assert.ok(seen.drive.length > 500, `only ${seen.drive.length} drive times`);
    assert.deepEqual([...new Set(seen.drive)], [8]);
    if (gpu < 16) assert.deepEqual([...new Set(seen.menu)], [gpu]);
    assert.ok(!seen.menu.includes(8) && !seen.menu.includes(30));
    assert.deepEqual([[...seen.scripts.drive], [...seen.scripts.menu]], [[2], [3]]);
    assert.equal(seen.lowered, 0);
  });

test('a WebGL time asked for in the menu is dropped when it arrives in the drive', () => {
  const gl = fakeGl();
  const work = pictureWork(webgl(gl));
  const picture = (side) => {
    const { graphics } = work.of(side);
    work.measure(() => {}, performance.now());
    return graphics;
  };
  gl.ns = 21e6;
  picture('menu');
  assert.equal(picture('drive'), null);
  gl.ready = true;
  assert.equal(picture('drive'), null);
  gl.ns = 6e6;
  const times = Array.from({ length: 12 }, () => picture('drive')).filter((ms) => ms != null);
  assert.ok(times.length >= 2 && times.every((ms) => ms === 6), String(times));
  assert.equal(picture('menu'), null);
});
