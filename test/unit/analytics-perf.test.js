import test from 'node:test';
import assert from 'node:assert/strict';
import { busEmit } from '../../js/core/events.js';
import { SIM } from '../../js/core/state.js';
import { exam } from '../helpers/game.js';

const AGREED = 'yes-place';
const kept = new Map([['fahrsimConsent', AGREED]]);
const waiting = [];
const sent = [];
const heard = {};
const box = { checked: false };
const posthog = {
  out: null,
  init() {},
  register() {},
  opt_in_capturing: () => (posthog.out = false),
  opt_out_capturing: () => (posthog.out = true),
  capture: (event, props) => sent.push({ event, props }),
};

Object.assign(globalThis, {
  localStorage: {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => kept.set(key, value),
    removeItem: (key) => kept.delete(key),
  },
  requestAnimationFrame: (draw) => waiting.push(draw),
  window: { addEventListener: (type, hear) => (heard[type] = hear), posthog, navigator: {} },
  location: { hostname: 'example.org' },
  document: {
    documentElement: { classList: { contains: () => false }, style: { setProperty() {} } },
    getElementById: (id) => (id === 'oStats' ? box : id === 'oStatsRow' ? {} : null),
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
const reports = () => sent.filter(({ event }) => event === 'report_viewed').length;
function answerInOtherTab(answer) {
  if (answer === 'yes') kept.set('fahrsimConsent', AGREED);
  else for (const key of [...kept.keys()]) kept.delete(key);
  if (answer === 'no') kept.set('fahrsimConsent', answer);
  heard.storage({ key: answer ? 'fahrsimConsent' : null });
}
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

test('withdrawing consent deletes the stored numbers about drives', () => {
  setConsent(true);
  startDrive();
  busEmit('examEnd');
  kept.set('fahrsimStats', '{"examsFinished":1}');
  assert.equal(typeof kept.get('fahrsimDrives'), 'string');
  setConsent(false);
  assert.deepEqual([...kept], [['fahrsimConsent', 'no']]);
});

test('the report is sent only for a drive with consent from start to end', () => {
  setConsent(true);
  startDrive();
  busEmit('examEnd');
  busEmit('reportViewed', { serious_faults: 1 });
  assert.equal(reports(), 1);
  setConsent(false);
  startDrive();
  setConsent(true);
  busEmit('examEnd');
  busEmit('reportViewed', { serious_faults: 1 });
  assert.equal(reports(), 0);
  startDrive();
  setConsent(false);
  setConsent(true);
  busEmit('examEnd');
  busEmit('reportViewed', { serious_faults: 1 });
  assert.equal(reports(), 0);
});

for (const [name, answer] of [
  ['consent withdrawn', 'no'],
  ['browser data deleted', null],
])
  test(`${name} in another tab stops this one as well`, () => {
    setConsent(true);
    startDrive();
    pictures(80, 20);
    answerInOtherTab(answer);
    assert.equal(posthog.out, true);
    assert.equal(box.checked, false);
    pictures(1, 20);
    assert.equal(waiting.length, 0, 'the page still measures every picture');
    answerInOtherTab('yes');
    assert.deepEqual([posthog.out, box.checked], [false, true]);
    pictures(80, 20);
    endDrive();
    busEmit('reportViewed', { serious_faults: 1 });
    assert.deepEqual([samples(), aboutDrives(), reports()], [[], ['drive_started'], 0]);
  });

test('something else stored in another tab changes nothing here', () => {
  setConsent(true);
  startDrive();
  pictures(80, 20);
  heard.storage({ key: 'fahrsim' });
  endDrive();
  assert.equal(samples().length, 1);
});

test('the box in the settings always shows the stored answer', () => {
  for (const yes of [true, false, true]) {
    setConsent(yes, 'banner');
    assert.equal(box.checked, yes);
  }
});
