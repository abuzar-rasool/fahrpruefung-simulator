import test from 'node:test';
import assert from 'node:assert/strict';
import { e2eFiles, readTimes, planShards } from '../../tools/e2e_shards.js';

test('every browser test file has a measured time, and no time is left for a removed file', () => {
  const files = e2eFiles();
  const times = readTimes();
  assert.deepEqual(Object.keys(times).sort(), files, 'update test/e2e/durations.json');
  for (const f of files) assert.ok(times[f] > 0, f);
});

test('the CI shards run every browser test file exactly once', () => {
  const files = e2eFiles();
  for (const count of [1, 3, 10, 12]) {
    const planned = planShards(files, readTimes(), count).flatMap((s) => s.files);
    assert.deepEqual(planned.sort(), files, `${count} shards`);
  }
});

test('shards are balanced by time: the slowest file is never stacked on top of others when there is room', () => {
  const times = { 'a.test.js': 300, 'b.test.js': 100, 'c.test.js': 100, 'd.test.js': 100 };
  const shards = planShards(Object.keys(times), times, 2);
  assert.deepEqual(
    shards.map((s) => s.files),
    [['a.test.js'], ['b.test.js', 'c.test.js', 'd.test.js']],
  );
});

test('a new file without a measured time counts as the slowest file, so it gets a shard of its own', () => {
  const shards = planShards(['new.test.js', 'a.test.js', 'b.test.js'], { 'a.test.js': 50, 'b.test.js': 40 }, 2);
  assert.ok(
    shards.some((s) => s.files.join() === 'new.test.js'),
    JSON.stringify(shards.map((s) => s.files)),
  );
});
