import test from 'node:test';
import assert from 'node:assert/strict';
import { frameStats } from '../../js/app/frame-stats.js';

test('frame statistics show steady driving, slow frames and freezes apart', () => {
  const gaps = [...Array(94).fill(16), ...Array(4).fill(60), 250, 900];
  assert.deepEqual(frameStats(gaps), {
    frames: 100,
    frame_ms: 16,
    fps: 62.5,
    slow_frames_pct: 6,
    freezes: 2,
    longest_frame_ms: 900,
  });
});

test('frame statistics keep the order of the frames they get and cope with none', () => {
  const gaps = [30, 10, 20];
  frameStats(gaps);
  assert.deepEqual(gaps, [30, 10, 20]);
  assert.deepEqual(frameStats([]), {
    frames: 0,
    frame_ms: null,
    fps: null,
    slow_frames_pct: null,
    freezes: 0,
    longest_frame_ms: null,
  });
});
