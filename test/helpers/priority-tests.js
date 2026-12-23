import test from 'node:test';
import assert from 'node:assert/strict';
import { demoExam, finishesWell } from './demo-drive.js';
import { watchPriorityRoads } from './priority-traffic.js';

export function townDrives(from, to) {
  for (let seed = from; seed <= to; seed++) {
    const stops = [];
    let drive = null;
    test(`town ${seed}: the demonstration drive finishes the whole exam route without a serious fault or a crash`, () => {
      drive = demoExam(seed, watchPriorityRoads(stops));
      finishesWell(drive);
    });
    test(`town ${seed}: no car on the priority road stops before a junction without a reason`, () => {
      assert.ok(drive, 'the drive took place');
      assert.deepEqual(stops.slice(0, 5), []);
    });
  }
}
