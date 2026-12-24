import test from 'node:test';
import assert from 'node:assert/strict';
import { busEmit } from '../../js/core/events.js';
import { exam } from '../helpers/game.js';

const kept = new Map([
  ['fahrsimConsent', 'yes'],
  ['fahrsimDrives', '7'],
]);
const sent = [];
const heard = {};
const box = { checked: true };
let loaded = 0;
const posthog = { init() {}, register() {}, capture: (event) => sent.push(event) };

Object.assign(globalThis, {
  localStorage: {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => kept.set(key, value),
    removeItem: (key) => kept.delete(key),
  },
  requestAnimationFrame() {},
  window: { addEventListener: (type, hear) => (heard[type] = hear), posthog, navigator: {} },
  location: { hostname: 'example.org' },
  document: {
    documentElement: { classList: { contains: () => false }, style: { setProperty() {} } },
    getElementById: (id) => (id === 'oStats' ? box : id === 'oStatsRow' ? {} : null),
    createElement: () => ({}),
    head: {
      appendChild(script) {
        loaded++;
        script.onload();
      },
    },
  },
});

const { analyticsInit, setConsent } = await import('../../js/app/analytics.js');

const drive = () => {
  exam();
  busEmit('driveStart', 'free');
  busEmit('menu');
};

test('a "yes" to the text without the place loads and sends nothing until the player answers again', () => {
  analyticsInit();
  drive();
  heard.storage({ key: 'fahrsimConsent' });
  assert.deepEqual([box.checked, loaded, sent], [false, 0, []]);

  setConsent(true);
  drive();
  assert.deepEqual([box.checked, loaded], [true, 1]);
  assert.ok(sent.includes('drive_started'));
  assert.notEqual(kept.get('fahrsimConsent'), 'yes', 'the new answer differs from the old one');
});
