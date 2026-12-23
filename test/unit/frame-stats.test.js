import test from 'node:test';
import assert from 'node:assert/strict';
import { frameStats } from '../../js/app/frame-stats.js';

test('the average frame rate counts pictures per second, so rare long gaps lower it', () => {
  const gaps = [...Array(94).fill(16), ...Array(4).fill(60), 250, 900];
  assert.deepEqual(frameStats(gaps), {
    fps: 34.6,
    slow_frames_pct: 6,
    freezes: 2,
    longest_freeze_ms: 900,
  });
});

test('without a freeze there is no longest freeze, and without pictures there are no values', () => {
  assert.deepEqual(frameStats([10, 30, 80]), {
    fps: 25,
    slow_frames_pct: 33.3,
    freezes: 0,
    longest_freeze_ms: null,
  });
  assert.deepEqual(frameStats([]), { fps: null, slow_frames_pct: null, freezes: 0, longest_freeze_ms: null });
});
