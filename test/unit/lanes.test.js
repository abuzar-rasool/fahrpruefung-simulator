import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState } from '../../js/core/map.js';
import { Poly, bezQ } from '../../js/core/util.js';
import { EX, exStep } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';
import { exam } from '../helpers/game.js';
import { SIM } from '../../js/core/state.js';

function drive(lane, turn, time, from = 60, planned = turn) {
  exam(1);
  EX.started = true;
  TR.veh.length = 0;
  TR.peds.length = 0;
  const e = MAP.edges.h02;
  const n = e.nb;
  const ln = lane === 'L' ? n.connMap[e.id].find((c) => c.appr).appr : e.lane[0];
  const c = n.connMap[e.id].find((q) => q.turn === turn && !q.bike);
  const out = c.out.lane[c.outIdx];
  const pts = [];
  for (let s = ln.len - from; s <= ln.len; s += 1) pts.push(ln.at(s));
  for (const q of bezQ(ln.at(ln.len), { x: n.x, z: n.z }, out.at(0), 20)) pts.push(q);
  for (let s = 0; s < 20; s++) pts.push(out.at(s));
  const path = new Poly(pts);
  const q0 = path.at(0);
  EX.plan = [
    { node: n.id, out: n.connMap[e.id].find((q) => q.turn === planned && !q.bike).out.id, said: true, calledAt: -60 },
  ];
  playerReset(q0.x, q0.z, Math.atan2(q0.dz, q0.dx), 5);
  P.hand = false;
  for (let s = 0; s < path.len; s += 5 / 60) {
    const q = path.at(s);
    Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 5, sv: 5 });
    updatePlayerNav(P);
    TR.time = time;
    exStep(1 / 60);
  }
  return {
    faults: EX.faults.filter((f) => /^(red|einordnen|solid)$/.test(f.code)).map((f) => f.code),
    sig: (t) => sigState(n, e.id, time, t),
  };
}
function phase(go, stop) {
  const n = MAP.nodes.K12;
  for (let t = 0; t < 120; t += 0.5)
    if (sigState(n, 'h02', t, go) === 'g' && sigState(n, 'h02', t, stop) === 'r') return t;
  throw new Error('no such phase');
}

test('turning left from the straight-on lane is a wrong-lane fault', () => {
  exam(1);
  const t = phase('straight', 'left');
  assert.ok(drive('T', 'left', t).faults.includes('einordnen'));
});

test('turning left from the straight-on lane while the left arrow is red is also running a red light', () => {
  exam(1);
  const t = phase('straight', 'left');
  const r = drive('T', 'left', t);
  assert.equal(r.sig('left'), 'r');
  assert.ok(r.faults.includes('red'), 'faults: ' + r.faults);
});

test('going straight on from the left-turn lane while straight on is red is running a red light', () => {
  exam(1);
  const t = phase('left', 'straight');
  assert.ok(drive('L', 'straight', t).faults.includes('red'));
});

test('the right lane and the right light: no fault', () => {
  exam(1);
  assert.deepEqual(drive('L', 'left', phase('left', 'straight')).faults, []);
  exam(1);
  assert.deepEqual(drive('T', 'straight', phase('straight', 'left')).faults, []);
});

test('practice drive: the examiner says once, in good time, to move into the left-turn lane', () => {
  SIM.help = true;
  const said = [];
  EX.onSay = (de) => said.push(de);
  exam(1);
  drive('T', 'left', phase('straight', 'left'));
  EX.onSay = null;
  SIM.help = false;
  assert.equal(said.filter((t) => /ordnen Sie sich links ein/.test(t)).length, 1, 'said: ' + said.join(' | '));
});

test('practice drive, too late to change lanes: the examiner says to stay in the lane and changes the route', () => {
  SIM.help = true;
  const said = [];
  EX.onSay = (de) => said.push(de);
  exam(1);
  const t = phase('straight', 'left');
  const r = drive('T', 'straight', t, 15, 'left');
  EX.onSay = null;
  SIM.help = false;
  assert.ok(
    said.some((s) => /Zu spät zum Einordnen/.test(s)),
    'said: ' + said.join(' | '),
  );
  assert.deepEqual(r.faults, [], 'following the lane after the new instruction is no fault');
  assert.ok(!EX.faults.some((f) => f.code === 'nav'), 'not counted as a wrong turn either');
});

test('a lane line knows its heading and how far it turns between two points, across the ±180° seam', () => {
  const bend = new Poly([
    { x: 0, z: 0 },
    { x: 10, z: 0 },
    { x: 10, z: 10 },
  ]);
  assert.equal(bend.heading(5), 0);
  assert.ok(Math.abs(bend.heading(15) - Math.PI / 2) < 1e-12);
  assert.ok(Math.abs(bend.turn(0, 20) - Math.PI / 2) < 1e-12);
  assert.ok(Math.abs(bend.turn(20, 0) + Math.PI / 2) < 1e-12);
  assert.equal(bend.turn(2, 8), 0);
  assert.equal(bend.turn(-50, 50), bend.turn(0, 20));
  const seam = new Poly([
    { x: 0, z: 0 },
    { x: -10, z: 0.1 },
    { x: -20, z: -0.1 },
  ]);
  assert.ok(Math.abs(seam.turn(5, 15)) < 0.05);
});
