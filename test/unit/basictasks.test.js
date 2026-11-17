// Grundfahraufgaben at a junction (js/sim/basictasks.js): turning round (Umkehren) and reversing round a corner to the
// right, how an exam picks its basic tasks (FeV Anlage 7), and how the examiner judges each way of doing them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, cornerSites, pickBasicTasks } from '../../js/core/map.js';
import { Poly, wrapPi } from '../../js/core/util.js';
import { TR, mustWait, updatePlayerNav } from '../../js/sim/traffic.js';
import { EX, exInit, exLook, exStep } from '../../js/sim/examiner.js';
import { CAR, P, playerReset } from '../../js/sim/player.js';
import { reverseSteer, siteInfo, startCornerTask } from '../../js/sim/basictasks.js';
import { town } from '../helpers/game.js';

const DT = 1 / 60;

test('every exam has three basic tasks as in FeV Anlage 7: one reversing task at the end, two on the way', () => {
  for (let seed = 1; seed <= 12; seed++) {
    town(seed);
    const tasks = MAP.route.filter((s) => s.task).map((s) => s.task), last = tasks[tasks.length - 1];
    assert.ok(last === 'last' || last === 'rev', `seed ${seed}: the drive ends with ${last}`);
    assert.equal(tasks.length, 3, `seed ${seed}: tasks ${tasks}`);
    assert.ok(tasks.includes('gb') && tasks.includes('turn'), `seed ${seed}: tasks ${tasks}`);
    // after turning round the route goes back the way it came: the next step leaves the junction on the same street
    const k = MAP.route.findIndex((s) => s.task === 'turn'), st = MAP.route[k], back = MAP.route[k + 1];
    assert.ok(st.site && back.back && back.out === st.out && back.node === st.site.node, `seed ${seed}: no way back after turning round`);
  }
});

test('the task choice follows the rules: without a suitable junction the drive ends with parallel parking', () => {
  const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
  assert.deepEqual(pickBasicTasks(seq(0.1), []), { mid: ['gb'], last: 'park' });
  assert.equal(pickBasicTasks(seq(0.2, 0.9), [{}, {}]).last, 'rev');
  assert.equal(pickBasicTasks(seq(0.7, 0.9), [{}]).last, 'park');
  // one junction only: it is used for reversing round the corner, so turning round is not offered as well
  assert.deepEqual(pickBasicTasks(seq(0.2, 0.9), [{}]).mid, ['gb']);
});

// A site in town 7 with the car on A, 35 m before the junction, the task started and no other traffic
function atSite(type, seed = 7) {
  town(seed);
  const q = cornerSites()[0], I = siteInfo(q), ln = I.A.lane[I.ai], p = ln.at(ln.len - 35);
  playerReset(p.x, p.z, Math.atan2(p.dz, p.dx), 5); P.gear = 'D'; P.hand = false;
  TR.veh.length = 0; TR.peds.length = 0; TR.parked.length = 0; TR.player = P;
  exInit('exam', P); EX.started = true; EX.plan = type === 'turn' ? [{ node: q.node, out: q.A, back: true }] : [];
  updatePlayerNav(P); P.navEv.length = 0;
  startCornerTask(type, q);
  return { q, I };
}
// Moves the car kinematically about its rear axle: speed v (negative: reversing), front-wheel angle d
function move(v, d) {
  const rx = P.x - Math.cos(P.h) * CAR.cRear, rz = P.z - Math.sin(P.h) * CAR.cRear;
  P.h = wrapPi(P.h + v / CAR.L * Math.tan(d) * DT);
  P.x = rx + Math.cos(P.h) * v * DT + Math.cos(P.h) * CAR.cRear; P.z = rz + Math.sin(P.h) * v * DT + Math.sin(P.h) * CAR.cRear;
  P.v = Math.abs(v); P.sv = v; P.gear = v < 0 ? 'R' : P.gear === 'R' && v > 0 ? 'D' : P.gear;
  updatePlayerNav(P); exStep(DT);
}
// Drives forwards along a path (pure pursuit) until `until()` or the end of the path
function follow(path, v, until = () => false) {
  for (let i = 0; i < 60 * 60 && !until(); i++) {
    const rx = P.x - Math.cos(P.h) * CAR.cRear, rz = P.z - Math.sin(P.h) * CAR.cRear, pr = path.project(rx, rz);
    if (pr.s >= path.len - 0.3) return;
    const q = path.at(pr.s + 3), a = wrapPi(Math.atan2(q.z - rz, q.x - rx) - P.h);
    move(v, Math.atan(2 * CAR.L * Math.sin(a) / Math.hypot(q.x - rx, q.z - rz)));
  }
}
const wait = (sec, then) => { for (let i = 0; i < sec * 60; i++) { if (then) then(); move(0, 0); } };
// Past the side street to the stop point on B, then (looking round first unless told not to) reverse into S
function reverseIn(I, { look = true } = {}) {
  const A = I.A.lane[I.ai], pts = [];
  for (let s = A.len - 36; s <= A.len; s += 1) pts.push(A.at(s));
  for (let s = 0; s <= I.approach.poly.len; s += 0.5) pts.push(I.approach.poly.at(s));
  for (let s = 0; s <= I.stopS + 3; s += 1) pts.push(I.B.lane[I.iB].at(s));
  follow(new Poly(pts), 4, () => P.e === I.B && I.B.lane[I.iB].project(P.x, P.z).s >= I.stopS);
  wait(1, look ? () => { exLook('mirror'); exLook('shR'); exLook('shL'); } : null);
  for (let i = 0; i < 60 * 90; i++) {
    const r = reverseSteer(I.rev, P.x, P.z, P.h, CAR.L, CAR.cRear);
    if (I.rev.project(P.x, P.z).s >= I.sEnd) break;
    move(-0.8, Math.max(-CAR.maxSteer, Math.min(CAR.maxSteer, r.d)));
  }
}
const faults = () => EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev);
const notes = () => EX.faults.filter((f) => f.sev === 0).map((f) => f.code);

test('reversing round a corner, done properly: close to the kerb and parallel, praised, and the drive ends', () => {
  const { I } = atSite('rev');
  reverseIn(I); P.hand = true; wait(2.5);
  assert.deepEqual(faults(), []);
  assert.ok(notes().includes('revok'), 'no praise: ' + notes());
  assert.equal(EX.phase, 'done');
  assert.equal(I.S.noAI, false, 'the side street must be open to traffic again');
});

test('reversing round a corner without looking round first is a fault', () => {
  const { I } = atSite('rev');
  EX.look = { mirror: -99, shL: -99, shR: -99 };
  reverseIn(I, { look: false }); P.hand = true; wait(2.5);
  assert.ok(faults().includes('revLook1'), 'faults: ' + faults());
});

test('reversing round a corner: driving into the side street forwards does not pass the task', () => {
  const { I } = atSite('rev'), A = I.A.lane[I.ai], right = (I.n.connMap[I.A.id] || []).find((c) => !c.bike && c.out === I.S), pts = [];
  for (let s = A.len - 36; s <= A.len; s += 1) pts.push(A.at(s));
  for (let s = 0; s <= right.poly.len; s += 0.5) pts.push(right.poly.at(s));
  for (let s = 0; s <= 12; s += 1) pts.push(I.S.lane[1 - I.iS].at(s));
  follow(new Poly(pts), 4); P.hand = true; wait(8);
  assert.ok(faults().includes('revBad2'), 'faults: ' + faults());
  assert.equal(EX.phase, 'done');
});

test('turning round the best way (reverse into the side street on the right, drive out to the left) is praised', () => {
  const { I } = atSite('turn');
  reverseIn(I); wait(1.5);
  const S = I.S.lane[I.iS], pts = [];
  for (let s = S.project(P.x, P.z).s; s <= S.len; s += 1) pts.push(S.at(s));
  for (let s = 0; s <= I.outA.poly.len; s += 0.5) pts.push(I.outA.poly.at(s));
  for (let s = 0; s <= 25; s += 1) pts.push(I.A.lane[1 - I.ai].at(s));
  follow(new Poly(pts), 3, () => !EX.task);
  assert.equal(EX.task, null, 'the task did not finish');
  assert.deepEqual(faults(), []);
  assert.ok(notes().includes('umkehrok'), 'notes: ' + notes());
  assert.equal(EX.plan.length, 0, 'the step back along the street must be done');
});

test('turning round on the road itself is allowed, with a note that a side street is better', () => {
  const { I } = atSite('turn');
  // a turn in three moves on A: forwards on full left lock, back on full right lock, forwards on full left lock
  for (let i = 0; i < 60 * 3.2; i++) move(1.2, -CAR.maxSteer);
  wait(0.5, () => { exLook('shR'); exLook('shL'); });
  for (let i = 0; i < 60 * 3; i++) move(-1, CAR.maxSteer);
  wait(0.5);
  for (let i = 0; i < 60 * 6 && EX.task; i++) move(2, -CAR.maxSteer * (Math.abs(wrapPi(P.h - Math.atan2(I.A.lane[1 - I.ai].at(5).dz, I.A.lane[1 - I.ai].at(5).dx))) > 0.1 ? 1 : 0));
  assert.equal(EX.task, null, 'the task did not finish: car on ' + (P.e && P.e.id));
  assert.ok(notes().includes('turnHint'), 'notes: ' + notes());
  assert.ok(!faults().some((f) => /^turn/.test(f)), 'faults: ' + faults());
});

test('driving away instead of turning round: task not done (serious), and the examiner finds a new way', () => {
  const { I } = atSite('turn');
  const B = I.B.lane[I.iB], pts = [], A = I.A.lane[I.ai];
  for (let s = A.len - 36; s <= A.len; s += 1) pts.push(A.at(s));
  for (let s = 0; s <= I.approach.poly.len; s += 0.5) pts.push(I.approach.poly.at(s));
  for (let s = 0; s <= B.len; s += 1) pts.push(B.at(s));
  follow(new Poly(pts), 8, () => !EX.task);
  assert.ok(faults().includes('turnBad2'), 'faults: ' + faults());
  assert.equal(EX.phase, 'drive');
});

test('while the car reverses at the junction, other traffic waits at the line; afterwards it does not', () => {
  const { I } = atSite('rev');
  const other = I.n.arms.find((a) => a.e !== I.S && a.canIn), c = (I.n.connMap[other.e.id] || []).find((x) => !x.bike);
  const car = { id: 1, type: 'car', v: 3, stopped: false, stopT: 0, waitT: 0, len: 4.3 };
  reverseIn(I);
  move(-0.5, 0);   // still reversing
  assert.equal(mustWait(car, I.n, c, 10, DT), 1);
  P.hand = true; wait(2.5);
  assert.equal(TR.hold, null);
});
