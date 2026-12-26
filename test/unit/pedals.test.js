import test from 'node:test';
import assert from 'node:assert/strict';
import { SIM } from '../../js/core/state.js';
import { INPUT, inputLoadMap, readControls } from '../../js/input/controls.js';
import { checkedPedals } from '../../js/input/pedals.js';
import { setupStep, startSetup } from '../../js/input/pedal-setup.js';
import { WHEELS, wheelPad } from '../helpers/wheels.js';

const DT = 1 / 60;
const PEDALS = ['gas', 'brake', 'clutch'];
const UNKNOWN = 'Unknown wheel (Vendor: 1234 Product: 5678)';
const ODD = { brake: 2, clutch: 3, gas: 6 };
const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function plugIn(...pads) {
  Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
  INPUT.pad = null;
  return pads[0];
}
const read = () => {
  const { pad } = readControls();
  return PEDALS.map((name) => (pad[name] === null ? null : pad[name] + 0));
};
const only = (name) => PEDALS.map((pedal) => (pedal === name ? 1 : 0));

test.beforeEach(() => {
  inputLoadMap(null);
  INPUT.held.clear();
  SIM.opt.pedals = {};
});
test.after(() => {
  Object.defineProperty(globalThis, 'navigator', before);
  INPUT.pad = null;
});

test('each pedal of a known wheel does its own job at once', () => {
  for (const [id, pedals] of Object.entries(WHEELS))
    for (const [pedal, axis] of Object.entries(pedals)) {
      const wheel = plugIn(wheelPad(id, pedals));
      assert.deepEqual(read(), [0, 0, 0], id);
      wheel.axes[axis] = -1;
      assert.deepEqual(read(), only(pedal), `${pedal} of ${id}`);
    }
});

test('an unknown wheel keeps the order gas, brake, clutch, and its hat is no pedal', () => {
  const wheel = plugIn(wheelPad(UNKNOWN, { gas: 1, brake: 2 }));
  assert.deepEqual(read(), [0, 0, null]);
  wheel.axes[2] = -1;
  assert.deepEqual(read(), [0, 1, null]);
});

test('a wheel whose axes all say 0 at first works as soon as it reports its pedals', () => {
  const wheel = plugIn(wheelPad(UNKNOWN, { gas: 1, brake: 2, clutch: 5 }, { rest: 0, hat: 0 }));
  assert.deepEqual(read(), [null, null, null]);
  for (const axis of [1, 2, 5]) wheel.axes[axis] = 1;
  assert.deepEqual(read(), [0, 0, 0]);
  wheel.axes[1] = -1;
  assert.deepEqual(read(), only('gas'));
});

function setUp(pads, manual = true, knownRest = undefined) {
  const setup = startSetup(manual);
  const wait = (seconds) => {
    for (let t = 0; t < seconds; t += DT) setupStep(setup, pads, DT, knownRest);
  };
  const move = (pad, axis, to) => {
    const from = pad.axes[axis];
    for (let i = 1; i <= 10; i++) {
      pad.axes[axis] = from + ((to - from) * i) / 10;
      setupStep(setup, pads, DT, knownRest);
    }
    wait(0.2);
  };
  const press = (pad, axis, full = -1, rest = 1) => {
    move(pad, axis, full);
    wait(0.2);
    assert.equal(setup.say, 'release');
    move(pad, axis, rest);
  };
  return { setup, wait, move, press };
}
const keep = (setup) => (SIM.opt.pedals = checkedPedals(JSON.parse(JSON.stringify({ [setup.id]: setup.found }))));

test('the set-up teaches the game any order, and wins over the list of known wheels', () => {
  for (const id of [UNKNOWN, Object.keys(WHEELS)[0]]) {
    SIM.opt.pedals = {};
    const wheel = plugIn(wheelPad(id, ODD));
    const { setup, wait, press } = setUp([wheel]);
    assert.equal(setup.say, 'feet');
    wait(1.1);
    for (const pedal of PEDALS) {
      assert.equal(setup.say, pedal);
      press(wheel, ODD[pedal]);
    }
    assert.equal(setup.done, true);
    keep(setup);
    for (const pedal of PEDALS) {
      wheel.axes[ODD[pedal]] = -1;
      assert.deepEqual(read(), only(pedal), `${pedal} of ${id}`);
      wheel.axes[ODD[pedal]] = 1;
    }
  }
});

test('the set-up says to let go only when the pedal goes no further', () => {
  const wheel = plugIn(wheelPad(UNKNOWN, ODD));
  const { setup, wait } = setUp([wheel]);
  wait(1.1);
  while (wheel.axes[ODD.gas] > -0.95) {
    wheel.axes[ODD.gas] -= 0.02;
    wait(DT);
    assert.equal(setup.say, 'gas');
  }
  wait(0.4);
  assert.equal(setup.say, 'release');
});

test('an automatic car asks for two pedals, and the third one is still the clutch later', () => {
  const wheel = plugIn(wheelPad(UNKNOWN, ODD));
  const { setup, wait, press } = setUp([wheel], false);
  wait(1.1);
  press(wheel, ODD.gas);
  press(wheel, ODD.brake);
  assert.equal(setup.done, true);
  keep(setup);
  assert.deepEqual(read(), [0, 0, 0]);
  wheel.axes[ODD.clutch] = -1;
  assert.deepEqual(read(), only('clutch'));
});

test('gas and brake on one axis can be set up', () => {
  const wheel = plugIn(wheelPad(UNKNOWN, {}));
  const { setup, wait, press } = setUp([wheel], false);
  wait(1.1);
  press(wheel, 1, -1, 0);
  press(wheel, 1, 1, 0);
  assert.equal(setup.done, true);
  keep(setup);
  assert.deepEqual(read(), [0, 0, null]);
  wheel.axes[1] = -1;
  assert.deepEqual(read(), [1, 0, null]);
  wheel.axes[1] = 1;
  assert.deepEqual(read(), [0, 1, null]);
});

test('pedals that say 0 until the first press can be set up and give no gas after a restart', () => {
  const wheel = plugIn(wheelPad(UNKNOWN, ODD, { rest: 0, hat: 0 }));
  const { setup, wait, press, move } = setUp([wheel], false);
  wait(1.1);
  for (const pedal of ['gas', 'brake']) {
    wheel.axes[ODD[pedal]] = 0.9;
    wait(0.1);
    press(wheel, ODD[pedal]);
  }
  assert.equal(setup.done, true);
  keep(setup);
  const again = plugIn(wheelPad(UNKNOWN, ODD, { rest: 0, hat: 0 }));
  assert.deepEqual(read(), [0, 0, null]);
  again.axes[ODD.gas] = -1;
  assert.equal(read()[0], 1);
  again.axes[ODD.gas] = 0;
  assert.ok(read()[0] > 0.4, 'a half pressed pedal that has reported before still counts');
  move(again, ODD.gas, 1);
});

test('a pedal that is down when the set-up starts is waited for, and never saved upside down', () => {
  const wheel = plugIn(wheelPad(UNKNOWN, ODD));
  const rest = wheel.axes.slice();
  wheel.axes[ODD.gas] = -1;
  const known = setUp([wheel], false, () => rest);
  known.wait(3);
  assert.equal(known.setup.say, 'feet');
  known.move(wheel, ODD.gas, 1);
  known.wait(1.1);
  assert.equal(known.setup.say, 'gas');

  wheel.axes[ODD.gas] = -1;
  const unknown = setUp([wheel], false);
  unknown.wait(1.1);
  unknown.move(wheel, ODD.gas, 1);
  unknown.move(wheel, ODD.gas, -1);
  unknown.move(wheel, ODD.gas, 1);
  unknown.press(wheel, ODD.brake);
  unknown.wait(2);
  assert.deepEqual([unknown.setup.done, unknown.setup.say], [false, 'feet']);
});

test('with two devices the one with the pressed pedals is set up and used', () => {
  const stick = wheelPad('Gear stick', { gas: 1, brake: 2 });
  const wheel = wheelPad(UNKNOWN, ODD, { index: 1 });
  plugIn(stick, wheel);
  const { setup, wait, press } = setUp([stick, wheel], false);
  wait(1.1);
  press(wheel, ODD.gas);
  press(wheel, ODD.brake);
  assert.deepEqual([setup.done, setup.id], [true, UNKNOWN]);
  keep(setup);
  wheel.axes[ODD.gas] = -1;
  assert.equal(read()[0], 1);
});

test('a wheel that is unplugged during the set-up starts from the beginning', () => {
  const wheel = plugIn(wheelPad(UNKNOWN, ODD));
  const pads = [wheel];
  const { setup, wait, press, move } = setUp(pads, false);
  wait(1.1);
  press(wheel, ODD.gas);
  move(wheel, ODD.brake, -1);
  pads.length = 0;
  wait(0.1);
  assert.equal(setup.say, 'plug');
  wheel.axes[ODD.brake] = 1;
  pads.push(wheel);
  wait(0.5);
  assert.deepEqual([setup.say, setup.found], ['feet', {}]);
  wait(1);
  assert.equal(setup.say, 'gas');
});

test('stored pedals that make no sense are thrown away', () => {
  const gas = { axis: 1, rest: 1, full: -1 };
  const good = { gas, brake: { ...gas, axis: 2 } };
  const bad = { a: null, b: {}, c: { gas }, d: { ...good, brake: { ...gas, axis: '2' } }, e: { ...good, clutch: 3 } };
  const flat = { gas, brake: { axis: 2, rest: 1, full: 1 } };
  assert.deepEqual(checkedPedals({ ...bad, flat, good }), { good });
  for (const broken of [null, undefined, 'x', 3]) assert.deepEqual(checkedPedals(broken), {});
});
