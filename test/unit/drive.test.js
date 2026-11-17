// One drive (js/sim/drive.js): setting it up and putting the car back on the road after a crash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START, locate } from '../../js/core/map.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { P } from '../../js/sim/player.js';
import { driveStep, recoverCar, startSimDrive } from '../../js/sim/drive.js';
import { town } from '../helpers/game.js';

const DT = 1 / 60;

test('a new exam starts with the car standing in its parking bay, handbrake on, examiner ready', () => {
  town(7); startSimDrive('exam');
  const bay = MAP.edges[START.edge], at = locate(P.x, P.z);
  assert.equal(at.e, bay, 'the car is beside the start road');
  assert.equal(P.v, 0); assert.equal(P.hand, true);
  assert.equal(EX.phase, 'drive'); assert.ok(EX.plan.length > 10, 'the route is planned');
  assert.equal(AP.on, false);
});

test('after a crash the car is put back on the road, standing, and the drive goes on', () => {
  town(7); startSimDrive('demo');
  for (let i = 0; i < 60 * 90; i++) driveStep(DT, {}, null);   // the demonstration driver takes it into town
  EX.crash = { de: 'Test', en: 'Test' }; P.v = 4;
  recoverCar();
  const at = locate(P.x, P.z);
  assert.equal(EX.crash, null);
  assert.equal(P.v, 0);
  assert.ok(Math.abs(at.d) < at.e.hw, `not on the road: ${at.d.toFixed(1)} m from the centre of ${at.e.id}`);
});
