import test from 'node:test';
import assert from 'node:assert/strict';
import { e2eFiles, planShards, readTimes, splitFiles, titleTimes } from '../../tools/e2e_shards.js';
import { commandFor } from '../../tools/browser_tests.js';

const parts = (times) => Object.entries(times).map(([name, seconds]) => ({ name, seconds }));
const names = (shards) => shards.map((shard) => shard.parts.map((part) => part.name));

test('the stored times are above zero, and no time is left for a removed file', () => {
  const files = e2eFiles();
  for (const [file, time] of Object.entries(readTimes())) {
    assert.ok(files.includes(file), `${file} no longer exists`);
    assert.ok(time > 0, file);
  }
  for (const plain of [true, false])
    for (const file of [...Object.keys(titleTimes(plain)), ...Object.keys(readTimes(plain))])
      assert.ok(files.includes(file), `${file} no longer exists`);
});

test('shards are balanced by time: the slowest file is never stacked on top of others when there is room', () => {
  assert.deepEqual(names(planShards(parts({ a: 300, b: 100, c: 100, d: 100 }), 2)), [['a'], ['b', 'c', 'd']]);
});

test('every test of a split file runs in one part, and a test that nobody has measured runs in every part', () => {
  const titles = { 'long.test.js': { one: 80, two: 70, three: 60, four: 5 }, 'short.test.js': { five: 20, six: 20 } };
  const split = splitFiles(['long.test.js', 'short.test.js', 'new.test.js'], { 'long.test.js': 215 }, titles, 120);
  const long = split.filter((part) => part.name === 'long.test.js');
  assert.equal(long.length, 3);
  for (const title of Object.keys(titles['long.test.js']))
    assert.equal(long.filter((part) => !part.skip.includes(title)).length, 1, title);
  assert.ok(long.every((part) => !part.skip.includes('a new test')));
  assert.deepEqual(
    split.filter((part) => part.name !== 'long.test.js'),
    [
      { name: 'short.test.js', seconds: 120, skip: [] },
      { name: 'new.test.js', seconds: 120, skip: [] },
    ],
  );
});

test('a part leaves a test out by its whole title, also with signs that mean something in a pattern', () => {
  const title = 'the sign "a/b" (WebGL) costs 1.5 $ + more?';
  const pattern = commandFor({ file: 'a.test.js', skip: [title] }, 'times.md')
    .find((word) => word.startsWith('--test-skip-pattern='))
    .slice('--test-skip-pattern='.length);
  assert.ok(new RegExp(pattern).test(title));
  assert.ok(!new RegExp(pattern).test(title + ' and more'));
  assert.ok(!new RegExp(pattern).test(title.replace('.', 'x')));
});
