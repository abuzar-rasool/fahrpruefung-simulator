import test from 'node:test';
import assert from 'node:assert/strict';
import { D, ease, head, reset, run } from '../helpers/virtual-head.js';
import { EX } from '../../js/sim/examiner.js';
import { junctionLookInit, junctionLookStep, lookSeen } from '../../js/sim/junction-look.js';

Object.assign(EX, { t: 0, dist: 0, started: false });

function turnHead(degrees, seconds = 0.6) {
  reset();
  junctionLookInit();
  const there = ease(0, degrees * D, 0.25);
  const back = ease(degrees * D, 0, 0.25);
  run(seconds + 0.5, (t) => {
    head.yaw = t < seconds ? there(t) : back(t - seconds);
    junctionLookStep();
  });
  return { left: lookSeen('left'), right: lookSeen('right') };
}

for (const mode of ['direct', 'snap'])
  test(`the camera sees a turn of the head to the side street, to the side it went (${mode})`, async () => {
    const { SIM } = await import('../helpers/virtual-head.js');
    SIM.opt.htMode = mode;
    assert.deepEqual(turnHead(35), { left: true, right: false });
    assert.deepEqual(turnHead(-35), { left: false, right: true });
    assert.deepEqual(turnHead(2), { left: false, right: false });
  });
