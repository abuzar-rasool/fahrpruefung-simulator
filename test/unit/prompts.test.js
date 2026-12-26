import test from 'node:test';
import assert from 'node:assert/strict';
import { ICONS } from '../../js/ui/icons.js';
import { promptDone, promptFor } from '../../js/ui/prompts.js';
import { TASK_STEPS } from '../../js/ui/taskhint.js';

const START = {
  demo: false,
  paused: false,
  help: true,
  hints: true,
  stalled: false,
  hand: true,
  v: 0,
  manual: false,
  mg: 1,
  gearDenied: 0,
  neutralGas: false,
  lights: false,
  wiper: false,
  ind: 0,
  t: 4,
  phase: 'drive',
  parkReversing: false,
  parkSet: false,
  coach: null,
  env: { dark: false, rain: false, fog: false },
  turn: null,
  turnNear: false,
  inJunction: false,
  mirrorDue: false,
  lookTurn: null,
  slowTo: 0,
  lesson: null,
  coachOk: null,
  task: null,
};
const rolling = { ...START, hand: false, v: 8, t: 20 };
const id = (snap) => (promptFor(snap) || { id: null }).id;

test('a stalled engine wins over every other prompt', () => {
  const p = promptFor({ ...START, stalled: true, gearDenied: 1, manual: true, env: { dark: true, rain: true } });
  assert.equal(p.id, 'stall');
  assert.deepEqual(p.keys, ['clutch']);
  assert.equal(p.icon, 'tt-engine');
});

test('a start with speed asks for the gas pedal, also without hints', () => {
  const p = promptFor({ ...rolling, hints: false, startsAt: 105 });
  assert.deepEqual([p.keys, p.de, p.en], [['gas'], 'Mit 105 km/h losfahren', 'Start at 105 km/h']);
  assert.ok(ICONS[p.icon]);
});

test('a speed warning comes before every other prompt, in practice and in a mock test', () => {
  const fast = { ...rolling, speedWarning: true, stalled: true, mirrorDue: true, coach: 'steer' };
  assert.deepEqual([id(fast), promptFor(fast).keys], ['speed', ['brake']]);
  assert.equal(id({ ...fast, help: false }), 'speed');
  assert.equal(promptFor({ ...fast, paused: true }), null);
});

test('the handbrake prompt shows at the start and hides when the handbrake is released', () => {
  const p = promptFor(START);
  assert.deepEqual(
    [p.id, p.keys, p.icon, p.de, p.en],
    ['hand', ['hand'], 'tt-park', 'Handbremse lösen', 'Release handbrake'],
  );
  assert.equal(id({ ...START, t: 1 }), null);
  assert.equal(promptDone(p, START), false);
  assert.equal(promptDone(p, { ...START, hand: false }), true);
  assert.equal(id({ ...START, hand: false }), null);
  assert.equal(id({ ...START, help: false }), 'hand');
});

test('the handbrake prompt covers the first coach step and hides while parking backwards', () => {
  assert.equal(id({ ...START, coach: 'hand' }), 'hand');
  assert.equal(id({ ...START, parkReversing: true }), null);
});

test('exam mode never gets an indicator, lights or wiper prompt', () => {
  const dark = { ...rolling, help: false, env: { dark: true, rain: true, fog: true }, turn: 'left', turnNear: true };
  assert.equal(promptFor(dark), null);
  assert.equal(promptFor({ ...dark, parkSet: true, mirrorDue: true, lookTurn: 'left', slowTo: 20 }), null);
  assert.equal(id({ ...dark, help: true }), 'ind');
  assert.equal(id({ ...dark, help: true, hints: false }), null);
});

test('the indicator prompt hides when the correct indicator is on', () => {
  const left = { ...rolling, turn: 'left', turnNear: true };
  const p = promptFor(left);
  assert.deepEqual([p.id, p.keys, p.icon], ['ind', ['indL'], 'ind-l']);
  assert.equal(id({ ...left, ind: 1 }), 'ind');
  assert.equal(id({ ...left, ind: -1 }), null);
  assert.equal(promptDone(p, { ...left, ind: -1 }), true);
  assert.equal(promptDone(p, { ...left, ind: 0, inJunction: true }), false);
  assert.equal(id({ ...left, inJunction: true }), null);
  assert.equal(id({ ...left, turnNear: false }), null);
  assert.deepEqual(promptFor({ ...rolling, turn: 'right', turnNear: true }).keys, ['indR']);
});

test('lights come before wipers in rain, and each prompt goes when the control is on', () => {
  const rain = { ...rolling, env: { dark: false, rain: true, fog: false } };
  assert.equal(id(rain), 'lights');
  assert.equal(id({ ...rain, lights: true }), 'wiper');
  assert.equal(id({ ...rain, lights: true, wiper: true }), null);
  assert.equal(id({ ...rolling, env: { dark: true }, t: 2 }), null);
  assert.equal(promptDone(promptFor(rain), { ...rain, lights: true }), true);
});

test('a manual car asks for the clutch and first gear with both keys', () => {
  const p = promptFor({ ...START, hand: false, manual: true, mg: 0 });
  assert.deepEqual([p.id, p.keys], ['first', ['clutch', 'gearUp']]);
  assert.equal(id({ ...rolling, manual: true, gearDenied: 0.5 }), 'clutch');
  assert.equal(id({ ...rolling, gearDenied: 0.5 }), 'gearstop');
});

test('a manual car in neutral that has to go back is asked for reverse, not for first gear', () => {
  const neutral = { ...START, hand: false, manual: true, mg: 0 };
  assert.equal(id(neutral), 'first');
  assert.equal(id({ ...neutral, gearStep: TASK_STEPS.reverseManual }), 'reverseManual');
});

test('every key prompt has at most three words in each language', () => {
  const snaps = [
    START,
    { ...START, stalled: true },
    { ...rolling, manual: true, gearDenied: 1 },
    { ...rolling, gearDenied: 1 },
    { ...START, hand: false, manual: true, mg: 0 },
    { ...rolling, turn: 'left', turnNear: true },
    { ...rolling, turn: 'right', turnNear: true },
    { ...rolling, env: { dark: true } },
    { ...rolling, lights: true, env: { rain: true } },
    { ...rolling, v: 0, parkSet: true },
    { ...rolling, mirrorDue: true },
    { ...rolling, lookTurn: 'left' },
    { ...rolling, lookTurn: 'right' },
    { ...rolling, slowTo: 20 },
    { ...rolling, neutralGas: true },
    { ...rolling, demo: true },
    { ...rolling, coach: 'gas' },
    { ...rolling, coach: 'steer' },
    { ...rolling, coach: 'brake' },
    { ...rolling, speedWarning: true },
    { ...rolling, lookBackDue: true },
  ];
  const ids = new Set();
  for (const snap of snaps) {
    const p = promptFor(snap);
    ids.add(p.id);
    for (const t of [p.de, p.en]) assert.ok(t.split(/\s+/).length <= 3, t);
    assert.ok(ICONS[p.icon], p.icon);
  }
  assert.equal(ids.size, 19);
});

test('the mock test shows the reverse gear key too, although it has no driving hints', () => {
  const gearStep = { id: 'reverse', keys: ['gear'], icon: 'gear', de: 'Rückwärtsgang einlegen', en: 'Select reverse' };
  const waiting = { ...rolling, v: 0, gearStep, mirrorDue: true };
  assert.equal(id({ ...waiting, help: false, hints: false }), 'reverse');
  assert.equal(id({ ...waiting, coach: 'gas' }), 'reverse');
  assert.equal(id({ ...waiting, help: false, gearStep: null }), null);
});

test('reversing without looking back shows the key for it, in the mock test too, until the driver looks', () => {
  const blind = { ...rolling, help: false, hints: false, lookBackDue: true };
  const p = promptFor(blind);
  assert.deepEqual([p.id, p.keys], ['lookback', ['shR']]);
  assert.equal(promptDone(p, blind), false);
  assert.equal(promptDone(p, { ...blind, lookBackDue: false, lookingBack: true }), true);
});

test('the demo offers its pause key and a paused drive shows nothing', () => {
  const p = promptFor({ ...START, demo: true });
  assert.deepEqual([p.id, p.keys], ['demo', ['pause']]);
  assert.equal(promptFor({ ...START, paused: true }), null);
});

test('before a turn the line goes mirror, indicator, shoulder check and skips a step that is done', () => {
  const all = { ...rolling, turn: 'right', turnNear: true, mirrorDue: true, lookTurn: 'right' };
  assert.equal(id(all), 'mirror');
  assert.equal(id({ ...all, mirrorDue: false }), 'ind');
  assert.equal(id({ ...all, mirrorDue: false, ind: 1 }), 'look');
  assert.equal(id({ ...all, mirrorDue: false, ind: 1, lookTurn: null }), null);
  const mirror = promptFor(all);
  assert.deepEqual(mirror.keys, [], 'the driver turns the head');
  assert.equal(promptDone(mirror, { ...all, mirrorDue: false, mirrorFresh: true }), true);
  assert.equal(promptDone(mirror, { ...all, mirrorDue: false, mirrorFresh: false }), false);
});

test('a lesson step comes before the duties and a manual car still gets its handbrake prompt', () => {
  const lesson = { id: 'lesson-gas', keys: ['gas'], icon: 'speed', de: 'Gas geben', en: 'Press the gas', lesson: true };
  assert.equal(id({ ...START, lesson, mirrorDue: true }), 'lesson-gas');
  assert.equal(id({ ...START, lesson, manual: true }), 'hand');
  assert.equal(promptDone(lesson, { ...START, lesson }), false);
  assert.equal(promptDone(lesson, { ...START, lesson: null }), true);
  assert.equal(promptDone(lesson, { ...START, lesson: null, fading: true }), false, 'no tick for a failed try');
});

test('slowing down for a turn and the task step come after the duties', () => {
  const task = { id: 'stop', keys: ['brake'], icon: 'stop', de: 'Hier anhalten', en: 'Stop here' };
  assert.equal(id({ ...rolling, slowTo: 20, mirrorDue: true, task }), 'mirror');
  assert.deepEqual(
    [promptFor({ ...rolling, slowTo: 20, task }).de, id({ ...rolling, task })],
    ['Auf 20 abbremsen', 'stop'],
  );
  assert.equal(id({ ...rolling, task, help: false }), null);
});

test('after signalling a turn in practice mode, the prompt guides the shoulder check and hides in exam mode', () => {
  const afterInd = { ...rolling, turn: 'left', turnNear: true, ind: -1, lookTurn: 'left' };
  const p = promptFor(afterInd);
  assert.deepEqual([p.id, p.keys, p.icon], ['look', ['shL'], 'shoulder-l']);
  assert.equal(promptDone(p, { ...afterInd, lookTurn: null }), true);
  assert.equal(promptFor({ ...afterInd, help: false }), null);
  assert.deepEqual(promptFor({ ...rolling, turn: 'right', turnNear: true, ind: 1, lookTurn: 'right' }).keys, ['shR']);
});

test('where the mock test begins the line offers it, after the first steps of a drive that began there', () => {
  const begun = { ...START, test: { arrived: false } };
  const arrived = { ...START, test: { arrived: true } };
  const p = promptFor(arrived);
  assert.deepEqual(
    [p.id, p.keys, p.de, p.en],
    ['test', ['test'], 'Probeprüfung hier starten', 'Start the mock test here'],
  );
  assert.ok(ICONS[p.icon]);
  assert.equal(id(begun), 'hand');
  assert.equal(id({ ...begun, hand: false }), 'test');
  assert.equal(id({ ...arrived, manual: true, mg: 0 }), 'test', 'also with the gearbox in neutral');
  assert.equal(id({ ...arrived, stalled: true }), 'stall');
  assert.equal(id({ ...arrived, test: null, hand: false }), null, 'gone when the car drives on');
  assert.equal(id({ ...arrived, paused: true }), null);
});

test('the keys for looking around show only when nothing else is due', () => {
  assert.equal(id({ ...rolling, looks: true }), 'looks');
  assert.equal(id({ ...rolling, looks: true, mirrorDue: true }), 'mirror');
  assert.equal(promptDone(promptFor({ ...rolling, looks: true }), { ...rolling, looked: true }), true);
});
