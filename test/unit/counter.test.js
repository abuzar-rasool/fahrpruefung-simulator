import test from 'node:test';
import assert from 'node:assert/strict';
import { EX, exSummary } from '../../js/sim/examiner.js';
import { COUNTER_ZERO, counterMood, counterRise, counterState } from '../../js/ui/counter.js';
import { exam } from '../helpers/game.js';

const fault = (sev, code = 'x' + sev) => ({ code, sev, cat: 'VB', de: '', en: '' });
const withFaults = (list) => {
  exam();
  EX.faults.push(...list);
  return EX.faults;
};

test('one serious fault with few minor faults is borderline, not failed', () => {
  const state = counterState(withFaults([fault(2), fault(1), fault(1), fault(0)]));
  assert.deepEqual(state, { n: 4, good: 1, minor: 2, serious: 1, failed: false, mood: 'worried' });
});

test('seven minor faults show the failed state', () => {
  const six = counterState(withFaults(Array.from({ length: 6 }, () => fault(1))));
  assert.equal(six.failed, false);
  EX.faults.push(fault(1));
  const seven = counterState(EX.faults, six);
  assert.equal(seven.minor, 7);
  assert.equal(seven.failed, true);
});

test('two serious faults, or one that ends the test, show the failed state', () => {
  assert.equal(counterState(withFaults([fault(2), fault(2)])).failed, true);
  const fatal = counterState(withFaults([fault(3)]));
  assert.equal(fatal.failed, true);
  assert.equal(fatal.serious, 1);
});

test('the counter adds only the new faults and names the slot that rose', () => {
  const faults = withFaults([fault(1)]);
  const first = counterState(faults);
  assert.equal(counterState(faults, first), first);
  faults.push(fault(2));
  const second = counterState(faults, first);
  assert.deepEqual(counterRise(first, second), ['serious']);
  assert.equal(second.minor, 1);
});

test('the live count of good entries is the count the end report prints', () => {
  const state = counterState(withFaults([fault(0, 'nav'), fault(0, 'turnok'), fault(1)]));
  assert.equal(state.good, exSummary().good);
  assert.equal(state.good, 2);
});

test('a new drive starts the counter at zero without a pop', () => {
  const old = counterState(withFaults([fault(1), fault(2)]));
  const fresh = counterState(withFaults([]), old);
  assert.deepEqual(fresh, COUNTER_ZERO);
  assert.deepEqual(counterRise(old, fresh), []);
});

test('the face shows how the drive is going: happy with no faults, calm with minor ones, worried when borderline, sad when failed', () => {
  assert.equal(counterState(withFaults([fault(0)])).mood, 'happy');
  assert.equal(counterState(withFaults([fault(1), fault(1)])).mood, 'ok');
  assert.equal(counterState(withFaults([fault(2)])).mood, 'worried');
  assert.equal(counterState(withFaults([fault(2), fault(2)])).mood, 'sad');
  assert.equal(counterMood('pass', 0, 0), 'happy');
  assert.equal(counterMood('fail', 7, 0), 'sad');
});
