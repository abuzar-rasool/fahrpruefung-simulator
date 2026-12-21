import test from 'node:test';
import assert from 'node:assert/strict';
import { promptDone, promptFor } from '../../js/ui/prompts.js';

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
  textHint: null,
};
const rolling = { ...START, hand: false, v: 8, t: 20 };
const id = (snap) => (promptFor(snap) || { id: null }).id;

test('a stalled engine wins over every other prompt', () => {
  const p = promptFor({ ...START, stalled: true, gearDenied: 1, manual: true, env: { dark: true, rain: true } });
  assert.equal(p.id, 'stall');
  assert.deepEqual(p.keys, ['clutch']);
  assert.equal(p.icon, 'tt-engine');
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

test('the handbrake prompt waits while the coach shows the same step', () => {
  assert.equal(id({ ...START, coach: 'hand' }), null);
  assert.equal(id({ ...START, coach: 'gas' }), 'hand');
  assert.equal(id({ ...START, parkReversing: true }), null);
});

test('exam mode never gets an indicator, lights or wiper prompt', () => {
  const dark = { ...rolling, help: false, env: { dark: true, rain: true, fog: true }, turn: 'left', turnNear: true };
  assert.equal(promptFor(dark), null);
  assert.equal(promptFor({ ...dark, parkSet: true, textHint: { de: 'a', en: 'b' } }), null);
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
  ];
  const ids = new Set();
  for (const snap of snaps) {
    const p = promptFor(snap);
    ids.add(p.id);
    for (const t of [p.de, p.en]) assert.ok(t.split(/\s+/).length <= 3, t);
  }
  assert.equal(ids.size, 9);
});

test('the model drive shows its own line, a paused drive shows nothing, and other tips keep their text', () => {
  assert.equal(id({ ...START, demo: true }), 'demo');
  assert.equal(promptFor({ ...START, paused: true }), null);
  const tip = promptFor({ ...rolling, textHint: { de: 'Sie können schneller fahren', en: 'You can drive faster' } });
  assert.deepEqual(tip, { id: 'text', text: { de: 'Sie können schneller fahren', en: 'You can drive faster' } });
});

test('after signalling a turn in practice mode, the prompt guides the shoulder check and hides in exam mode', () => {
  const afterInd = { ...rolling, turn: 'left', turnNear: true, ind: -1, lookTurn: 'left' };
  const p = promptFor(afterInd);
  assert.deepEqual([p.id, p.keys, p.icon], ['look', ['shL'], 'shoulder-l']);
  assert.equal(promptDone(p, { ...afterInd, lookTurn: null }), true);
  assert.equal(promptFor({ ...afterInd, help: false }), null);
  assert.deepEqual(promptFor({ ...rolling, turn: 'right', turnNear: true, ind: 1, lookTurn: 'right' }).keys, ['shR']);
});
