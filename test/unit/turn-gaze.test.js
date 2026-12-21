import test from 'node:test';
import assert from 'node:assert/strict';
import { TURN_GAZE, turnGazeStep, turnGazeTarget } from '../../js/render/turn-gaze.js';
import { P, playerReset } from '../../js/sim/player.js';

const BASE = {
  enabled: true,
  reducedMotion: false,
  headTracking: false,
  manualLook: false,
  reversing: false,
  sv: 6,
  yawRate: 0,
  curvature: 0,
};

test('turning right looks slightly right and turning left looks slightly left, within gentle caps', () => {
  const right = turnGazeTarget({ ...BASE, yawRate: 1.2, curvature: 0.15 });
  const left = turnGazeTarget({ ...BASE, yawRate: -1.2, curvature: -0.15 });
  assert.ok(right.yaw < -0.05 && right.yaw >= -TURN_GAZE.maxRight);
  assert.ok(left.yaw > 0.05 && left.yaw <= TURN_GAZE.maxLeft);
  assert.ok(right.fov > 0 && right.fov <= TURN_GAZE.fovBoost);
});

test('head tracking, manual look, reverse, reduced motion or disabling zeroes populated turn gaze immediately', () => {
  const turning = { ...BASE, yawRate: 0.8, curvature: 0.1 };
  for (const override of [
    { enabled: false },
    { reducedMotion: true },
    { headTracking: true },
    { manualLook: true },
    { reversing: true },
  ]) {
    assert.deepEqual(turnGazeTarget({ ...turning, ...override }), { yaw: 0, fov: 0 });
    const state = { yaw: -0.15, fov: 1.5 };
    turnGazeStep(state, { ...turning, ...override }, 1 / 60);
    assert.deepEqual(state, { yaw: 0, fov: 0 });
  }
});

test('turn gaze eases smoothly and never modifies player look state', () => {
  playerReset(0, 0, 0, 6);
  P.lookYaw = 0;
  P.lookAt = null;
  const state = { yaw: 0, fov: 0 };
  for (let i = 0; i < 60; i++) turnGazeStep(state, { ...BASE, yawRate: 0.6, curvature: 0.08 }, 1 / 60);
  assert.ok(state.yaw < -0.1);
  assert.equal(P.lookYaw, 0);
  assert.equal(P.lookAt, null);
  for (let i = 0; i < 120; i++) turnGazeStep(state, BASE, 1 / 60);
  assert.ok(Math.abs(state.yaw) < 0.01);
});
