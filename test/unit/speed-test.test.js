import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, evenness, middle } from '../../tools/speed_test.js';

const slower = (kind, before, after) => compare(kind, before, after).slower;

test('the middle value does not follow one very slow picture', () => {
  assert.equal(middle([16, 17, 400]), 17);
  assert.equal(middle([20, 10]), 15);
  assert.equal(slower('picture', [16, 16, 16], [16, 16, 400]), false);
  assert.equal(compare('picture', [16, 16, 16], [16, 16, 400]).slowestAfter, 400);
});

test('the usual noise between two equal builds is not slower', () => {
  assert.equal(slower('picture', [16.4], [16.9]), false);
  assert.equal(slower('picture', [3], [3.5]), false, 'half a millisecond on a fast computer');
  assert.equal(slower('ready', [4000], [4130]), false);
  assert.equal(slower('mirrorRate', [45], [43]), false);
});

test('the first version of the richer graphics is found: slower pictures and smaller mirrors', () => {
  assert.equal(slower('picture', [15.3], [24.1]), true);
  assert.equal(slower('mirrorSize', [102.4], [53.2]), true);
});

test('fewer mirror pictures are slower, more are not', () => {
  assert.equal(slower('mirrorRate', [45], [30]), true);
  assert.equal(slower('mirrorRate', [30], [45]), false);
  assert.equal(compare('mirrorRate', [45, 50, 20], [45, 45, 45]).slowestBefore, 20);
});

function drivenAt(hertz, steps, moves) {
  let x = 0;
  return steps.map((count, i) => {
    x += (moves?.[i] ?? 1) * (10 / hertz);
    return { at: (i * 1000) / hertz, steps: count, x, z: 0, v: 10 };
  });
}

test('pictures with no step or two steps are found, and the lines that jump with them', () => {
  const steps = Array.from({ length: 101 }, (_, i) => [1, 1, 0, 2][i % 4]);
  const found = evenness(drivenAt(60, steps, steps));
  assert.ok(Math.abs(found.steps - 50) < 2, `${found.steps} %`);
  assert.ok(found.lines > 60);
});

test('one step for each picture at 60 Hz is even, and a late picture with two steps is right', () => {
  const even = drivenAt(60, Array(100).fill(1));
  assert.deepEqual([evenness(even).steps, evenness(even).lines < 1e-6], [0, true]);
  const late = [...even.slice(0, 50), ...even.slice(51).map((p, i) => (i ? p : { ...p, steps: 2 }))];
  assert.equal(evenness(late).steps, 0);
});

test('a 120 or 144 Hz screen has pictures without a step, and that is right', () => {
  for (const [hertz, every] of [
    [120, 2],
    [144, 2.4],
  ]) {
    const steps = Array.from({ length: 200 }, (_, i) => Math.floor((i + 1) / every) - Math.floor(i / every));
    assert.equal(evenness(drivenAt(hertz, steps)).steps, 0);
  }
});

test('the uneven version 2.5.0 is found when it is compared with an even one', () => {
  assert.equal(slower('evenSteps', [0.5], [24]), true);
  assert.equal(slower('evenLines', [8], [50]), true);
  assert.equal(slower('evenLines', [6], [8]), false);
});

test('a car that does not move gives no result instead of a good one', () => {
  const still = drivenAt(60, Array(50).fill(1), Array(50).fill(0));
  assert.throws(() => evenness(still), /do not move/);
});
