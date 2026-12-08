import test from 'node:test';
import assert from 'node:assert/strict';
import { busOn } from '../../js/core/events.js';
import { MAP, START, locate } from '../../js/core/map.js';
import { CW } from '../../js/core/carriageway.js';
import { EX, offRoadMargin } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { P, playerReset } from '../../js/sim/player.js';
import { SIM } from '../../js/core/state.js';
import { wrapPi } from '../../js/core/util.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';
import {
  OFF_ROAD_SECONDS,
  STUCK_SECONDS,
  driveStep,
  laneHeadingForKeySteering,
  recoverCar,
  startSimDrive,
} from '../../js/sim/drive.js';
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

const resets = [];
busOn('carReset', (d) => resets.push(d));

function grassBeside(e) {
  const ln = e.lane[0];
  const q = ln.at(ln.len / 2);
  const out = e.hw + offRoadMargin(e) + 6;
  const c = e.poly.at(e.poly.project(q.x, q.z).s);
  const side = Math.sign((q.x - c.x) * -c.dz + (q.z - c.z) * c.dx) || 1;
  const x = c.x - c.dz * out * side;
  const z = c.z + c.dx * out * side;
  const at = locate(x, z);
  return { q, side, grass: { x, z }, at };
}

function quietRoad() {
  for (const e of MAP.edgeList) {
    if (e.oneway || e.kind === 'ramp' || e.lane[0].len < 120 || e.bay) continue;
    const spot = grassBeside(e);
    if (!spot.at || spot.at.e !== e) continue;
    if (spot.at.dist - e.hw < offRoadMargin(e) + 3) continue;
    return { e, ...spot };
  }
  return null;
}

test('a car driven onto the grass is put back on its lane after about 3 s, standing, and the exam keeps the fault', () => {
  town(7);
  startSimDrive('exam');
  const road = quietRoad();
  assert.ok(road, 'a straight two-way road with open ground beside it');
  const { e, q, side } = road;
  const along = Math.atan2(q.dz, q.dx);
  playerReset(q.x, q.z, along + side * 0.7, 9);
  P.hand = false;
  P.gear = 'D';
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.parked.length = 0;
  EX.faults.length = 0;
  resets.length = 0;
  let offAt = null;
  let t = 0;
  for (; t < 20 && !resets.length; t += DT) {
    driveStep(DT, {}, null);
    const at = locate(P.x, P.z);
    if (offAt == null && (!at || at.dist - at.e.hw > offRoadMargin(at.e))) offAt = t;
  }
  assert.ok(offAt != null, 'the car left the road');
  assert.equal(resets.length, 1, 'the car was put back once');
  assert.equal(resets[0].reason, 'offroad');
  assert.ok(t - offAt > OFF_ROAD_SECONDS - 0.2 && t - offAt < OFF_ROAD_SECONDS + 0.5, `reset after ${t - offAt} s`);
  const at = locate(P.x, P.z);
  assert.ok(Math.abs(at.d) < at.e.hw, `back on the road: ${at.d.toFixed(1)} m from the centre of ${at.e.id}`);
  assert.equal(at.e, e, 'on the road it left');
  assert.equal(P.v, 0);
  const lane = at.e.lane[P.dir].at(at.e.lane[P.dir].project(P.x, P.z).s);
  assert.ok(Math.cos(P.h - Math.atan2(lane.dz, lane.dx)) > 0.99, 'facing along its lane');
  assert.equal(EX.crash, null, 'no crash screen');
  assert.equal(EX.phase, 'drive');
  assert.ok(EX.plan.length > 0, 'the route goes on');
  const left = EX.faults.filter((f) => f.code === 'offroad');
  assert.equal(left.length, 1, 'one "left the road" fault');
  assert.equal(left[0].sev, 3);
  for (let i = 0; i < 60 * 2; i++) driveStep(DT, {}, null);
  assert.equal(resets.length, 1, 'a car standing on its lane is not put back again');
});

test('a car held on the verge beyond the pavement that does not move with the gas pressed in gear is put back on the road after about 5 s', () => {
  town(7);
  startSimDrive('exam');
  const { e, q, side } = quietRoad();
  const c = e.poly.at(e.poly.project(q.x, q.z).s);
  const out = e.hw + (e.sw ? e.sw + 0.55 : 1.2);
  playerReset(c.x - c.dz * out * side, c.z + c.dx * out * side, Math.atan2(q.dz, q.dx), 0);
  P.hand = false;
  P.gear = 'D';
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.parked.length = 0;
  resets.length = 0;
  let t = 0;
  for (; t < 10 && !resets.length; t += DT) {
    driveStep(DT, { gas: true }, null);
    if (resets.length) break;
    P.x = c.x - c.dz * out * side;
    P.z = c.z + c.dx * out * side;
    P.v = 0;
    P.sv = 0;
  }
  assert.equal(resets.length, 1);
  assert.equal(resets[0].reason, 'stuck');
  assert.ok(t > STUCK_SECONDS - 0.2 && t < STUCK_SECONDS + 0.5, `put back after ${t.toFixed(1)} s`);
  const at = locate(P.x, P.z);
  assert.ok(Math.abs(at.d) < at.e.hw);
  assert.equal(P.v, 0);
});

function openCorner() {
  for (const n of MAP.nodeList) {
    if ((n.type !== 'prio' && n.type !== 'rvl') || !n.conns.length || Math.abs(CW.local(n.x, n.z).d - CW.dMedE) < 200)
      continue;
    for (const a of n.arms)
      for (const b of n.arms) {
        if (a === b || a.d.x * b.d.x + a.d.z * b.d.z < -0.2) continue;
        const k = Math.hypot(a.d.x + b.d.x, a.d.z + b.d.z);
        const target = { x: n.x + ((a.d.x + b.d.x) / k) * 22, z: n.z + ((a.d.z + b.d.z) / k) * 22 };
        const at = locate(target.x, target.z);
        if (!at || at.dist - at.e.hw < offRoadMargin(at.e) + 4) continue;
        const toConn = Math.min(...n.conns.map((c) => c.poly.project(target.x, target.z).dist));
        if (toConn < 12) continue;
        return { n, target };
      }
  }
  return null;
}

test('a car that leaves the road at the corner of a junction is caught, keeps the fault and is put back on a lane', () => {
  town(7);
  startSimDrive('exam');
  const corner = openCorner();
  assert.ok(corner, 'a junction with open ground at a corner');
  const { n, target } = corner;
  playerReset(n.x, n.z, Math.atan2(target.z - n.z, target.x - n.x), 8);
  P.hand = false;
  P.gear = 'D';
  updatePlayerNav(P);
  assert.ok(P.jx && P.jx.node === n, 'the car starts inside the junction');
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.parked.length = 0;
  EX.faults.length = 0;
  resets.length = 0;
  for (let t = 0; t < 15 && !resets.length; t += DT) driveStep(DT, {}, null);
  assert.equal(EX.crash, null, 'no crash screen');
  assert.equal(resets.length, 1, 'the car was put back');
  assert.equal(resets[0].reason, 'offroad');
  const left = EX.faults.filter((f) => f.code === 'offroad');
  assert.equal(left.length, 1, 'one "left the road" fault');
  assert.equal(left[0].sev, 3);
  const at = locate(P.x, P.z);
  assert.ok(Math.abs(at.d) < at.e.hw, 'back on the road');
  assert.equal(P.v, 0);
});
