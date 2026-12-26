import test from 'node:test';
import assert from 'node:assert/strict';
import { busEmit } from '../../js/core/events.js';
import { SIM } from '../../js/core/state.js';
import { STREET } from '../../js/render/street-parts.js';
import { EX, exFault, exFinish } from '../../js/sim/examiner.js';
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

const { analyticsInit, loadTimes, setConsent } = await import('../../js/app/analytics.js');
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

test('the parts of the loading time are the download, the town and the graphics, and hidden time stands alone', () => {
  const stages = { download: 900, models: 100, world: 1300, shaders: 3000, pictures: 1200, audio: 0 };
  assert.deepEqual(loadTimes({ ms: 4400, stages }, 6400, 2500), {
    load_ms: 6400,
    load_hidden_ms: 2500,
    load_download_ms: 3300,
    load_town_ms: 1300,
    load_graphics_ms: 1800,
  });
});

test('a drive sends one sample with the approved values and nothing else', () => {
  STREET.state.whole = true;
  busEmit('streetPart');
  busEmit('loaded', { ms: 5, stages: {} });
  startDrive();
  pictures(100, 20);
  endDrive();
  assert.equal(samples().length, 1);
  assert.deepEqual(Object.keys(samples()[0]).sort(), [
    'fps',
    'freezes',
    'gpu',
    'load_download_ms',
    'load_graphics_ms',
    'load_hidden_ms',
    'load_ms',
    'load_street_ms',
    'load_town_ms',
    'longest_freeze_ms',
    'picture_changes',
    'picture_graphics_ms',
    'picture_graphics_step',
    'picture_half_rate',
    'picture_low',
    'picture_script_ms',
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

function mockTest() {
  busEmit('beforeDrive', 'exam');
  sent.length = 0;
  exam();
  Object.assign(EX, { t: 300, dist: 2000 });
  busEmit('driveStart', 'exam');
}
const mistake = (sev, code) => exFault(code, sev, 'VB', code, code, 0);
const stopAs = (stopped) => Object.assign(EX, { stopped });
const seeResult = () => busEmit('reportViewed', { mode: 'exam' });
const eventsOf = (name) => sent.filter(({ event }) => event === name).map(({ props }) => props);
const endings = () => eventsOf('drive_ended').map(({ reason, outcome, stop_code: code }) => [reason, outcome, code]);

for (const [name, end, expected] of [
  ['passed', () => exFinish(), ['finished', 'passed', null]],
  ['almost passed', () => (mistake(2, 'red'), exFinish()), ['finished', 'almost_passed', null]],
  ['failed at the end', () => (mistake(3, 'red'), exFinish()), ['finished', 'failed', null]],
  ['stopped for speed', () => (stopAs({ code: 'speed3' }), exFinish()), ['finished', 'stopped', 'speed3']],
  ['ended by a crash', () => stopAs({ code: 'wall', crash: true }), ['ended', 'crashed', 'wall']],
  ['ended with "End and see result"', () => {}, ['ended', 'ended_by_player', null]],
])
  test(`a mock test is counted once and with its ending: ${name}`, () => {
    setConsent(true);
    mockTest();
    end();
    seeResult();
    busEmit('menu');
    assert.deepEqual(endings(), [expected]);
  });

test('a new mock test does not change the numbers of the one before', () => {
  setConsent(true);
  mockTest();
  Object.assign(EX, { t: 600, dist: 5000 });
  busEmit('beforeDrive', 'exam');
  exam();
  busEmit('driveStart', 'exam');
  const [{ reason, minutes, km }] = eventsOf('drive_ended');
  assert.deepEqual([reason, minutes, km], ['restarted', 10, 5]);
});

for (const [name, leave, reason] of [
  ['the end of the route', () => exFinish(), 'finished'],
  ['the result', seeResult, 'ended'],
  ['the home screen', () => busEmit('menu'), 'left'],
])
  test(`the drive after a failed mock test is counted apart and once, up to ${name}`, () => {
    setConsent(true);
    mockTest();
    stopAs({ code: 'wall', crash: true });
    busEmit('keptDriving', 'wall');
    Object.assign(EX, { test: { faults: [], summary: { time: 300, dist: 2000 } }, stopped: null, t: 900, dist: 6000 });
    leave();
    busEmit('menu');
    assert.deepEqual(endings(), [['ended', 'crashed', 'wall']]);
    const [begun] = eventsOf('kept_driving');
    assert.deepEqual([begun.stop_code, begun.minutes, begun.km], ['wall', 5, 2]);
    const ends = eventsOf('kept_driving_ended');
    assert.deepEqual(
      ends.map((q) => [q.reason, q.minutes, q.km]),
      [[reason, 10, 4]],
    );
  });

test('without consent the drive after a failed mock test sends nothing', () => {
  setConsent(false);
  mockTest();
  stopAs({ code: 'speed3' });
  exFinish();
  busEmit('keptDriving', 'speed3');
  busEmit('menu');
  assert.deepEqual(sent, []);
  setConsent(true);
});
