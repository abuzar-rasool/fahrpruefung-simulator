import test from 'node:test';
import assert from 'node:assert/strict';
import { stopsWithoutReason } from '../helpers/priority-traffic.js';

for (let seed = 17; seed <= 20; seed++)
  test(`town ${seed}: no car on the priority road stops before a junction without a reason`, () => {
    assert.deepEqual(stopsWithoutReason(seed), []);
  });
