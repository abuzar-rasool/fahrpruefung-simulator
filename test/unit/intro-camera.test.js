import test from 'node:test';
import assert from 'node:assert/strict';
import { D, head, looks, reset, run } from '../helpers/virtual-head.js';
import { cameraOn } from '../helpers/camera.js';
import { useTown } from '../helpers/district.js';
import { learnIntro } from '../helpers/intro-learner.js';
import { DT } from '../../js/core/state.js';
import { clamp } from '../../js/core/util.js';
import { INPUT } from '../../js/input/controls.js';
import { EX } from '../../js/sim/examiner.js';
import { introAction, introCard } from '../../js/ui/intro-text.js';
import { capsHtml } from '../../js/ui/keycaps.js';

test.before(() => cameraOn());

const TURNED = { mirror: -10 * D, shL: 40 * D, shR: -40 * D };
const HEAD_SPEED = 150 * D * DT;

function lookByHead(cue) {
  head.yaw += clamp((TURNED[cue] || 0) - head.yaw, -HEAD_SPEED, HEAD_SPEED);
  head.pitch = cue === 'mirror' ? 6 * D : 0;
  looks.length = 0;
  run(DT);
  return looks.map((look) => look.k);
}

function introWithCamera(options = {}) {
  const caps = {};
  const cards = new Set();
  reset();
  INPUT.lookKeys = false;
  try {
    const each = (I) => {
      cards.add(introCard(I).de);
      if (I.cue) caps[I.cue] = capsHtml(introAction(I).keys, 'keys');
    };
    return { ...learnIntro({ look: lookByHead, each, ...options }), caps, cards };
  } finally {
    INPUT.lookKeys = true;
  }
}

test('with the camera on, turning the head gets a new player through the intro, and no look asks for a key', () => {
  useTown('offenbach');
  const { I, seconds, log, faults, caps, cards } = introWithCamera();
  assert.ok(I.done, 'stuck at ' + log.at(-1)[1]);
  assert.ok(seconds < 120, seconds.toFixed(0) + ' s');
  assert.equal(faults, 0);
  for (const cue of ['mirror', 'shL', 'shR']) assert.equal(caps[cue], '', cue);
  for (const cue of ['gas', 'stop', 'indL', 'indR']) assert.match(caps[cue], /<kbd/, cue);
  assert.ok(cards.has('Über die linke Schulter schauen'));
});

test('with the camera on, the shoulder check of the intro waits until the head has turned', () => {
  useTown('offenbach');
  const until = (I) => I.task === 'shL' && EX.t > I.since + 5;
  const look = (cue) => lookByHead(cue === 'shL' ? null : cue);
  const { I } = introWithCamera({ look, until });
  assert.equal(I.task, 'shL');
  assert.equal(I.cue, 'shL');
});
