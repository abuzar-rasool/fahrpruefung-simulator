import test from 'node:test';
import assert from 'node:assert/strict';
import { ICONS } from '../../js/ui/icons.js';
import { TASK_STEPS, gearStep, ruleStep, taskStep } from '../../js/ui/taskhint.js';

const words = (t) => t.split(/\s+/).length;
const id = (s) => taskStep(s)?.id ?? null;

test('every task prompt has at most three words in each language and an icon that exists', () => {
  for (const p of Object.values(TASK_STEPS)) {
    assert.ok(words(p.de) <= 3, p.de);
    assert.ok(words(p.en) <= 3, p.en);
    assert.ok(ICONS[p.icon], p.icon);
  }
});

test('a cyclist hint becomes the gap to leave', () => {
  const p = ruleStep('Radfahrer: Spiegel, innerorts mindestens 1,5 m Abstand – sonst dahinter bleiben');
  assert.deepEqual([p.de, p.en], ['1,5 m Abstand', 'Leave 1.5 m']);
  assert.equal(ruleStep('Sie haben Vorfahrt – zügig weiterfahren').id, 'priority');
  assert.equal(ruleStep('Etwas anderes'), null);
});

test('reverse parking goes past the space, stops, selects reverse, looks round and steers', () => {
  const s = { type: 'park', v: 3, ind: 0, gear: 'D', toCar: 5, around: true, reversing: false, angle: 0 };
  assert.equal(id(s), 'signalRight');
  assert.equal(id({ ...s, ind: 1 }), 'passSpace');
  assert.equal(id({ ...s, toCar: -1 }), 'stop');
  assert.equal(id({ ...s, toCar: -1, v: 0 }), 'reverse');
  assert.equal(id({ ...s, toCar: -1, v: 0, gear: 'N' }), 'reverseAgain');
  assert.equal(id({ ...s, toCar: -1, v: 0, gear: 'R' }), 'around');
  assert.equal(id({ ...s, toCar: -1, v: 0, around: false, manual: true }), 'reverseManual');
  assert.equal(id({ ...s, toCar: -1, v: 0, around: false, gear: 'R' }), 'backRight');
  assert.equal(id({ ...s, reversing: true, angle: 0.8 }), 'backLeft');
});

test('turning round ends with a signal to the left and driving out forwards', () => {
  const s = { type: 'corner', turnRound: true, passed: true, reversing: true, revIn: true, v: 0, gear: 'R', ind: 0 };
  assert.equal(id(s), 'forward');
  assert.equal(id({ ...s, gear: 'D' }), 'signalLeft');
  assert.equal(id({ ...s, gear: 'D', ind: -1 }), 'driveOut');
  assert.equal(id({ ...s, passed: false, reversing: false }), 'passStreet');
  assert.equal(id({ ...s, revIn: false }), 'lookBack');
  assert.equal(id({ ...s, revIn: false, lookingBack: true }), null);
});

test('driving near the kerb asks to move away from it', () => {
  assert.equal(id({ kerb: -1 }), 'kerbRight');
  assert.equal(id({ kerb: 1 }), 'kerbLeft');
  assert.equal(id({}), null);
});

test('the reverse gear key stays on screen from stopping at the place until reverse is in, and not before', () => {
  const gear = (s) => gearStep(s)?.id ?? null;
  const corner = { type: 'corner', passed: true, reversing: false, v: 0, gear: 'D' };
  assert.equal(gear(corner), 'reverse');
  assert.equal(gear({ ...corner, gear: 'N' }), 'reverseAgain');
  assert.equal(gear({ ...corner, manual: true, gear: '1' }), 'reverseManual');
  assert.equal(gear({ ...corner, gear: 'R' }), null);
  assert.equal(gear({ ...corner, v: 5 }), null);
  assert.equal(gear({ ...corner, passed: false }), null);
  assert.equal(gear({ ...corner, reversing: true }), null, 'after reversing the way out is forwards');
  assert.equal(gear({ type: 'park', reversing: false, v: 0, gear: 'D', toCar: 2 }), 'reverse');
  assert.equal(gear({ type: 'park', reversing: false, v: 0, gear: 'D', toCar: 20 }), null);
  assert.equal(gear({ type: '', v: 0, gear: 'D' }), null);
});

test('in the mock test nothing tells the candidate where to stop and reverse into a bay', () => {
  const box = { out: false, backs: true, moved: false, entered: false, along: 5 };
  const s = { type: 'box', v: 0, gear: 'D', reversing: false, box };
  assert.equal(gearStep({ ...s, help: true })?.id, 'reverse');
  assert.equal(gearStep({ ...s, help: false }), null);
});

test('parking in a square bay: past it, stop, reverse, look round, steer in, straighten, and further in', () => {
  const box = { out: false, backs: true, moved: false, entered: false, along: -20, angle: 90, road: 3 };
  const s = { type: 'box', v: 3, ind: 0, gear: 'D', around: true, reversing: false, box };
  const at = (more, bay) => id({ ...s, ind: 1, ...more, box: { ...box, ...bay } });
  assert.equal(id(s), 'signalRight');
  assert.equal(at({}, {}), 'passBay');
  assert.equal(at({}, { along: 5 }), 'stop');
  assert.equal(at({ v: 0 }, { along: 5 }), 'reverse');
  assert.equal(at({ v: 0, gear: 'R' }, { along: 5 }), 'around');
  assert.equal(at({ v: 0, gear: 'R', around: false }, { along: 5 }), 'backRight');
  assert.equal(at({ gear: 'R', reversing: true }, { entered: true, angle: 50 }), 'backRight');
  assert.equal(at({ gear: 'R', reversing: true }, { entered: true, angle: 10 }), 'straighten');
  assert.equal(at({ gear: 'R', reversing: true }, { entered: true, angle: 2, road: 1 }), 'deeper');
  assert.equal(at({ gear: 'R', reversing: true }, { entered: true, angle: 2, road: -0.3 }), 'stop');
});

test('parking in an angled bay goes forwards, and the way out asks for the look round first', () => {
  const box = { out: false, backs: false, moved: false, entered: false, along: -20, angle: 45, road: 3 };
  const s = { type: 'box', v: 3, ind: 1, gear: 'D', around: true, reversing: false, box };
  assert.equal(id(s), null);
  assert.equal(id({ ...s, box: { ...box, along: -6 } }), 'around');
  assert.equal(id({ ...s, around: false, box: { ...box, along: -6 } }), 'steerIn');
  const leaving = { ...s, v: 0, box: { ...box, out: true, backs: true } };
  assert.equal(id(leaving), 'around');
  assert.equal(id({ ...leaving, around: false }), 'reverse');
  assert.equal(id({ ...leaving, around: false, gear: 'R' }), 'back');
  assert.equal(id({ ...leaving, around: false, gear: 'R', box: { ...leaving.box, moved: true } }), null);
});
