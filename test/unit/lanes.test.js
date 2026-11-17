// Lanes with arrows at traffic lights (Einordnen): the left-turn lane is for turning left only, the other lane for
// straight on and right, and each has its own signal. The examiner judges the lane and the light of the way taken.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState } from '../../js/core/map.js';
import { Poly, bezQ } from '../../js/core/util.js';
import { EX, exStep } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';
import { exam } from '../helpers/game.js';
import { SIM } from '../../js/core/state.js';

// Town 1, Hauptstraße h02 towards the lights K12 (with a left-turn lane): drive up in one lane, then turn or go on.
// Returns the lane and signal faults (this driver does not indicate or look: those faults are not the point here).
function drive(lane, turn, time) {
  exam(1); EX.started = true; TR.veh.length = 0; TR.peds.length = 0;
  const e = MAP.edges.h02, n = e.nb, ln = lane === 'L' ? n.connMap[e.id].find((c) => c.appr).appr : e.lane[0];
  const c = n.connMap[e.id].find((q) => q.turn === turn && !q.bike), out = c.out.lane[c.outIdx], pts = [];
  for (let s = ln.len - 60; s <= ln.len; s += 1) pts.push(ln.at(s));
  for (const q of bezQ(ln.at(ln.len), { x: n.x, z: n.z }, out.at(0), 20)) pts.push(q);
  for (let s = 0; s < 20; s++) pts.push(out.at(s));
  const path = new Poly(pts), q0 = path.at(0); EX.plan = [{ node: n.id, out: c.out.id, said: true }];   // the route goes this way
  playerReset(q0.x, q0.z, Math.atan2(q0.dz, q0.dx), 5); P.hand = false;
  for (let s = 0; s < path.len; s += 5 / 60) { const q = path.at(s); Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 5, sv: 5 }); updatePlayerNav(P); TR.time = time; exStep(1 / 60); }
  return { faults: EX.faults.filter((f) => /^(red|einordnen|solid)$/.test(f.code)).map((f) => f.code), sig: (t) => sigState(n, e.id, time, t) };
}
// a moment in the signal cycle where the light for `go` is green and the one for `stop` is red
function phase(go, stop) {
  const n = MAP.nodes.K12; for (let t = 0; t < 120; t += 0.5) if (sigState(n, 'h02', t, go) === 'g' && sigState(n, 'h02', t, stop) === 'r') return t;
  throw new Error('no such phase');
}

test('turning left from the straight-on lane is a wrong-lane fault', () => {
  exam(1); const t = phase('straight', 'left');
  assert.ok(drive('T', 'left', t).faults.includes('einordnen'));
});

test('turning left from the straight-on lane while the left arrow is red is also running a red light', () => {
  exam(1); const t = phase('straight', 'left'), r = drive('T', 'left', t);
  assert.equal(r.sig('left'), 'r');
  assert.ok(r.faults.includes('red'), 'faults: ' + r.faults);
});

test('going straight on from the left-turn lane while straight on is red is running a red light', () => {
  exam(1); const t = phase('left', 'straight');
  assert.ok(drive('L', 'straight', t).faults.includes('red'));
});

test('the right lane and the right light: no fault', () => {
  exam(1); assert.deepEqual(drive('L', 'left', phase('left', 'straight')).faults, []);
  exam(1); assert.deepEqual(drive('T', 'straight', phase('straight', 'left')).faults, []);
});

test('practice drive: the examiner says once, in good time, to move into the left-turn lane', () => {
  SIM.help = true; const said = [];
  EX.onSay = (de) => said.push(de);
  exam(1); drive('T', 'left', phase('straight', 'left'));
  EX.onSay = null; SIM.help = false;
  assert.equal(said.filter((t) => /ordnen Sie sich links ein/.test(t)).length, 1, 'said: ' + said.join(' | '));
});
