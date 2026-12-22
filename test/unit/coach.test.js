import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COACH_STEPS,
  COACH_TIMING,
  coachDid,
  coachInit,
  coachNext,
  coachStep,
  coachWanted,
} from '../../js/ui/coach.js';

const parked = { hand: true, v: 0, throttle: 0, brakeIn: 0, wheel: 0 };
const snap = (over) => ({ ...parked, ...over });
const SHOWN = COACH_TIMING.delay + 0.1;

function run(state, s, t) {
  const r = coachStep(state, s, t);
  return [r.st, r.ev];
}

test('the coach only starts on a first test or practice drive', () => {
  const base = { mode: 'exam', done: false, webdriver: false, search: '' };
  assert.equal(coachWanted(base), true);
  assert.equal(coachWanted({ ...base, mode: 'train' }), true);
  assert.equal(coachWanted({ ...base, done: true }), false);
  assert.equal(coachWanted({ ...base, mode: 'free' }), false);
  assert.equal(coachWanted({ ...base, mode: 'demo' }), false);
  assert.equal(coachWanted({ ...base, webdriver: true }), false);
  assert.equal(coachWanted({ ...base, search: '?nointro' }), false);
});

test('?coach shows the coach again on a test drive, even in automated browsers', () => {
  assert.equal(coachWanted({ mode: 'exam', done: true, webdriver: true, search: '?coach' }), true);
  assert.equal(coachWanted({ mode: 'demo', done: false, webdriver: false, search: '?coach' }), false);
});

test('the coach waits a moment before the first tip, then asks for the handbrake', () => {
  let st = coachInit(0);
  [st] = run(st, parked, 0.5);
  assert.equal(st.at, null);
  [st] = run(st, parked, SHOWN);
  assert.equal(st.at, 'hand');
});

test('releasing the handbrake ticks the step, holds the tick, then moves on to the gas', () => {
  let st = coachInit(0);
  let ev;
  [st] = run(st, parked, SHOWN);
  [st, ev] = run(st, snap({ hand: false }), SHOWN + 0.1);
  assert.equal(ev, 'ok');
  assert.equal(st.at, 'hand');
  [st, ev] = run(st, snap({ hand: false }), SHOWN + 0.2);
  assert.equal(ev, null);
  assert.equal(st.at, 'hand');
  [st] = run(st, snap({ hand: false }), SHOWN + 0.11 + COACH_TIMING.hold);
  assert.equal(st.at, 'gas');
});

test('rolling away on the creep alone does not count as pulling away with the gas', () => {
  const did = coachDid({}, snap({ hand: false, v: 1.3, throttle: 0 }));
  assert.equal(did.gas, undefined);
  assert.equal(coachDid({}, snap({ hand: false, v: 1.3, throttle: 0.4 })).gas, true);
});

test('holding the brake at a standstill does not count as braking', () => {
  assert.equal(coachDid({}, snap({ brakeIn: 1 })).brake, undefined);
  assert.equal(coachDid({}, snap({ v: 5, brakeIn: 0.5 })).brake, true);
});

test('steering only counts while the car moves', () => {
  assert.equal(coachDid({}, snap({ wheel: 5 })).steer, undefined);
  assert.equal(coachDid({}, snap({ v: 3, wheel: -2 })).steer, true);
});

test('steering stays done after the wheel re-centres', () => {
  let did = coachDid({}, snap({ v: 4, wheel: 3 }));
  did = coachDid(did, snap({ v: 4, wheel: 0 }));
  assert.equal(did.steer, true);
});

test('steps the player already did before the first tip are skipped', () => {
  let st = coachInit(0);
  [st] = run(st, snap({ hand: false }), 0.3);
  [st] = run(st, snap({ hand: true }), SHOWN);
  assert.equal(st.at, 'gas');
  assert.equal(coachNext({ hand: true, gas: true, steer: true }), 'brake');
});

test('the coach never names a look or a signal, because those are judged duties', () => {
  assert.deepEqual(COACH_STEPS, ['hand', 'gas', 'steer', 'brake']);
});

test('steering and braking are dropped after a while, the first two steps are not', () => {
  let st = coachInit(0);
  let ev;
  [st] = run(st, parked, SHOWN);
  [st] = run(st, parked, 500);
  assert.equal(st.at, 'hand');
  const away = snap({ hand: false, v: 5, throttle: 0.5 });
  [st, ev] = run(st, away, 501);
  assert.equal(ev, 'ok');
  [st] = run(st, away, 502);
  assert.equal(st.at, 'steer');
  [st] = run(st, away, 503 + COACH_TIMING.optional);
  assert.equal(st.at, 'brake');
  [st, ev] = run(st, away, 504 + 2 * COACH_TIMING.optional);
  assert.equal(ev, 'end');
  assert.equal(st.gone, true);
});

test('a whole first drive walks through every step in order and then ends', () => {
  let st = coachInit(0);
  let t = SHOWN;
  const shown = [];
  const ticks = [];
  const phases = [
    {},
    { hand: false },
    { hand: false, v: 3, throttle: 0.5 },
    { hand: false, v: 5, wheel: 2 },
    { hand: false, v: 5, brakeIn: 0.6 },
  ];
  let ended = false;
  for (const p of phases) {
    for (let k = 0; k < 120 && !ended; k++) {
      let ev;
      [st, ev] = run(st, snap(p), t);
      t += 1 / 60;
      if (st.at && shown[shown.length - 1] !== st.at) shown.push(st.at);
      if (ev === 'ok') ticks.push(st.at);
      if (ev === 'end') ended = true;
    }
  }
  assert.deepEqual(shown, COACH_STEPS);
  assert.deepEqual(ticks, COACH_STEPS);
  assert.equal(ended, true);
  assert.equal(st.gone, true);
});

test('the step machine does not change the state it was given', () => {
  const st = coachInit(0);
  const before = JSON.stringify(st);
  coachStep(st, snap({ hand: false }), SHOWN);
  assert.equal(JSON.stringify(st), before);
});
