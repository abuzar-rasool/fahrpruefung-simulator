import test from 'node:test';
import assert from 'node:assert/strict';
import { INPUT, inputLoadMap, readControls } from '../../js/input/controls.js';

function fresh() {
  inputLoadMap(null);
  INPUT.held.clear();
  INPUT.touchSteer = null;
  INPUT.steeredByKeys = true;
}

test('a driver who steers with the keys is a key driver, also between two key presses', () => {
  fresh();
  INPUT.held.add('ArrowLeft');
  assert.equal(readControls().keySteer, true);
  INPUT.held.clear();
  assert.equal(readControls().keySteer, true);
});

test('steering by touch or with a pad button ends key steering until a steering key is pressed again', () => {
  for (const steer of [
    () => (INPUT.touchSteer = 0.3),
    () => INPUT.held.add('Touch:left'),
    () => INPUT.held.add('Pad:right'),
  ]) {
    fresh();
    steer();
    assert.equal(readControls().keySteer, false);
    INPUT.held.clear();
    INPUT.touchSteer = null;
    assert.equal(readControls().keySteer, false, 'still the other device after letting go');
    INPUT.held.add('KeyD');
    assert.equal(readControls().keySteer, true);
  }
});
