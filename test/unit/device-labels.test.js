import test from 'node:test';
import assert from 'node:assert/strict';
import { INPUT, inputLoadMap, readControls } from '../../js/input/controls.js';
import { P } from '../../js/sim/player.js';
import { capsHtml } from '../../js/ui/keycaps.js';
import { TASK_STEPS } from '../../js/ui/taskhint.js';

const GAMEPAD = { id: 'gamepad', mapping: 'standard', axes: [0, 0, 0, 0] };
const THREE_PEDALS = { id: 'wheel', mapping: '', axes: [0, 1, 1, 1] };
const TWO_PEDALS = { id: 'small wheel', mapping: '', axes: [0, 1, 1, 0] };

const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
test.beforeEach(() => {
  inputLoadMap(null);
  INPUT.held.clear();
  INPUT.pad = null;
  Object.assign(P, { gear: 'D', manual: false, mg: 0, clutch: 0, sv: 0, ind: 0, hand: false, lights: false });
});
test.after(() => {
  Object.defineProperty(globalThis, 'navigator', before);
  INPUT.pad = null;
});

function plugIn(device) {
  const pad = {
    ...device,
    axes: [...device.axes],
    connected: true,
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
  Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [pad] }, configurable: true });
  readControls();
  return pad;
}
function press(pad, number) {
  pad.buttons[number] = { pressed: true, value: 1 };
  readControls();
  pad.buttons[number] = { pressed: false, value: 0 };
  readControls();
}
const caps = (actions, kind) => [...capsHtml(actions, kind).matchAll(/<kbd class="kc">(.*?)<\/kbd>/g)].map((m) => m[1]);
const FIRST_GEAR = ['clutch', 'gearUp'];
const REVERSE = TASK_STEPS.reverseManual.keys;

test('with the keyboard, a manual car asks for the keys', () => {
  P.manual = true;
  assert.deepEqual(caps(FIRST_GEAR, 'keys'), ['C', 'F']);
  assert.deepEqual(caps(REVERSE, 'keys'), ['C', 'V']);
});

test('with a gamepad, a manual car asks for the buttons that work the clutch and the gears', () => {
  const pad = plugIn(GAMEPAD);
  P.manual = true;
  const [clutch, up] = caps(FIRST_GEAR, 'pad');
  assert.match(clutch, /L-Stick drücken.*Press L-Stick/);
  assert.equal(up, 'D-Pad ▲');
  assert.equal(caps(REVERSE, 'pad')[1], 'D-Pad ▼');
  pad.buttons[10] = { pressed: true, value: 1 };
  assert.equal(readControls().clutch, true);
  P.clutch = 1;
  press(pad, 12);
  assert.equal(P.mg, 1);
  press(pad, 13);
  press(pad, 13);
  assert.equal(P.mg, -1);
});

test('with a steering wheel, a manual car asks for its clutch pedal and its gear buttons', () => {
  const pad = plugIn(THREE_PEDALS);
  P.manual = true;
  const [clutch, up] = caps(FIRST_GEAR, 'wheel');
  assert.match(clutch, /Kupplungspedal.*Clutch pedal/);
  assert.equal(up, 'B5');
  assert.equal(caps(REVERSE, 'wheel')[1], 'B6');
  pad.axes[3] = -1;
  assert.equal(readControls().pad.clutch, 1);
  P.clutch = 1;
  press(pad, 4);
  assert.equal(P.mg, 1);
  press(pad, 5);
  press(pad, 5);
  assert.equal(P.mg, -1);
});

test('a steering wheel without a clutch pedal keeps the key for the clutch', () => {
  plugIn(TWO_PEDALS);
  P.manual = true;
  assert.deepEqual(caps(FIRST_GEAR, 'wheel'), ['C', 'B5']);
});

test('the same two wheel buttons signal in an automatic car, so gears there keep the keys', () => {
  const pad = plugIn(THREE_PEDALS);
  assert.deepEqual(caps(['indL', 'indR', 'gearUp', 'gearDn'], 'wheel'), ['B6', 'B5', 'F', 'V']);
  press(pad, 4);
  assert.equal(P.ind, 1);
  P.manual = true;
  assert.deepEqual(caps(['indL', 'indR'], 'wheel'), ['B9', 'B10'], 'in a manual car they change gears');
  press(pad, 8);
  assert.equal(P.ind, -1);
  press(pad, 9);
  assert.equal(P.ind, 1);
});

test('the gear switch and the headlights carry the name of the button that works them', () => {
  for (const [device, kind, gear, lights] of [
    [GAMEPAD, 'pad', ['Y', 3], ['Menu', 9]],
    [THREE_PEDALS, 'wheel', ['B4', 3], ['B3', 2]],
  ]) {
    const pad = plugIn(device);
    Object.assign(P, { gear: 'D', lights: false });
    assert.deepEqual(caps(['gear', 'lights'], kind), [gear[0], lights[0]]);
    press(pad, gear[1]);
    assert.equal(P.gear, 'N');
    press(pad, lights[1]);
    assert.equal(P.lights, true);
  }
});
