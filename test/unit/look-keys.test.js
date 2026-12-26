import test from 'node:test';
import assert from 'node:assert/strict';
import { lookStep } from '../../js/input/look.js';
import { INPUT, inputLoadMap } from '../../js/input/controls.js';
import { P, playerReset } from '../../js/sim/player.js';

function reset() {
  inputLoadMap(null);
  INPUT.held.clear();
  INPUT.lookKeys = true;
  playerReset(0, 0, 0, 0);
  Object.assign(P, { lookYaw: 0, lookPitch: 0 });
}

test('a held shoulder check returns promptly and smoothly after release', () => {
  reset();
  for (const [key, side] of [
    ['KeyZ', 1],
    ['KeyX', -1],
  ]) {
    INPUT.held.add(key);
    for (let i = 0; i < 40; i++) lookStep(1 / 60, null);
    const yaw = P.lookYaw;
    assert.ok(yaw * side > 1.3);
    INPUT.held.clear();
    lookStep(1 / 60, null);
    assert.ok(Math.abs(P.lookYaw) < Math.abs(yaw));
    assert.ok(Math.abs(yaw - P.lookYaw) < 0.25);
    for (let i = 0; i < 18; i++) lookStep(1 / 60, null);
    assert.ok(Math.abs(P.lookYaw) < 0.05);
  }
});

function look(seconds, key = null) {
  let seen = [];
  for (let i = 0; i < seconds * 60; i++) {
    INPUT.held.clear();
    if (key) INPUT.held.add(key);
    seen = seen.concat(lookStep(1 / 60, null));
  }
  INPUT.held.clear();
  return seen;
}

test('in reverse one tap on the right shoulder key looks out of the rear window and stays there', () => {
  reset();
  P.gear = 'R';
  look(0.1, 'KeyX');
  const seen = look(2);
  assert.ok(P.lookYaw < -2.8, 'looks back: ' + P.lookYaw);
  assert.ok(seen.includes('shR'), 'the examiner sees the look for as long as it lasts');
  look(0.1, 'KeyX');
  look(1);
  assert.ok(Math.abs(P.lookYaw) < 0.05, 'a second tap looks ahead again');
});

test('in reverse holding the key looks back only while it is held', () => {
  reset();
  P.gear = 'R';
  look(1.5, 'KeyX');
  assert.ok(P.lookYaw < -2.8);
  look(1);
  assert.ok(Math.abs(P.lookYaw) < 0.05);
});

test('leaving reverse or looking left ends the view to the back, and in a forward gear nothing changes', () => {
  for (const end of [() => (P.gear = 'D'), () => look(0.1, 'KeyZ')]) {
    reset();
    P.gear = 'R';
    look(0.1, 'KeyX');
    look(1);
    end();
    look(1.5);
    assert.ok(Math.abs(P.lookYaw) < 0.05);
  }
  reset();
  look(1, 'KeyX');
  assert.ok(P.lookYaw > -2 && P.lookYaw < -1.8, 'the normal shoulder check');
});

test('with head tracking or a gamepad stick, turning right in reverse looks out of the rear window', () => {
  reset();
  P.gear = 'R';
  P.padLook = -1.9;
  look(1.5);
  assert.ok(P.lookYaw < -2.8);
  P.padLook = null;
  const head = { on: true, face: true, yaw: -1.6, pitch: 0 };
  P.lookYaw = 0;
  for (let i = 0; i < 90; i++) lookStep(1 / 60, head);
  assert.ok(P.lookYaw < -2.8);
});
