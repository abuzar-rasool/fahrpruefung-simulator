import test from 'node:test';
import assert from 'node:assert/strict';
import { busEmit } from '../../js/core/events.js';
import { SIM } from '../../js/core/state.js';
import { exam } from '../helpers/game.js';

const kept = new Map([['fahrsimConsent', 'yes']]);
const waiting = [];
const sent = [];
const posthog = { init() {}, register() {}, capture: (event, props) => sent.push({ event, props }) };

Object.assign(globalThis, {
  localStorage: {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => kept.set(key, value),
    removeItem: (key) => kept.delete(key),
  },
  requestAnimationFrame: (draw) => waiting.push(draw),
  window: { addEventListener() {}, posthog, navigator: {} },
  location: { hostname: 'example.org' },
  document: {
    documentElement: { classList: { contains: () => false }, style: { setProperty() {} } },
    getElementById: () => null,
    createElement: () => ({}),
    head: { appendChild: (script) => script.onload() },
  },
});

const { analyticsInit, setConsent } = await import('../../js/app/analytics.js');
analyticsInit();

let now = 0;
function pictures(count, ms) {
  for (let i = 0; i < count; i++) {
    now += ms;
    SIM.frame++;
    for (const draw of waiting.splice(0)) draw(now);
  }
}
function startDrive() {
  sent.length = 0;
  exam();
  SIM.state = 'drive';
  busEmit('driveStart', 'free');
}
const endDrive = () => busEmit('menu');
const aboutDrives = () => sent.map(({ event }) => event).filter((event) => event.startsWith('drive_'));
const samples = () => sent.filter(({ event }) => event === 'perf_sample').map(({ props }) => props);

test('a drive sends one sample with the approved values and nothing else', () => {
  startDrive();
  pictures(100, 20);
  endDrive();
  assert.equal(samples().length, 1);
  assert.deepEqual(Object.keys(samples()[0]).sort(), [
    'fps',
    'freezes',
    'gpu',
    'load_ms',
    'longest_freeze_ms',
    'picture_graphics_step',
    'picture_half_rate',
    'picture_low',
    'picture_script_step',
    'renderer',
    'slow_frames_pct',
  ]);
  assert.equal(samples()[0].fps, 50);
});

test('withdrawing consent stops the measuring at once and drops what was measured', () => {
  startDrive();
  pictures(80, 20);
  setConsent(false);
  pictures(1, 20);
  assert.equal(waiting.length, 0, 'the page still measures every picture');
  setConsent(true);
  pictures(80, 20);
  endDrive();
  assert.deepEqual(samples(), []);
  assert.deepEqual(aboutDrives(), ['drive_started']);
  startDrive();
  pictures(80, 40);
  endDrive();
  assert.equal(samples().length, 1);
  assert.equal(samples()[0].fps, 25);
});

test('consent given during a drive measures from the next drive on', () => {
  setConsent(false);
  startDrive();
  pictures(80, 20);
  setConsent(true);
  pictures(80, 20);
  endDrive();
  assert.deepEqual([samples(), aboutDrives()], [[], []]);
  startDrive();
  pictures(80, 20);
  endDrive();
  assert.equal(samples().length, 1);
  assert.deepEqual(aboutDrives(), ['drive_started', 'drive_summary', 'drive_ended']);
});
