import test from 'node:test';
import assert from 'node:assert/strict';
import { withoutBlockers } from '../../tools/world_tests.js';

const SEEDS = [1, 2, 3, 4, 5, 6];

function planWith(clashes, rounds) {
  return (skip) => {
    rounds.push([...skip]);
    const tests = [];
    const blocked = new Map();
    for (const seed of SEEDS.filter((s) => !skip.has(s))) {
      const against = tests.filter((t) => clashes.some((pair) => pair.includes(t) && pair.includes(seed)));
      for (const t of against) blocked.set(t, (blocked.get(t) || 0) + 1);
      if (!against.length) tests.push(seed);
    }
    return { tests, blocked };
  };
}

test('one mock test that uses the parking street of all others gives way to them', () => {
  const rounds = [];
  const clashes = [3, 4, 5, 6].map((seed) => [2, seed]);
  assert.deepEqual(withoutBlockers(5, planWith(clashes, rounds)).tests, [1, 3, 4, 5, 6]);
  assert.deepEqual(rounds, [[], [2]]);
});

test('mock tests that fit together are planned once', () => {
  const rounds = [];
  assert.deepEqual(withoutBlockers(6, planWith([], rounds)).tests, SEEDS);
  assert.equal(rounds.length, 1);
});

test('when leaving tests out does not help, the largest set stays', () => {
  const clashes = SEEDS.flatMap((a) => SEEDS.filter((b) => b > a).map((b) => [a, b]));
  assert.deepEqual(withoutBlockers(3, planWith(clashes, [])).tests, [1]);
});
