import test from 'node:test';
import assert from 'node:assert/strict';
import { SIM } from '../../js/core/state.js';
import { INPUT, inputLoadMap } from '../../js/input/controls.js';
import { lookStep } from '../../js/input/look.js';
import { P } from '../../js/sim/player.js';
import { EX, exFinish } from '../../js/sim/examiner.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { startSimDrive } from '../../js/sim/drive.js';
import {
  FACE_LOST_MS,
  FACE_TURNED_MS,
  camAsked,
  camInUse,
  camOffered,
  faceGuardNext,
  faceGuardOn,
  faceSeen,
} from '../../js/ui/camrules.js';
import { loadOpt } from '../../js/ui/settings.js';

test('the camera replaces the look keys only after it has been set up', () => {
  assert.equal(camInUse({ cam: false }), false, 'a first visit');
  assert.equal(camInUse({ cam: true }), false, 'switched on, not set up');
  assert.equal(camInUse({ cam: false, htSetup: 'done' }), false, 'set up, switched off');
  assert.equal(camInUse({ cam: false, htSetup: 'skip' }), false);
  assert.equal(camInUse({ cam: true, htSetup: 'done' }), true);
});

test('stored settings switch the camera on only when they say exactly that it is on and set up', (t) => {
  const { localStorage, window } = globalThis;
  const opt = { ...SIM.opt };
  t.after(() => {
    Object.assign(globalThis, { localStorage, window });
    Object.assign(SIM.opt, { htSetup: undefined }, opt);
  });
  globalThis.window = { innerWidth: 1366, innerHeight: 650 };
  const camera = (saved) => {
    SIM.opt.htSetup = undefined;
    globalThis.localStorage = { getItem: () => JSON.stringify(saved), setItem() {} };
    loadOpt();
    return SIM.opt.cam;
  };
  assert.equal(camera({ cam: true, htSetup: 'done' }), true);
  for (const saved of [
    { cam: 'false', htSetup: 'skip' },
    { cam: 'false', htSetup: 'done' },
    { cam: 1, htSetup: 'done' },
    { cam: true, htSetup: 'skip' },
    { cam: true },
  ])
    assert.equal(camera(saved), false, JSON.stringify(saved));
});

const FIRST_VISIT = { camFree: false, device: 'desktop', there: true, opt: { cam: false }, search: '' };
const ASKED = { asked: true, offered: true };
const RECOMMENDED = { asked: false, offered: true };
const NOTHING = { asked: false, offered: false };
function visit(more = {}) {
  const at = { ...FIRST_VISIT, ...more };
  const offered = camOffered(at);
  return { asked: camAsked({ ...at, offered }), offered };
}

test('whoever has not decided about the camera is asked once, the others only see the recommendation', () => {
  assert.deepEqual(visit(), ASKED, 'a first visit');
  assert.deepEqual(visit({ opt: { cam: false, lastMode: 'exam' } }), ASKED, 'a returning player who was never asked');
  assert.deepEqual(visit({ opt: { cam: false, htSetup: 'skip' } }), RECOMMENDED, 'went on with the keys');
  assert.deepEqual(visit({ opt: { cam: false, htSetup: 'done' } }), RECOMMENDED, 'switched the camera off again');
  assert.deepEqual(visit({ opt: { cam: true } }), RECOMMENDED, 'allowed the camera and left before the end');
  assert.deepEqual(visit({ opt: { cam: true, htSetup: 'done' } }), NOTHING, 'already looks with the head');
});

test('a phone, a tablet, a computer without a camera and a scripted browser never hear of the camera', () => {
  for (const at of [{ device: 'mobile' }, { device: 'tablet' }, { there: false }, { camFree: true }])
    assert.deepEqual(visit(at), NOTHING, JSON.stringify(at));
});

test('a link to a drive or a lesson starts without the question', () => {
  for (const search of ['?go=free', '?lang=en&go=exam', '?lesson=first-drive'])
    assert.deepEqual(visit({ search }), RECOMMENDED, search);
  for (const search of ['?town=offenbach', '?lang=en', '?mango=1']) assert.deepEqual(visit({ search }), ASKED, search);
});

test('a player without a camera is never stopped for a missing face', () => {
  assert.equal(
    faceGuardOn({ camFree: false, mode: 'exam', opt: { cam: false, htSetup: 'skip' }, phase: 'drive' }),
    false,
  );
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
  const lookIsOver = { on: true, face: false, seen: 1000, dAhead: true };
  assert.equal(faceSeen(lookIsOver, 1000 + FACE_LOST_MS + 500), 'turned', 'the view is ahead again, the head not yet');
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
  setRng(mulberry32(7919));
  startSimDrive('exam');
  const guard = () => faceGuardOn({ camFree: false, mode: 'exam', opt: { cam: true }, phase: EX.phase });
  assert.equal(guard(), true);
  EX.onFinish = null;
  exFinish();
  assert.equal(guard(), false);
});
