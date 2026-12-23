import test from 'node:test';
import assert from 'node:assert/strict';
import { inputLoadMap, readControls } from '../../js/input/controls.js';
import { P } from '../../js/sim/player.js';
import { capsHtml } from '../../js/ui/keycaps.js';

const GAMEPAD = { id: 'gamepad', mapping: 'standard', axes: [0, 0, 0, 0] };
const STEERING_WHEEL = { id: 'wheel', mapping: '', axes: [0, 1, 1, 0] };

function pressButton(device, button) {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  const pad = { ...device, connected: true, buttons };
  Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [pad] }, configurable: true });
  readControls();
  buttons[button] = { pressed: true, value: 1 };
  return readControls();
}

test('a hint about gears names the button that does it on a gamepad and on a steering wheel', () => {
  inputLoadMap(null);
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const inReverse = () => P.gear === 'R';
  try {
    for (const [action, kind, device, label, button, works] of [
      ['gear', 'pad', GAMEPAD, 'Y', 3, inReverse],
      ['gearDn', 'pad', GAMEPAD, 'D-Pad ▼', 13, inReverse],
      ['gearUp', 'pad', GAMEPAD, 'D-Pad ▲', 12, () => P.gear === 'D'],
      ['clutch', 'pad', GAMEPAD, 'L-Stick drücken', 10, (controls) => controls.clutch],
      ['gear', 'wheel', STEERING_WHEEL, 'B4', 3, inReverse],
    ]) {
      Object.assign(P, { gear: 'N', manual: false, sv: 0 });
      assert.ok(works(pressButton(device, button)), `${label} on the ${kind}`);
      assert.ok(capsHtml([action], kind).includes(`>${label}<`), `${action} on the ${kind}`);
    }
    assert.equal(capsHtml(['gear'], 'keys'), '<kbd class="kc">R</kbd>');
  } finally {
    Object.defineProperty(globalThis, 'navigator', before);
  }
});
