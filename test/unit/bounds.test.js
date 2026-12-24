import test from 'node:test';
import assert from 'node:assert/strict';
import { boundsOf } from '../../js/core/util.js';

test('the box around half a million points of a large city is found', () => {
  const points = Array.from({ length: 500000 }, (_, i) => ({ x: i - 1000, z: 7 - i }));
  assert.deepEqual(boundsOf(points), { x0: -1000, x1: 498999, z0: -499992, z1: 7 });
});
