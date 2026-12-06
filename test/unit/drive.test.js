import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START, locate } from '../../js/core/map.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { P, playerReset } from '../../js/sim/player.js';
import { SIM } from '../../js/core/state.js';
import { wrapPi } from '../../js/core/util.js';
import { driveStep, laneHeadingForKeySteering, recoverCar, startSimDrive } from '../../js/sim/drive.js';
import { updatePlayerNav } from '../../js/sim/traffic.js';
import { town } from '../helpers/game.js';

const DT = 1 / 60;

test('a new exam starts with the car standing in its parking bay, handbrake on, examiner ready', () => {
  town(7);
  startSimDrive('exam');
  const bay = MAP.edges[START.edge];
  const at = locate(P.x, P.z);
  assert.equal(at.e, bay, 'the car is beside the start road');
  assert.equal(P.v, 0);
  assert.equal(P.hand, true);
  assert.equal(EX.phase, 'drive');
  assert.ok(EX.plan.length > 10, 'the route is planned');
  assert.equal(AP.on, false);
});

test('after a crash the car is put back on the road, standing, and the drive goes on', () => {
  town(7);
  startSimDrive('demo');
  for (let i = 0; i < 60 * 90; i++) driveStep(DT, {}, null);
  EX.crash = { de: 'Test', en: 'Test' };
  P.v = 4;
  recoverCar();
  const at = locate(P.x, P.z);
  assert.equal(EX.crash, null);
  assert.equal(P.v, 0);
  assert.ok(Math.abs(at.d) < at.e.hw, `not on the road: ${at.d.toFixed(1)} m from the centre of ${at.e.id}`);
});

function carOnAnyTwoWayRoad(laneIndex) {
  const e = MAP.edgeList.find((x) => !x.oneway && x.len > 80 && x.kind === 'town');
  const q = e.lane[laneIndex].at(e.lane[laneIndex].len / 2);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 12);
  updatePlayerNav(P);
  SIM.offroad = false;
  EX.inBay = false;
  return Math.atan2(q.dz, q.dx);
}

test('the stabiliser follows the lane the car drives in, in both directions of a road', () => {
  town(7);
  startSimDrive('free');
  for (const laneIndex of [0, 1]) {
    const heading = carOnAnyTwoWayRoad(laneIndex);
    const given = laneHeadingForKeySteering({ keySteer: true });
    assert.ok(given != null && Math.abs(wrapPi(given - heading)) < 0.02, `lane ${laneIndex}: ${given}`);
  }
});

test('the stabiliser is off inside a junction and for a steering wheel', () => {
  town(7);
  startSimDrive('free');
  carOnAnyTwoWayRoad(0);
  assert.equal(laneHeadingForKeySteering({ keySteer: false }), null, 'wheel, stick or touch');
  SIM.opt.steer = 'mouse';
  assert.equal(laneHeadingForKeySteering({ keySteer: true }), null, 'mouse');
  SIM.opt.steer = 'keys';
  P.jx = P.e.nb;
  assert.equal(laneHeadingForKeySteering({ keySteer: true }), null, 'junction');
  P.jx = null;
  EX.task = { type: 'park' };
  assert.equal(laneHeadingForKeySteering({ keySteer: true }), null, 'basic task');
  EX.task = null;
  EX.inBay = true;
  assert.equal(laneHeadingForKeySteering({ keySteer: true }), null, 'parking bay');
  EX.inBay = false;
  EX.ab.zone = 'aux';
  assert.equal(laneHeadingForKeySteering({ keySteer: true }), null, 'Autobahn slip road');
  EX.ab.zone = 0;
  assert.equal(laneHeadingForKeySteering({ keySteer: true }), 0, 'Autobahn lane');
  EX.ab.zone = null;
  SIM.offroad = true;
  assert.equal(laneHeadingForKeySteering({ keySteer: true }), null, 'beside the road');
  SIM.offroad = false;
  assert.notEqual(laneHeadingForKeySteering({ keySteer: true }), null);
});

test('the demonstration drive steers itself: the stabiliser gets no say', () => {
  town(7);
  startSimDrive('demo');
  const before = P.wheel;
  driveStep(DT, { keySteer: true }, null);
  assert.equal(AP.on, true);
  assert.ok(Math.abs(P.wheel - before) < 0.5);
});
