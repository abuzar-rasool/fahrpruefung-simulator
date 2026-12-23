import test from 'node:test';
import assert from 'node:assert/strict';
import { demoExam, finishesWell } from '../helpers/demo-drive.js';

const met = [];
for (const seed of [21, 43051])
  test(`town ${seed}: the demonstration drive finishes the whole exam route and obeys every sign trap on it`, () => {
    const r = demoExam(seed);
    finishesWell(r);
    assert.equal(r.signTraps.length, r.traps, 'every trap on the route was met');
    met.push(...r.signTraps);
  });

test('the demonstration drives met sign traps', () => {
  assert.ok(met.length >= 2, `${met.length} traps met`);
});
