import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, middle } from '../../tools/speed_test.js';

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
