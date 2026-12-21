import test from 'node:test';
import assert from 'node:assert/strict';
import { INPUT, inputLoadMap } from '../../js/input/controls.js';
import { lookStep } from '../../js/input/look.js';
import { P } from '../../js/sim/player.js';
import { EX, exFinish } from '../../js/sim/examiner.js';
import { startSimDrive } from '../../js/sim/drive.js';
import {
  FACE_LOST_MS,
  FACE_TURNED_MS,
  camNeeded,
  driveGate,
  faceGuardNext,
  faceGuardOn,
  faceSeen,
} from '../../js/ui/camrules.js';

const SET_UP = { cam: true, htSetup: 'done' };
const CAM_ON = { on: true, starting: false, err: '' };

test('without a set-up camera every drive opens the camera step first', () => {
  assert.equal(camNeeded({ camFree: false, opt: {}, ht: CAM_ON }), true);
  assert.equal(camNeeded({ camFree: false, opt: { cam: true }, ht: CAM_ON }), true);
  assert.equal(camNeeded({ camFree: false, opt: { htSetup: 'done' }, ht: CAM_ON }), true);
  assert.equal(camNeeded({ camFree: false, opt: SET_UP, ht: CAM_ON }), false);
});

test('a set-up camera that failed to start sends the player back to the camera step', () => {
  assert.equal(camNeeded({ camFree: false, opt: SET_UP, ht: { on: false, starting: false, err: 'denied' } }), true);
  assert.equal(camNeeded({ camFree: false, opt: SET_UP, ht: { on: false, starting: true, err: 'denied' } }), false);
});

test('a player who chose to drive without a camera is never sent back to the camera step', () => {
  const skip = { cam: false, htSetup: 'skip' };
  assert.equal(camNeeded({ camFree: false, opt: skip, ht: { on: false, starting: false, err: 'nocam' } }), false);
  assert.equal(faceGuardOn({ camFree: false, mode: 'exam', opt: skip, phase: 'drive' }), false);
});

test('the automated tests and the test bot drive without a camera', () => {
  assert.equal(camNeeded({ camFree: true, opt: {}, ht: { on: false, err: 'nocam' } }), false);
});

test('a drive asked for while the setup is open waits for the setup instead of starting under it', () => {
  assert.equal(driveGate({ setupOpen: true, needsCam: false }), 'wait');
  assert.equal(driveGate({ setupOpen: true, needsCam: true }), 'wait');
  assert.equal(driveGate({ setupOpen: false, needsCam: true }), 'setup');
  assert.equal(driveGate({ setupOpen: false, needsCam: false }), 'start');
});

test('the face counts as lost only after it has been out of sight for a moment', () => {
  const ht = { on: true, face: false, seen: 1000 };
  assert.equal(faceSeen({ ...ht, face: true }, 99999), 'ok');
  assert.equal(faceSeen(ht, 1000 + FACE_LOST_MS - 1), 'ok');
  assert.equal(faceSeen(ht, 1000 + FACE_LOST_MS + 1), 'lost');
  assert.equal(faceSeen({ on: false, starting: true }, 0), 'wait');
  assert.equal(faceSeen({ on: false, starting: false }, 0), 'off');
});

test('losing the face pauses the drive and finding it again resumes it', () => {
  assert.equal(faceGuardNext('drive', 'lost'), 'look');
  assert.equal(faceGuardNext('drive', 'off'), 'look');
  assert.equal(faceGuardNext('look', 'lost'), 'look');
  assert.equal(faceGuardNext('look', 'ok'), 'drive');
  assert.equal(faceGuardNext('drive', 'ok'), 'drive');
  assert.equal(faceGuardNext('drive', 'turned'), 'drive');
  assert.equal(faceGuardNext('look', 'turned'), 'drive');
  assert.equal(faceGuardNext('report', 'lost'), 'report');
  assert.equal(faceGuardNext('pause', 'lost'), 'pause');
});

test('a face turned sideways for a shoulder check does not pause the drive within FACE_TURNED_MS', () => {
  const ht = { on: true, face: false, seen: 1000, rel: { ya: 0.6 } };
  assert.equal(faceSeen(ht, 1000 + FACE_LOST_MS + 500), 'turned');
  assert.equal(faceSeen(ht, 1000 + FACE_TURNED_MS - 1), 'turned');
  assert.equal(faceSeen(ht, 1000 + FACE_TURNED_MS + 1), 'lost');
});

test('the face guard watches only a running drive with the camera on, never the demo or a finished test', () => {
  const on = { camFree: false, mode: 'exam', opt: { cam: true }, phase: 'drive' };
  assert.equal(faceGuardOn(on), true);
  assert.equal(faceGuardOn({ ...on, phase: 'done' }), false);
  assert.equal(faceGuardOn({ ...on, mode: 'demo' }), false);
  assert.equal(faceGuardOn({ ...on, opt: { cam: false } }), false);
  assert.equal(faceGuardOn({ ...on, camFree: true }), false);
});

test('with camera-only driving the mirror and shoulder keys, a tap and the pad look do not count as looks', () => {
  inputLoadMap(null);
  Object.assign(P, { lookYaw: 0, lookPitch: 0, lookPrev: null, lookHold: 0, lookKey: null, lookKeyT: 0, apLook: null });
  try {
    INPUT.lookKeys = false;
    for (const key of ['KeyZ', 'KeyX', 'KeyM']) {
      INPUT.held.clear();
      INPUT.held.add(key);
      INPUT.tap = 'mirror';
      P.padLook = 1.4;
      for (let i = 0; i < 30; i++) assert.deepEqual(lookStep(1 / 60, null), [], key);
      assert.ok(Math.abs(P.lookYaw) < 1e-9, key + ' does not turn the head');
    }
    INPUT.lookKeys = true;
    INPUT.held.clear();
    INPUT.held.add('KeyZ');
    P.padLook = null;
    assert.deepEqual(lookStep(1 / 60, null), ['shL']);
  } finally {
    INPUT.lookKeys = true;
    INPUT.held.clear();
    INPUT.tap = null;
    P.padLook = null;
  }
});

test('the face guard is on for the whole test the examiner runs and off once the test is finished', () => {
  startSimDrive('exam');
  const guard = () => faceGuardOn({ camFree: false, mode: 'exam', opt: { cam: true }, phase: EX.phase });
  assert.equal(guard(), true);
  EX.onFinish = null;
  exFinish();
  assert.equal(guard(), false);
});
