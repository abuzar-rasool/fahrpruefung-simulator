import test from 'node:test';
import assert from 'node:assert/strict';
import { SIM } from '../../js/core/state.js';
import { driverView } from '../../js/render/driver-view.js';
import { loadOpt, saveOpt } from '../../js/ui/settings.js';

const NEW_SEAT = { seatH: 0.01, seatX: -0.1 };
const across = (fov, aspect) => (2 * Math.atan(Math.tan((fov * Math.PI) / 360) * aspect) * 180) / Math.PI;

function browser(t) {
  const { localStorage, window } = globalThis;
  const opt = { ...SIM.opt };
  t.after(() => {
    Object.assign(globalThis, { localStorage, window });
    SIM.opt = opt;
  });
  let stored = null;
  globalThis.localStorage = { getItem: () => stored, setItem: (_, text) => (stored = text) };
  return (saved) => {
    if (saved) stored = JSON.stringify(saved);
    SIM.opt = { ...opt };
    loadOpt();
    return driverView(SIM.opt, 16 / 9);
  };
}

test('a new player sees more in a wide window, but never more than 120 degrees from left to right', () => {
  const angle = (aspect) => driverView(SIM.opt, aspect).fov;
  assert.deepEqual([4 / 3, 16 / 10, 16 / 9, 21 / 9].map(angle), [64, 64, 72, 72]);
  assert.ok(Math.abs(across(angle(32 / 9), 32 / 9) - 120) < 1e-9);
});

test('a player who never changed the view gets the new one, also with old saved settings', (t) => {
  const visit = browser(t);
  assert.deepEqual(visit(), { ...NEW_SEAT, fov: 72 }, 'first visit');
  assert.deepEqual(visit({ seatH: 0, seatX: 0, fov: 62, fovUser: false }), { ...NEW_SEAT, fov: 72 });
  assert.deepEqual(visit({ seatH: 0, seatX: 0, fov: 70, fovUser: false }), { ...NEW_SEAT, fov: 72 });
});

test('a player who changed the seat or the angle keeps it', (t) => {
  const visit = browser(t);
  assert.deepEqual(visit({ seatH: 0.05, seatX: 0.1, fov: 62, fovUser: true }), { seatH: 0.05, seatX: 0.1, fov: 62 });
  assert.deepEqual(visit({ seatH: 0, seatX: -0.04, fov: 70, fovUser: false }), { seatH: 0.01, seatX: -0.04, fov: 72 });
});

test('a seat put back to zero in this version stays there after the next visit', (t) => {
  const visit = browser(t);
  visit({ seatH: 0, seatX: 0, fov: 62, fovUser: false });
  Object.assign(SIM.opt, { seatH: 0, seatX: 0 });
  saveOpt();
  assert.deepEqual(visit(), { seatH: 0, seatX: 0, fov: 72 });
});

test('stored nonsense never becomes a seat or an angle', (t) => {
  const visit = browser(t);
  for (const nonsense of ['far', {}, [3], true, null])
    assert.deepEqual(visit({ seatH: nonsense, seatX: nonsense, fov: nonsense }), { ...NEW_SEAT, fov: 72 });
});
