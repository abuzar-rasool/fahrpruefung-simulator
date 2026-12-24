import test from 'node:test';
import assert from 'node:assert/strict';
import { SIM } from '../../js/core/state.js';
import { MAP } from '../../js/core/map.js';
import { ms } from '../../js/core/util.js';
import { AP } from '../../js/sim/autopilot.js';
import { canKeepDriving, driveStep, keepDriving, startSimDrive } from '../../js/sim/drive.js';
import { EX, OBST, exSummary, speedCheck } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { TR } from '../../js/sim/traffic.js';
import { town } from '../helpers/game.js';
import { useRoute } from '../helpers/mock-test.js';
import { demoFrom } from '../helpers/topic-drive.js';

const DT = 1 / 60;
const LONGEST = 45 * 60;
const running = () => EX.phase === 'drive' && !EX.crash;
const codes = () => EX.faults.map(({ code }) => code);

function mockTestUntil(there) {
  MAP.town = null;
  town(7);
  startSimDrive('demo');
  while (running() && !there()) driveStep(DT, {}, null);
  AP.on = false;
  SIM.mode = 'exam';
  assert.ok(running(), 'the drive came to the wanted place');
}
const after = (seconds) => () => EX.t >= seconds;

function speeding(seconds) {
  for (let i = 0; i < seconds / DT && EX.phase === 'drive'; i++) {
    P.v = P.sv = ms(EX.curLim + 15);
    speedCheck(DT, null);
  }
}
const STOPS = {
  speed() {
    speeding(4);
    for (let i = 0; i < 1.8 / DT; i++) driveStep(DT, {}, null);
    assert.equal(EX.phase, 'done');
  },
  crash() {
    OBST.push({ x: P.x, z: P.z, c: Math.cos(P.h), s: Math.sin(P.h), hl: 0.3, hw: 0.3 });
    driveStep(DT, {}, null);
    OBST.pop();
    assert.ok(EX.crash);
  },
};
function driveOn() {
  assert.equal(canKeepDriving(), true);
  keepDriving();
  SIM.mode = 'train';
}
function toTheEnd() {
  demoFrom({ dir: P.dir, s: P.e.lane[P.dir].project(P.x, P.z).s });
  while (running() && AP.on && EX.t < LONGEST) driveStep(DT, {}, null);
  AP.on = false;
}

for (const [kind, code] of [
  ['speed', 'speed3'],
  ['crash', 'wall'],
])
  test(`after a stop by ${kind} the learner reaches the end of the route, and the test stays failed`, () => {
    mockTestUntil(after(600));
    const route = EX.plan.at(-1);
    STOPS[kind]();
    const ended = { t: EX.t, dist: EX.dist };
    driveOn();
    assert.equal(EX.plan.at(-1).node, route.node, 'the same route');
    toTheEnd();
    assert.equal(EX.crash, null);
    assert.equal(EX.phase, 'done');
    assert.equal(EX.plan.length, 0);
    assert.equal(EX.test.summary.verdict, 'fail');
    assert.ok(EX.test.faults.some((f) => f.code === code));
    assert.ok(!codes().includes(code), 'the practice part has its own mistakes');
    const practice = exSummary();
    assert.ok(Math.abs(practice.time - (EX.t - ended.t)) < 0.1 && practice.dist > 500);
    assert.ok(Math.abs(practice.dist - (EX.dist - ended.dist)) < 0.1);
    assert.equal(canKeepDriving(), false);
  });

test('the examiner tells about speed in the rest of the drive, but does not stop it again', () => {
  mockTestUntil(after(600));
  STOPS.speed();
  driveOn();
  speeding(8);
  assert.equal(EX.phase, 'drive');
  assert.deepEqual(
    codes().filter((code) => /^speed/.test(code)),
    ['speed3'],
  );
});

for (const [name, there] of [
  ['in a junction', () => EX.t > 60 && P.jx && EX.plan.length],
  ['on a country road', () => P.e?.limit >= 70 && P.v > 15 && !P.jx],
  ['on the way to a priority road', () => EX.t > 60 && EX.prioArm && P.apDist < 12 && !P.jx],
  ['in the middle of a task', () => EX.task?.type === 'gb' && EX.task.st === 2],
])
  test(`after a crash ${name} the car stands on its lane, with free road, where the examiner goes on`, () => {
    mockTestUntil(there);
    const [next] = EX.plan;
    const at = { x: P.x, z: P.z };
    STOPS.crash();
    driveOn();
    assert.equal(P.v, 0);
    assert.equal(P.jx, null);
    assert.ok(P.e.lane[P.dir].project(P.x, P.z).dist < 0.5);
    assert.equal(P.apNode.id, next.node);
    assert.ok(P.apDist > 0, 'before the line');
    assert.ok(Math.hypot(P.x - at.x, P.z - at.z) < 60);
    assert.ok(TR.veh.every((v) => Math.hypot(v.x - P.x, v.z - P.z) >= 40));
    for (let i = 0; i < 20 / DT; i++) driveStep(DT, {}, null);
    assert.equal(EX.crash, null, 'nobody drives into the standing car');
    assert.deepEqual(exSummary().severe, 0);
  });

test('the car does not start again in front of something that stands on its lane', () => {
  mockTestUntil(() => EX.t > 60 && !P.jx && P.loc && P.e.lane[P.dir].project(P.x, P.z).s > 40);
  const lane = P.e.lane[P.dir];
  const { s } = lane.project(P.x, P.z);
  STOPS.crash();
  const q = lane.at(s + 6);
  const block = { x: q.x, z: q.z, c: q.dx, s: q.dz, hl: 1, hw: 1 };
  OBST.push(block);
  driveOn();
  OBST.pop();
  assert.ok(Math.hypot(P.x - q.x, P.z - q.z) > 10);
});

test('the car does not start again on a piece of road between two junctions that is too short for it', () => {
  useRoute({ id: 'frankfurt' }, 3);
  const short = MAP.route
    .map(({ out }) => MAP.edges[out])
    .find((e) => e?.oneway && !e.ramp && e.lane[0].len < 10 && e.na.connMap);
  assert.ok(short, 'the route has such a piece');
  SIM.mode = 'exam';
  startSimDrive('exam');
  EX.stopped = { code: 'crash', crash: true, place: { edgeId: short.id, dir: 0, s: 2, hold: true } };
  driveOn();
  assert.notEqual(P.e, short);
  assert.ok(P.e.lane[P.dir].len > 15);
  assert.ok(P.apDist > 4);
});

test('nothing is left to drive after the last task of the route', () => {
  mockTestUntil(() => EX.task?.type === 'park');
  STOPS.crash();
  assert.equal(canKeepDriving(), false);
});
