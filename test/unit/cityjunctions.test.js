import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, fastMerge, sigState } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import {
  STOP_ROOM,
  TR,
  exitFull,
  mkVeh,
  mustWait,
  navInfo,
  placeOnLane,
  setPose,
  stepVeh,
  trafficStep,
} from '../../js/sim/traffic.js';
import { useCity } from '../helpers/fingerprint.js';
import { passWithin } from '../helpers/narrow-junctions.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { contactTime } from '../../js/sim/contact.js';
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
  assert.equal(fastMerge(MAP.nodes.Q2112, MAP.edges.q2786), false);
  assert.ok(!MAP.nodes.Q2112.prio.includes('q2786'));
});

test('a car slows down in time for a give-way at the end of a short ramp piece', () => {
  city();
  const c1 = connOf('Q2113', 'q2787', 'q2786');
  const c2 = connOf('Q2112', 'q2786', 'q246');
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
  const c = connOf('Q1442', 'q3321', 'q2171');
  assert.ok(c, 'conn found');
  const light = MAP.nodes.Q1441;
  assert.equal(light.type, 'light');
  const phase = (want) => {
    for (let t = 0; t < 200; t += 0.5) {
      const ok = [0, 1, 2, 3, 4].every((k) => (sigState(light, 'q2171', t + k, 'straight') === 'g') === want);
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
  const soonThere = (seed) => {
    useCity(seed, 'exam');
    return MAP.route.slice(0, 40).some((st) => st.node === 'Q94' && st.out === 'q3124');
  };
  assert.ok([1, 2, 3, 4, 5, 6, 7, 8].some(soonThere), 'a route that soon takes Waldstraße');
  ready = false;
  startSimDrive('demo');
  let signalled = false;
  let there = false;
  const onIt = () => TR.player.e?.id === 'q3124';
  for (let i = 0; i < 60 * 600 && EX.phase === 'drive' && AP.on && (onIt() || !there); i++) {
    driveStep(DT, {}, null);
    if (onIt()) there = true;
    if (onIt() && TR.player.ind === -1 && TR.player.ln === 0) signalled = true;
  }
  assert.ok(there, 'the demo got to Waldstraße');
  assert.ok(signalled, 'indicated left before leaving the ending lane');
  const lane = EX.faults.filter((f) => /^lc/.test(f.code) && f.road === 'q3124');
  assert.deepEqual(
    lane.map((f) => f.code),
    [],
  );
});

test('a car from the right is seen all the way, also in the moment it leaves the junction before', () => {
  city();
  const n = MAP.nodes.Q838;
  const before = Object.values(MAP.nodes).find((o) => o.connMap?.q1347?.some((c) => c.out.id === 'q1338'));
  const from = connOf(before.id, 'q1347', 'q1338');
  const fromRight = mkVeh('car');
  Object.assign(fromRight, { aggr: false, v0f: 1, v: 6 });
  const lane = from.in.lane[from.inIdx];
  placeOnLane(fromRight, from.in, from.inIdx, lane.len - 15);
  fromRight.next = from;
  fromRight.after = { c: connOf('Q838', 'q1338', 'q1339') };
  const kept = { veh: TR.veh, player: TR.player, spawnT: TR.spawnT, bus: TR.bus };
  Object.assign(TR, { veh: [fromRight], player: null, spawnT: 1e9, bus: null });
  const across = connOf('Q838', 'q1337', 'q1335');
  const waiting = { id: 3, type: 'car', v: 0, len: 4.3, waitT: 0, stopped: true, stopT: 1 };
  try {
    let watched = 0;
    for (let i = 0; i < 60 * 20 && fromRight.jn !== n; i++) {
      trafficStep(DT);
      if (fromRight.e !== from.out || fromRight.jn === n) continue;
      watched++;
      assert.equal(mustWait(waiting, n, across, 1, DT, false), 2, `step ${i}: the car from the right is overlooked`);
    }
    assert.ok(watched > 60, 'steps on the street between the junctions: ' + watched);
  } finally {
    Object.assign(TR, kept);
  }
});

test('a fast car on the main road is seen early enough, also across two short street sections', () => {
  city();
  const n = MAP.nodes.Q1851;
  const fast = mkVeh('car');
  Object.assign(fast, { aggr: false, v0f: 1, v: 14 });
  const first = connOf('Q1489', 'q3177', 'q2232');
  const lane = first.in.lane[first.inIdx];
  placeOnLane(fast, first.in, first.inIdx, lane.len - 45);
  fast.next = first;
  fast.after = { e: first.out, idx: first.outIdx, c: connOf('Q1490', 'q2232', 'q2235') };
  const kept = { veh: TR.veh, player: TR.player, spawnT: TR.spawnT, bus: TR.bus };
  Object.assign(TR, { veh: [fast], player: null, spawnT: 1e9, bus: null });
  const waiting = { id: 3, type: 'car', isGhost: true, v: 0, len: 4.3, waitT: 0, stopped: true, stopT: 1 };
  const out = connOf('Q1851', 'q2559', 'q2558');
  try {
    const seen = [];
    for (let i = 0; i < 60 * 20 && fast.jn !== n; i++) {
      trafficStep(DT);
      if (fast.jn !== n) seen.push(mustWait(waiting, n, out, 1, DT, false));
    }
    assert.ok(seen.length > 60 * 5, 'the car needs more than five seconds: ' + seen.length / 60);
    assert.deepEqual(
      seen.flatMap((s, i) => (s === 2 ? [] : [i])),
      [],
      'steps in which the car was overlooked',
    );
  } finally {
    Object.assign(TR, kept);
  }
});

test('where the way straight on swings to the side, everybody slows down for the bend', () => {
  city();
  const swing = connOf('Q94', 'q158', 'q3124');
  assert.equal(swing.turn, 'straight');
  assert.ok(swing.vmax > 4 && swing.vmax < 7, 'speed: ' + swing.vmax);
  assert.equal(connOf('Q1521', 'q3441', 'q2741').vmax < 14, true);
  assert.equal(connOf('Q2563', 'q2741', 'q3137').vmax, Infinity, 'a gentle one needs no limit');
});

test('a car in a junction on a bridge does not touch the car on the ramp below, but the one behind it sees it', () => {
  SIM.opt.townStyle = 'auto';
  useCity(1, 'exam');
  ready = false;
  const over = connOf('Q891', 'q256', 'q1419');
  const ramp = MAP.edges.q1417.lane[0];
  let nearest = null;
  for (let s = 0; s <= over.poly.len; s += 0.5) {
    const at = over.poly.at(s);
    const q = ramp.project(at.x, at.z);
    if (q.s < 200 && (!nearest || q.dist < nearest.dist)) nearest = { s, dist: q.dist, below: q.s };
  }
  const above = mkVeh('car');
  Object.assign(above, { v: 20, e: over.in, idx: over.inIdx, conn: over, poly: over.poly, s: nearest.s });
  setPose(above);
  const p = ramp.at(nearest.below);
  const below = { x: p.x, z: p.z, h: Math.atan2(p.dz, p.dx), v: 7, len: 4.3, wid: 1.8, lv: 0 };
  assert.ok(contactTime({ ...below, lv: above.lv }, above) < Infinity, 'on one level they would touch');
  assert.equal(contactTime(below, above), Infinity, 'one is on the bridge');
  const behind = mkVeh('car');
  placeOnLane(behind, over.in, over.inIdx, over.in.lane[over.inIdx].len - 6);
  Object.assign(behind, { v: 10, next: over });
  const kept = { veh: TR.veh, player: TR.player };
  Object.assign(TR, { veh: [above, behind], player: null });
  try {
    stepVeh(behind, DT);
    assert.equal(behind.lead, above);
  } finally {
    Object.assign(TR, kept);
  }
});

test('a car that brakes for its own give-way line is not forced to brake by the learner far ahead of it', () => {
  city();
  const c = connOf('Q1865', 'q2585', 'q2583');
  const lane = c.in.lane[c.inIdx];
  const learnerAt = (metres) => {
    const own = mkVeh('car');
    Object.assign(own, { aggr: false, v0f: 1, v: 6 });
    placeOnLane(own, c.in, c.inIdx, lane.len - 5);
    own.next = c;
    const p = c.poly.at(Math.min(metres, c.poly.len));
    const learner = {
      isPlayer: true,
      type: 'car',
      x: p.x,
      z: p.z,
      h: Math.atan2(p.dz, p.dx),
      v: 6,
      len: 4.3,
      wid: 1.8,
    };
    const other = mkVeh('car');
    const main = MAP.nodes.Q1865.conns.find((o) => o.in.id === 'q3181' && MAP.nodes.Q1865.cr[c.id + '|' + o.id]);
    placeOnLane(other, main.in, main.inIdx, main.in.lane[main.inIdx].len - 12);
    Object.assign(other, { v: 8, next: main });
    const kept = { veh: TR.veh, player: TR.player, events: TR.events };
    Object.assign(TR, { veh: [own, other], player: learner, events: [] });
    try {
      for (const w of TR.veh) navInfo(w);
      stepVeh(own, DT);
      return { braked: own.acc, waits: own.waiting, forced: TR.events.filter((e) => e.type === 'forcedBrake').length };
    } finally {
      Object.assign(TR, kept);
    }
  };
  const far = learnerAt(12);
  assert.ok(far.waits && far.braked < -4, 'it brakes for the line: ' + JSON.stringify(far));
  assert.equal(far.forced, 0);
});

test('a car in a narrow street brakes as soon as the learner is turning into its way', () => {
  city();
  const turn = MAP.edges.q1348.na.conns
    .concat(MAP.edges.q1348.nb.conns)
    .find((c) => c.in.id === 'q1348' && c.out.id === 'q1347');
  const learner = { isPlayer: true, type: 'car', x: 807.6, z: 1348.2, h: -0.76, len: 4.3, wid: 1.8 };
  Object.assign(learner, { jx: { node: turn.node }, conn: turn, s: turn.poly.project(807.6, 1348.2).s });
  const leadOf = (speed) => {
    const own = mkVeh('car');
    Object.assign(own, { aggr: false, v0f: 1, v: 6.7 });
    const idx = 1 - turn.outIdx;
    placeOnLane(own, turn.out, idx, turn.out.lane[idx].project(815, 1346.3).s);
    const kept = { veh: TR.veh, player: TR.player, events: TR.events };
    Object.assign(TR, { veh: [own], player: { ...learner, v: speed }, events: [] });
    try {
      navInfo(own);
      stepVeh(own, DT);
      return { sees: own.lead === TR.player, acc: own.acc };
    } finally {
      Object.assign(TR, kept);
    }
  };
  const turning = leadOf(1.8);
  assert.ok(turning.sees && turning.acc < -4, JSON.stringify(turning));
  assert.equal(leadOf(0).sees, false, 'a learner who waits there leaves room');
});

test('at a light the demo car gives way to an oncoming left turner whose path crosses its own left turn', () => {
  city();
  const n = MAP.nodes.Q77;
  const mine = connOf('Q77', 'q3116', 'q3139');
  const theirs = connOf('Q77', 'q3377', 'q130');
  assert.ok(n.cr[mine.id + '|' + theirs.id], 'the two left turns cross');
  let green = null;
  for (let t = 0; t < 200 && green == null; t += 0.5)
    if (sigState(n, 'q3116', t, 'left') === 'g' && sigState(n, 'q3377', t, 'left') === 'g') green = t;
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

function atLine(c, n) {
  const q = c.poly.at(0);
  const len = 4.3;
  return {
    isPlayer: true,
    type: 'car',
    len,
    wid: 1.8,
    x: q.x - q.dx * (len / 2),
    z: q.z - q.dz * (len / 2),
    h: Math.atan2(q.dz, q.dx),
    v: 0,
    acc: 0,
    apNode: n,
    apConn: c,
    apDist: 0,
    jn: null,
    conn: null,
    e: c.in,
    waitT: 0,
  };
}
function gapToCar(W, x, z) {
  const rx = x - W.x;
  const rz = z - W.z;
  const a = Math.abs(rx * Math.cos(W.h) + rz * Math.sin(W.h)) - W.len / 2;
  const b = Math.abs(rz * Math.cos(W.h) - rx * Math.sin(W.h)) - W.wid / 2;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0);
}
function sweepsOver(o, W) {
  for (let s = 0; s <= o.poly.len; s += 0.5) {
    const p = o.poly.at(s);
    if (gapToCar(W, p.x, p.z) < STOP_ROOM) return true;
  }
  return false;
}
function stopLineConflicts() {
  const out = [];
  for (const n of Object.values(MAP.nodes)) {
    if (!n.conns || n.type === 'pass' || n.type === 'roundabout') continue;
    for (const c of n.conns) {
      if (c.bike) continue;
      const W = atLine(c, n);
      for (const o of n.conns) if (!o.bike && o.in !== c.in && sweepsOver(o, W)) out.push({ n, c, o, W });
    }
  }
  return out;
}

test('a car turning from another arm waits while the learner stands at a stop line that lies on its path', () => {
  city();
  const pairs = stopLineConflicts();
  assert.ok(pairs.length > 40, 'only ' + pairs.length + ' paths sweep over a stop position');
  assert.ok(
    pairs.some((p) => p.n.id === 'Q1528' && p.c.in.id === 'q2678'),
    'the Rembrücker Straße arm at Q1528 is in the list',
  );
  const ai = () => ({ id: 2, type: 'car', v: 3, len: 4.5, wid: 1.8, waitT: 0, stopped: true, stopT: 1 });
  const drove = [];
  const passed = [];
  try {
    TR.veh = [];
    for (const { n, c, o, W } of pairs) {
      TR.player = null;
      let free = null;
      for (let t = 0; t < 240 && free == null; t += 1) {
        TR.time = t;
        if (mustWait(ai(), n, o, 2, DT, false) === 0) free = t;
      }
      if (free == null) continue;
      TR.player = W;
      TR.time = free;
      if (mustWait(ai(), n, o, 2, DT, false) !== 1) drove.push(o.id + ' over ' + c.id);
      else passed.push(o.id);
    }
  } finally {
    TR.player = null;
    TR.time = 0;
  }
  assert.ok(passed.length > 40, 'only ' + passed.length + ' pairs could be checked');
  assert.deepEqual(drove, []);
});

const ROOM_FOR_BOTH = 0.8;
test('a car does not stop for the learner who rolls to the line in the middle of the own lane, if both have room', () => {
  city();
  const car = () => ({ id: 2, type: 'car', v: 3, len: 4.5, wid: 1.8, waitT: 0, stopped: true, stopT: 1 });
  const stopped = [];
  let checked = 0;
  try {
    TR.veh = [];
    for (const n of Object.values(MAP.nodes)) {
      if (n.type !== 'rvl' && n.type !== 'prio') continue;
      for (const c of n.conns) {
        const lane = c.appr || c.lead || c.in.lane[c.inIdx];
        if (c.bike || lane.len < 12) continue;
        const atTheLine = atLine(c, n);
        const s = lane.len - 6 - atTheLine.len / 2;
        const q = lane.at(s);
        const rolls = { ...atTheLine, x: q.x, z: q.z, h: lane.heading(s), v: 3, apDist: 6 };
        for (const o of n.conns) {
          if (o.bike || o.in === c.in || sweepsOver(o, atTheLine) || sweepsOver(o, rolls)) continue;
          TR.player = null;
          if (mustWait(car(), n, o, 2, DT, false) !== 0) continue;
          checked++;
          TR.player = rolls;
          if (mustWait(car(), n, o, 2, DT, false) === 1 && !passWithin(o, c, ROOM_FOR_BOTH))
            stopped.push(o.id + ' for ' + c.id);
        }
      }
    }
  } finally {
    TR.player = null;
  }
  assert.ok(checked > 500, 'only ' + checked + ' pairs could be checked');
  assert.deepEqual(stopped, []);
});

test('at Q93 a car turning left into q156 waits before its line while a learner stands at the q3319 stop line', () => {
  city();
  const n = MAP.nodes.Q93;
  const pair = stopLineConflicts().find((p) => p.n === n && p.c.id === 'q3319>q3329' && p.o.id === 'q3249>q156');
  assert.ok(pair, 'a path sweeps over the stop position');
  const { o, W } = pair;
  const ai = mkVeh('car');
  Object.assign(ai, { aggr: false, len: 4.5, wid: 1.8, v0f: 1, T: 1.3 });
  let green = null;
  for (let t = 0; t < 240 && green == null; t += 0.5) {
    TR.time = t;
    TR.player = null;
    TR.veh = [];
    if (mustWait({ id: 3, type: 'car', v: 3, len: 4.5, waitT: 0, stopped: true, stopT: 1 }, n, o, 2, DT, false) === 0)
      green = t;
  }
  assert.ok(green != null, 'the turn gets green');
  placeOnLane(ai, o.in, o.inIdx, Math.max(0, o.in.lane[o.inIdx].len - 40));
  TR.veh = [ai];
  TR.player = W;
  let closest = Infinity;
  let entered = false;
  let through = false;
  try {
    for (let i = 0; i < 60 * 40 && !through; i++) {
      TR.time = green;
      if (i === 60 * 20) TR.player = null;
      if (!ai.conn && ai.e === o.in) ai.next = o;
      navInfo(ai);
      stepVeh(ai, DT);
      if (TR.player) closest = Math.min(closest, gapToCar(W, ai.x, ai.z) - ai.wid / 2);
      if (TR.player && ai.conn) entered = true;
      if (ai.e === o.out) through = true;
    }
  } finally {
    TR.veh = [];
    TR.player = null;
    TR.time = 0;
  }
  assert.ok(closest > 0.3, 'came within ' + closest.toFixed(2) + ' m of the learner');
  assert.equal(entered, false, 'waited before its own line instead of standing in front of the learner');
  assert.ok(through, 'drove on once the learner had left');
});

test('straight traffic yields when the adjacent Waldstraße turn pinches into its path on green', () => {
  city();
  const n = MAP.nodes.Q94;
  const through = connOf(n.id, 'q3365', 'q157');
  const left = connOf(n.id, 'q3365', 'q158');
  const right = connOf(n.id, 'q3365', 'q3124');
  const at = left.poly.at(14);
  assert.ok(through.poly.project(at.x, at.z).dist < 1.8);
  const car = Object.assign(mkVeh('car'), { aggr: false, v: 4.5 });
  const learner = { isPlayer: true, jn: n, conn: left, s: 6, v: 2.4, len: 4.3 };
  const saved = { player: TR.player, veh: TR.veh, time: TR.time };
  try {
    TR.veh = [car];
    TR.player = learner;
    TR.time = 0;
    while (TR.time < 120 && sigState(n, through.in.id, TR.time, 'straight') !== 'g') TR.time++;
    assert.ok(TR.time < 120);
    assert.equal(mustWait(car, n, through, 5, DT), 2, 'wait for the turn already in progress');
    assert.equal(mustWait(car, n, right, 5, DT), 0, 'the diverging right turn remains open');
    TR.player = null;
    assert.equal(mustWait(car, n, through, 5, DT), 0, 'proceed once the junction clears');
  } finally {
    Object.assign(TR, saved);
  }
});

test('AI cars keep off a piece that runs through the middle of another junction, and off the piece that only leads there', () => {
  city();
  const inside = MAP.edgeList.filter((e) => e.inJx).map((e) => e.id);
  assert.deepEqual(inside.sort(), ['q3082', 'q3083'], 'the loop of Aschaffenburger Straße across Q119');
  assert.ok(MAP.edges.q3083.noAI && MAP.edges.q3082.noAI);
  assert.ok(!MAP.edges.q3084.noAI && !MAP.edges.q1516.noAI, 'the arms that end at Q119 stay open');
  assert.ok(connOf('Q119', 'q1516', 'q3082'), 'the turn into the loop exists');
  const w = mkVeh('car');
  const picked = new Set();
  for (let k = 0; k < 200; k++) {
    w.after = null;
    placeOnLane(w, MAP.edges.q1516, 0, 0);
    picked.add(w.next.out.id);
  }
  assert.ok(picked.size >= 2, 'cars still turn at Q119');
  assert.ok(!picked.has('q3082'), 'no car turns into the loop');
});

function meetsAtTheMouth(carBefore) {
  const turn = connOf('Q434', 'q695', 'q697');
  const straight = connOf('Q434', 'q697', 'q696');
  const lane = straight.in.lane[straight.inIdx];
  const car = mkVeh('car');
  Object.assign(car, { aggr: false, len: 4.6, wid: 1.85, v0f: 1, T: 1.3 });
  placeOnLane(car, turn.in, turn.inIdx, turn.in.lane[turn.inIdx].len - carBefore);
  Object.assign(car, { next: turn, v: 4 });
  const learner = { ...mkVeh('car'), isPlayer: true, len: 4.4, wid: 1.8, v: 3, e: straight.in, dir: straight.inIdx };
  TR.veh = [car];
  TR.player = learner;
  const seen = { touched: false, turned: false };
  try {
    for (let way = 0; way < lane.len + 40; way += learner.v * DT) {
      const onto = way > lane.len;
      const at = onto ? straight.poly.at(Math.min(straight.poly.len, way - lane.len)) : lane.at(way);
      Object.assign(learner, { x: at.x, z: at.z, h: Math.atan2(at.dz, at.dx), apDist: lane.len - way });
      Object.assign(learner, onto ? { conn: straight, jx: MAP.nodes.Q434 } : {});
      if (way > lane.len + straight.poly.len) TR.player = null;
      if (car.e !== turn.in && !car.conn) seen.turned = true;
      if (seen.turned && !TR.player) break;
      if (!seen.turned) navInfo(car);
      if (!seen.turned) stepVeh(car, DT);
      if (TR.player && contactTime(learner, car, 0) < Infinity) seen.touched = true;
    }
    return seen;
  } finally {
    TR.veh = [];
    TR.player = null;
  }
}

test('a car that turns right into a narrow street waits when its nose would swing into the oncoming learner', () => {
  city();
  for (let before = 0; before <= 14; before += 1)
    assert.deepEqual(meetsAtTheMouth(before), { touched: false, turned: true }, `${before} m before the junction`);
});
