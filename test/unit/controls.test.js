import test from 'node:test';
import assert from 'node:assert/strict';
import { SIM } from '../../js/core/state.js';
import { P } from '../../js/sim/player.js';
import { INPUT, inputLoadMap, keyUnused, layoutOf, padSettle, readControls } from '../../js/input/controls.js';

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

test('a pad button that was pressed in a menu does nothing in the drive until it is pressed again', () => {
  fresh();
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  const pad = { id: 'test pad', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons };
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [pad] }, configurable: true });
  try {
    const press = (on) => (buttons[0] = { pressed: on, value: on ? 1 : 0 });
    P.hand = false;
    readControls();
    padSettle();
    press(true);
    readControls();
    readControls();
    assert.equal(P.hand, false, 'the press that chose "continue" does not pull the handbrake');
    press(false);
    readControls();
    press(true);
    readControls();
    assert.equal(P.hand, true, 'a new press does');
  } finally {
    Object.defineProperty(globalThis, 'navigator', before);
    INPUT.pad = null;
  }
});

test('a built-in key is free only while no usable action has it', () => {
  fresh();
  const gearbox = SIM.opt.trans;
  SIM.opt.trans = 'auto';
  assert.deepEqual(['KeyP', 'KeyT', 'KeyG', 'KeyC', 'KeyW'].map(keyUnused), [true, true, true, true, false]);
  SIM.opt.trans = 'manual';
  assert.equal(keyUnused('KeyC'), false, 'C is the clutch of a manual car');
  SIM.opt.trans = 'auto';
  INPUT.map.brake = ['KeyC'];
  INPUT.map.horn = ['KeyP'];
  assert.deepEqual(['KeyC', 'KeyP'].map(keyUnused), [false, false]);
  SIM.opt.trans = gearbox;
  fresh();
});

test('a new action does not take a key that the player already uses for something else', () => {
  inputLoadMap({ horn: ['Enter'] });
  assert.deepEqual(INPUT.map.horn.slice(0, -2), ['Enter']);
  assert.deepEqual(INPUT.map.test, ['Pad:test', 'Touch:test']);
  assert.ok(INPUT.map.gas.includes('ArrowUp'));
  inputLoadMap({ test: ['KeyB'] });
  assert.equal(INPUT.map.test[0], 'KeyB');
  fresh();
  assert.equal(INPUT.map.test[0], 'Enter');
});

const keysOf = (id) => INPUT.map[id].filter((c) => !/^(Pad|Touch):/.test(c));
const DRIVE = ['gas', 'left', 'brake', 'right'];

test('one hand drives and the other hand looks around, with the arrows and with the letters', () => {
  const ARROWS = ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'];
  const LETTERS = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
  for (const [name, hand, other] of [
    ['arrows', ARROWS, LETTERS],
    ['wasd', LETTERS, ARROWS],
  ]) {
    inputLoadMap(null, name);
    assert.deepEqual(DRIVE.flatMap(keysOf), hand);
    assert.deepEqual(
      ['shL', 'shR'].map((id) => keysOf(id)[0]),
      [other[1], other[3]],
    );
    const all = Object.keys(INPUT.map).flatMap(keysOf);
    assert.equal(new Set(all).size, all.length, 'no key does two things');
  }
  fresh();
});

test('until the player has pressed a driving key both hands can drive', () => {
  fresh();
  assert.equal(INPUT.layout, null);
  assert.deepEqual(keysOf('gas'), ['ArrowUp', 'KeyW']);
  assert.deepEqual(['ArrowLeft', 'KeyS', 'KeyQ', 'KeyZ'].map(layoutOf), ['arrows', 'wasd', null, null]);
});

test('the mirror key of an older version is gone, and all other stored keys stay', () => {
  fresh();
  const old = Object.fromEntries(Object.keys(INPUT.map).map((id) => [id, keysOf(id)]));
  for (const mirror of [['KeyM'], ['KeyU']]) {
    inputLoadMap({ ...old, mirror });
    assert.deepEqual([INPUT.layout, INPUT.map.mirror, keyUnused(mirror[0])], [null, undefined, true]);
  }
  inputLoadMap({ ...old, mirror: ['KeyH'], horn: ['KeyM'] });
  assert.deepEqual([INPUT.layout, keysOf('horn'), keysOf('shL')], ['own', ['KeyM'], ['KeyZ']]);
  fresh();
});

test('stored keys of an older version stay as they are when the player had changed one', () => {
  fresh();
  const old = Object.fromEntries(Object.keys(INPUT.map).map((id) => [id, keysOf(id)]));
  delete old.hazard;
  inputLoadMap(old);
  assert.equal(INPUT.layout, null, 'the old standard keys are no choice');
  inputLoadMap({ ...old, horn: ['KeyB'] });
  assert.equal(INPUT.layout, 'own');
  assert.deepEqual([keysOf('gas'), keysOf('horn'), keysOf('hazard')], [['ArrowUp', 'KeyW'], ['KeyB'], []]);
  fresh();
});
