import test from 'node:test';
import assert from 'node:assert/strict';
import { graphicsClock } from '../../js/render/graphics-clock.js';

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
