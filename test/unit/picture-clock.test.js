import test from 'node:test';
import assert from 'node:assert/strict';
import { DT, SIM } from '../../js/core/state.js';
import { pictureClock, runSteps } from '../../js/core/picture-clock.js';
import { mulberry32 } from '../../js/core/util.js';

function play(fps, seconds, { jitter = 0, acc = 0, late = -1 } = {}) {
  const clock = pictureClock();
  const chance = mulberry32(5);
  const steps = [];
  SIM.acc = acc;
  let before = 0;
  for (let i = 1; i <= fps * seconds; i++) {
    const at = i / fps + (i === late ? 0.7 / fps : 0) + (chance() - 0.5) * 2 * jitter;
    let n = 0;
    runSteps(clock(at - before), 4, () => {
      n++;
      return true;
    });
    before = at;
    steps.push(n);
  }
  SIM.acc = 0;
  return steps;
}

for (const fps of [59.94, 60, 60.05])
  for (const acc of [0, DT / 2, DT - 1e-5])
    test(`a ${fps} Hz screen gets one step for every picture, with ${(acc / DT).toFixed(2)} steps left over`, () => {
      const steps = play(fps, 20, { jitter: 0.0004, acc });
      assert.deepEqual([...new Set(steps)], [1]);
    });

for (const fps of [30, 40, 48, 50, 59.94, 60, 72, 75, 90, 120, 144, 165, 240])
  test(`the game runs at its right speed on a ${fps} Hz screen`, () => {
    const total = play(fps, 20, { jitter: 0.0002 }).reduce((sum, n) => sum + n, 0);
    assert.ok(Math.abs(total - 20 / DT) <= 3, `${total} steps in 20 s`);
  });

test('a late picture takes the lost time and the next pictures are even again', () => {
  const steps = play(60, 5, { late: 100 });
  assert.ok(Math.abs(steps.reduce((sum, n) => sum + n, 0) - 300) <= 1);
  assert.deepEqual([...new Set(steps.slice(105))], [1]);
});

test('a very long picture gives no more than the allowed steps and leaves nothing over', () => {
  let n = 0;
  runSteps(0.1, 4, () => ++n);
  assert.equal(n, 4);
  assert.equal(SIM.acc, 0);
});

test('a step that ends the drive stops the steps of this picture', () => {
  let n = 0;
  runSteps(3 * DT, 4, () => ++n < 2);
  assert.equal(n, 2);
  SIM.acc = 0;
});
