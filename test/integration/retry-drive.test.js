import test from 'node:test';
import assert from 'node:assert/strict';
import { retrySpot } from '../../js/core/retry.js';
import { AP, apStart } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX, exFault } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { mkVeh, placeOnLane } from '../../js/sim/traffic.js';
import { DT, useTown } from '../helpers/district.js';

test('trying again starts before the real place in Offenbach and leads to it by the same turns', () => {
  useTown('offenbach', 7);
  startSimDrive('demo');
  let fault = null;
  let turns = 0;
  let inside = null;
  for (let i = 0; i < 240 / DT && !fault; i++) {
    driveStep(DT, { keySteer: false }, null);
    if (P.jx && P.jx !== inside) turns++;
    inside = P.jx;
    if (turns >= 2 && !P.jx && P.e) fault = exFault('probe', 2, 'VB', 'Probe', 'Probe', 0);
  }
  assert.ok(fault?.back, 'the drive reached a second junction and knows the way back');
  const spot = retrySpot(fault.back);
  startSimDrive('free', true, spot);
  assert.equal(P.e.id, fault.back.road);
  assert.equal(P.v, 0);
  assert.deepEqual(
    EX.plan.slice(0, fault.back.plan.length).map(({ node, out }) => ({ node, out })),
    fault.back.plan,
  );
  apStart();
  AP.mode = 'road';
  AP.g = Object.assign(mkVeh('car'), { isGhost: true, aggr: false, v0f: 0.93, T: 2.1 });
  placeOnLane(AP.g, P.e, spot.dir, spot.s);
  const seen = new Set();
  for (let i = 0; i < 180 / DT && EX.dist < spot.goal; i++) {
    driveStep(DT, { keySteer: false }, null);
    if (P.e) seen.add(P.e.id);
  }
  AP.on = false;
  assert.ok(seen.has(fault.road), 'drives over the road of the mistake again');
});
