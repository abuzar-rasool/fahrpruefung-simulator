import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { TR, exitFull, mkVeh, mustWait, navInfo, placeOnLane, stepVeh } from '../../js/sim/traffic.js';
import { useCity } from '../helpers/fingerprint.js';
import { EX, fastMerge } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { JAM } from '../../js/sim/jam.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';

const DT = 1 / 60;
let ready = false;
function city() {
  if (ready) return;
  SIM.opt.townStyle = 'auto';
  useCity(1, 'exam');
  ready = true;
}
const connOf = (node, from, to) => MAP.nodes[node].connMap[from].find((c) => c.out.id === to);

test('the A 3 entry ramp is a merge: no fault for coming onto the motorway fast', () => {
  city();
  assert.equal(MAP.edges.q4.kind, 'ramp');
  assert.equal(fastMerge(MAP.nodes.Q2, MAP.edges.q4), true);
});

test('an exit ramp that ends at a give-way sign on a 70 road is no merge', () => {
  city();
  assert.equal(fastMerge(MAP.nodes.Q2107, MAP.edges.q2773), false);
  assert.ok(!MAP.nodes.Q2107.prio.includes('q2773'));
});

test('a car slows down in time for a give-way at the end of a short ramp piece', () => {
  city();
  const c1 = connOf('Q2108', 'q2774', 'q2773');
  const c2 = connOf('Q2107', 'q2773', 'q245');
  assert.ok(c1 && c2, 'ramp conns found');
  const w = mkVeh('car');
  Object.assign(w, { aggr: false, len: 4.5, wid: 1.8, v0f: 1, T: 1.3 });
  placeOnLane(w, c1.in, c1.inIdx, Math.max(0, c1.in.lane[c1.inIdx].len - 60));
  TR.veh = [w];
  TR.player = null;
  try {
    let at = null;
    for (let i = 0; i < 60 * 20 && !at; i++) {
      if (!w.conn && w.e === c1.in) {
        w.next = c1;
        w.after = { e: c1.out, idx: c1.outIdx, c: c2 };
      }
      if (!w.conn && w.e === c2.in) w.next = c2;
      w.v = Math.max(w.v, w.e === c1.in && !w.conn && i < 2 ? 18 : 0);
      navInfo(w);
      stepVeh(w, DT);
      if (w.conn === c2) at = w.v;
    }
    assert.ok(at != null, 'the car never reached the give-way');
    assert.ok(at * 3.6 <= 28, 'reached the give-way at ' + (at * 3.6).toFixed(0) + ' km/h');
  } finally {
    TR.veh = [];
  }
});

test('a car does not drive into a junction when the short piece beyond it ends at a red light and a car is still rolling there', () => {
  city();
  const c = connOf('Q1441', 'q3304', 'q2165');
  assert.ok(c, 'conn found');
  const light = MAP.nodes.Q1440;
  assert.equal(light.type, 'light');
  const phase = (want) => {
    for (let t = 0; t < 200; t += 0.5) {
      const ok = [0, 1, 2, 3, 4].every((k) => (sigState(light, 'q2165', t + k, 'straight') === 'g') === want);
      if (ok) return t;
    }
    throw new Error('no phase found');
  };
  const W = mkVeh('car');
  Object.assign(W, { aggr: false, len: 4.5, wid: 1.8 });
  placeOnLane(W, c.out, c.outIdx, 4);
  W.v = 4;
  TR.veh = [W];
  TR.player = null;
  const me = { len: 4.5, type: 'car', isGhost: true };
  try {
    TR.time = phase(false);
    assert.equal(exitFull(me, c), true, 'the car rolling towards the red light leaves no room');
    assert.equal(
      exitFull({ isPlayer: true, len: 4.5 }, c),
      false,
      'the examiner does not count a car that is still rolling: a learner who enters is not judged on a guess',
    );
    TR.time = phase(true);
    assert.equal(exitFull(me, c), false, 'on green the rolling car drives on');
  } finally {
    TR.veh = [];
    TR.time = 0;
  }
});

test('the demo car indicates, checks the mirror and looks over the shoulder where its lane runs into the next one', () => {
  SIM.opt.townStyle = 'auto';
  JAM.drives = 0;
  useCity(7, 'exam');
  ready = false;
  startSimDrive('demo');
  let signalled = false;
  for (let i = 0; i < 60 * 135 && EX.phase === 'drive' && AP.on; i++) {
    driveStep(DT, {}, null);
    if (TR.player.e && TR.player.e.id === 'q3108' && TR.player.ind === -1 && TR.player.ln === 0) signalled = true;
  }
  assert.ok(EX.t > 130, 'the demo got to Waldstraße');
  assert.ok(signalled, 'indicated left before leaving the ending lane');
  const lane = EX.faults.filter((f) => /^lc/.test(f.code) && f.road === 'q3108');
  assert.deepEqual(
    lane.map((f) => f.code),
    [],
  );
});

test('at a light the demo car gives way to an oncoming left turner whose path crosses its own left turn', () => {
  city();
  const n = MAP.nodes.Q93;
  const mine = connOf('Q93', 'q3233', 'q3103');
  const theirs = connOf('Q93', 'q3312', 'q156');
  assert.ok(n.cr[mine.id + '|' + theirs.id], 'the two left turns cross');
  let green = null;
  for (let t = 0; t < 200 && green == null; t += 0.5)
    if (sigState(n, 'q3233', t, 'left') === 'g' && sigState(n, 'q3312', t, 'left') === 'g') green = t;
  assert.ok(green != null, 'both arms get green together');
  TR.time = green;
  TR.player = null;
  const W = {
    id: 9,
    type: 'car',
    v: 4,
    len: 4.5,
    apNode: n,
    apConn: theirs,
    apDist: 3,
    jn: null,
    conn: null,
    waitT: 0,
  };
  TR.veh = [W];
  const ghost = { id: 1, isGhost: true, type: 'car', v: 3, len: 4.5, waitT: 0, stopped: false, stopT: 0 };
  const ai = { id: 2, type: 'car', v: 3, len: 4.5, waitT: 0, stopped: false, stopT: 0 };
  try {
    assert.equal(mustWait(ghost, n, mine, 2, DT, false), 2, 'the demo waits');
    assert.equal(mustWait(ai, n, mine, 2, DT, false), 0, 'AI traffic keeps its old behaviour');
  } finally {
    TR.veh = [];
    TR.time = 0;
  }
});
