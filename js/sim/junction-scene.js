import { MAP, limitNow, sigState } from '../core/map.js';
import { SIM } from '../core/state.js';
import { clamp, hyp, ms, rand } from '../core/util.js';
import { EX, exFault } from './examiner.js';
import { connFrom, crossingPeds, fromLeft, fromRight, opposite, otherArms } from './situations.js';
import { roomToCross, stoppingRoom } from './street-events.js';
import { TR, crossingPedStep, endNode, laneOf, mkPed, mkVeh, placeOnLane, setPose } from './traffic.js';

const LEARNER = { accel: 1.7, brake: 1.8, cruise: 0.85, yield: 6.5, turn: 6.5, start: 1.2, horizon: 60 };
const LOCK = { eta: 3.2, travel: 2.8 };
const BIKE = { pace: 5, slow: 3.2, fast: 6.4, near: 30, back: 62 };
const CAR = { pace: 9.5, slow: 5, near: 45, back: 95 };
const EVADE = { brake: 4.4, learner: 5, spare: 0.5, before: 0.6, after: 0.4 };
const SECOND = { bike: 14, car: 18 };
const LANE_START = 3;
const QUEUE_GAP = 8;
const LEAD = {
  ahead: 15,
  gap: 2,
  least: 12,
  pull: 0.35,
  brakeAt: 16,
  brakeFor: 1.7,
  atLight: 0.9,
  firm: 6,
  speed: 5.5,
  near: 40,
};
const SIGNAL = { rest: 4, last: 0.4, release: 5, near: 14, late: 5, quicker: 2 };
const STROLL = { before: 12, back: 1, pace: 1.4, hurry: 2.6, spare: 6, stop: 2.4, clear: 9 };
const CROSS = { walk: 5.6, pace: 1.35, hurry: 2.4, ahead: 2.4, look: 2.2, side: 0.5 };
const MET = { ahead: 40, seconds: 6, waiting: 9 };
const LEAVE = 1.6;
const FORCED = -3.5;

const FAULTS = {
  crossingBike: ['row', 'rowH'],
  crossingLight: ['row', 'rowH', 'lookout'],
  crossing: ['row', 'rowH'],
  turningBike: ['row', 'rowH'],
  turningFoot: ['pedturn', 'pednear'],
  turning: ['row', 'rowH', 'pedturn', 'pednear'],
  following: ['followQ', 'followH'],
  pedestrian: ['pednear', 'pedturn'],
};
const CRASHES = ['crash', 'pedhit'];

export const SCENE = { now: null };

const isBike = (hint) => /Bike$/.test(hint);
const range = (a, b) => a.node.cr[a.id + '|' + b.id];

function freeLane(e, idx, s0, s1) {
  TR.veh = TR.veh.filter((w) => w.situation || w.conn || w.e !== e || w.idx !== idx || w.s < s0 || w.s > s1);
}

function clearNode(n) {
  TR.veh = TR.veh.filter((w) => !w.conn || w.conn.node !== n);
}

function upstream(e, idx, metres, len) {
  const chain = [];
  while (len < metres) {
    const start = idx === 0 ? e.na : e.nb;
    if (start.type !== 'pass') break;
    const c = start.conns.find((q) => !q.bike && !q.closed && q.out === e && q.outIdx === idx && !q.in.noAI);
    if (!c) break;
    chain.unshift(c);
    e = c.in;
    idx = c.inIdx;
    len += c.poly.len + e.lane[idx].len;
  }
  return { e, idx, chain, len };
}

function approach(type, arm, conn, back) {
  const v = mkVeh(type);
  Object.assign(v, { aggr: false, situation: true, path: conn, ...(type === 'bike' ? { vb: 0 } : { v0f: 0 }) });
  if (type === 'bike' && !conn.bike) Object.assign(v, { carLane: true, lo: -0.55 });
  const last = type === 'bike' ? laneOf(v, arm.e, conn.inIdx) : conn.appr || conn.lead || arm.e.lane[conn.inIdx];
  const from =
    type === 'bike'
      ? { e: arm.e, idx: conn.inIdx, chain: [], len: last.len }
      : upstream(arm.e, conn.inIdx, back, last.len);
  const s = Math.max(LANE_START, from.len - back);
  freeLane(arm.e, conn.inIdx, from.chain.length ? 0 : s - 12, 1e9);
  if (from.chain.length) freeLane(from.e, from.idx, s - 12, 1e9);
  placeOnLane(v, from.e, from.idx, s);
  if (from.chain.length) {
    v.next = from.chain[0];
    v.poly = laneOf(v, from.e, from.idx);
    v.after = { e: v.next.out, idx: v.next.outIdx, c: from.chain[1] || conn };
    v.ahead = from.chain[1] ? null : conn.appr || conn.lead || null;
    v.aheadFor = v.next;
  } else {
    v.next = conn;
    v.poly = last;
  }
  setPose(v);
  TR.veh.push(v);
  return v;
}

function leftOver(v) {
  const c = v.path;
  const front = v.s + v.len / 2;
  if (v.conn === c) return -front;
  if (v.lastConn === c) return -c.poly.len - front;
  if (!v.conn && v.next === c) return v.poly.len - front;
  const after = v.conn || v.next;
  if (!after) return -1e9;
  const lane = c.appr || c.lead || c.in.lane[c.inIdx];
  return (v.conn ? 0 : after.poly.len) + v.poly.len - front + lane.len;
}

function crossingArm(S, side) {
  const from = side === 'left' ? fromLeft : side === 'right' ? fromRight : opposite;
  for (const arm of otherArms(S.node, S.arm)) {
    if (!from(S.arm, arm)) continue;
    const bikeConn = isBike(S.hint) && S.node.bconnMap[arm.e.id];
    const conns = [bikeConn, ...['straight', 'left', 'right'].map((t) => connFrom(S.node, arm, t))];
    const conn = conns.find((c) => c && range(S.conn, c));
    if (conn) return { arm, conn };
  }
  return null;
}

function meetVehicles(S, type, arm, conn) {
  const { pace, near, back: far } = type === 'bike' ? BIKE : CAR;
  S.mine = range(conn, S.conn)[0];
  S.theirs = range(S.conn, conn)[0];
  const back = clamp((arrival(S, S.mine, false) - 1.5) * pace - S.theirs, near, far);
  const first = approach(type, arm, conn, back);
  const least = LANE_START + QUEUE_GAP * S.more;
  if (first.s < least) {
    first.s = Math.min(least, first.poly.len - QUEUE_GAP);
    setPose(first);
  }
  const gap = Math.min(SECOND[type], (first.s - LANE_START) / S.more);
  const others = [];
  for (let k = 1; k <= S.more; k++) {
    const next = Object.assign(approach(type, arm, conn, back), { s: first.s - gap * k, behind: first });
    setPose(next);
    others.push(next);
  }
  S.actors = [first, ...others];
}

function stageBeside(S) {
  const e = S.conn.in;
  const conn = S.node.bconnMap[e.id] || connFrom(S.node, S.arm, 'straight');
  if (!conn || !range(S.conn, conn)) return;
  const P = EX.P;
  const bike = approach('bike', S.arm, conn, 40);
  const lane = bike.poly;
  bike.s = clamp(lane.project(P.x, P.z).s + 34, 3, lane.len - 25);
  setPose(bike);
  S.mine = range(conn, S.conn)[0];
  S.theirs = range(S.conn, conn)[0];
  S.actors = [bike];
}

function stageAhead(S) {
  const P = EX.P;
  const v = mkVeh('car');
  const e = P.e;
  const idx = P.dir;
  const conn = e === S.conn.in ? S.conn : endNode(e, idx).connMap[e.id]?.find((c) => c.out === S.conn.in);
  if (!conn) return;
  const lane = conn.appr || conn.lead || e.lane[idx];
  const s = lane.project(P.x, P.z).s + LEAD.ahead;
  freeLane(e, idx, s - LEAD.ahead - 2, 1e9);
  if (e !== S.conn.in) freeLane(S.conn.in, S.conn.inIdx, 0, 1e9);
  Object.assign(v, { aggr: false, situation: true, v0f: 0, path: S.conn });
  placeOnLane(v, e, idx, s);
  v.next = conn;
  v.poly = lane;
  v.after = conn === S.conn ? null : { e: S.conn.in, idx: S.conn.inIdx, c: S.conn };
  if (v.after) Object.assign(v, { ahead: S.conn.appr || S.conn.lead || null, aheadFor: conn });
  setPose(v);
  TR.veh.push(v);
  S.actors = [v];
}

function stageStroller(S, side) {
  const { in: e, inIdx } = S.conn;
  const along = e.poly.at(inIdx === 0 ? e.len - e.trimB - STROLL.before : e.trimA + STROLL.before);
  const way = inIdx === 0 ? 1 : -1;
  const sd = side === 'right' ? 1 : -1;
  const rx = -along.dz * way * sd;
  const rz = along.dx * way * sd;
  const back = e.hw + STROLL.back;
  const p = mkPed(along.x + rx * back, along.z + rz * back);
  const lane = S.conn.appr || S.conn.lead || e.lane[inIdx];
  const q = lane.project(along.x, along.z);
  const at = lane.at(q.s);
  Object.assign(p, {
    act: strollStep,
    heightEdge: e,
    e,
    cx: along.x,
    cz: along.z,
    dirX: -rx,
    dirZ: -rz,
    h: Math.atan2(-rz, -rx),
    state: 'kerb',
    toPath: back - ((at.x - along.x) * rx + (at.z - along.z) * rz),
    walked: 0,
  });
  TR.parked = TR.parked.filter((c) => hyp(c.x - p.x, c.z - p.z) > STROLL.clear);
  TR.peds.push(p);
  S.line = STROLL.before;
  S.person = p;
}

function strollStep(p, dt) {
  const P = TR.player;
  const wet = !!SIM.env?.wet;
  const half = P.wid / 2;
  const room = (p.cx - P.x) * Math.cos(P.h) + (p.cz - P.z) * Math.sin(P.h) - P.len / 2;
  const before = p.toPath - p.walked - half;
  if (p.state === 'kerb') {
    p.v = 0;
    const due = Math.max(stoppingRoom(P.v, wet) + STROLL.spare, P.v * (before / STROLL.pace + 0.4) + 4);
    const near = room > 0 && room < due && (P.v > 2 || room < 25);
    if (near && [P, ...TR.veh.filter((w) => (w.conn?.out || w.e) === p.e)].every((w) => roomToCross(w, p, wet)))
      p.state = 'cross';
    return;
  }
  const inPath = before < 0.3 && p.walked < p.toPath + half + 0.6;
  const givesWay = P.acc < -1.5 && room > (P.v * P.v) / (-2 * P.acc) + 1;
  const soon = room > -P.len && P.v > 3 && room < P.v * STROLL.stop + 2 && !givesWay;
  p.v = STROLL.pace;
  if (soon && inPath) p.v = STROLL.hurry;
  else if (soon && before >= 0.3 && before < 2) p.v = 0;
  p.walked += p.v * dt;
  p.onRoad = p.state === 'cross' && p.walked > STROLL.back - 0.3 && p.walked < 2 * p.e.hw + STROLL.back + 0.3;
  if (p.walked > 2 * p.e.hw + STROLL.back + 0.3) p.state = 'leave';
  if (p.walked > 2 * p.e.hw + STROLL.back + 7) p.dead = true;
}

export function strollerRoom(poly, s, len) {
  const p = SCENE.now?.person;
  if (!p || p.dead || p.state !== 'cross' || p.walked > p.toPath + 1.6) return null;
  const q = poly.project(p.cx, p.cz);
  return q.dist < p.e.hw + 1 ? q.s - s - len / 2 : null;
}

function carKeepsComing(p) {
  const P = TR.player;
  const dx = p.meet.x - P.x;
  const dz = p.meet.z - P.z;
  const room = hyp(dx, dz) - P.len / 2;
  const ahead = dx * Math.cos(P.h) + dz * Math.sin(P.h) > -1;
  const stops = P.acc < -1 && room > (P.v * P.v) / (-2 * P.acc) + 1;
  return ahead && P.v > 1.5 && room < P.v * CROSS.look && !stops;
}

function crossWithCare(p, dt) {
  const walks = p.state === 'cross';
  crossingPedStep(p, dt);
  if (!walks || !carKeepsComing(p)) return;
  const toLane = (p.meet.x - p.x) * p.dirX + (p.meet.z - p.z) * p.dirZ - TR.player.wid / 2 - CROSS.side;
  if (toLane > 0 && toLane < CROSS.side) p.v = 0;
  else if (toLane <= 0) p.v = CROSS.hurry;
}

function walkingTime(p) {
  const metres = (p.meet.x - p.x) * p.dirX + (p.meet.z - p.z) * p.dirZ;
  const toKerb = hyp(p.x - p.cx, p.z - p.cz) - p.e.hw;
  return Math.max(metres / CROSS.pace, toKerb / CROSS.pace + CROSS.ahead);
}

function stageCrossing(S) {
  S.crossers = crossingPeds(S.conn, 0, 2 + S.more);
  const lane = S.conn.out.lane[S.conn.outIdx];
  for (const p of S.crossers) {
    Object.assign(p, { delay: 1e9, act: crossWithCare, trusts: true, meet: lane.at(lane.project(p.cx, p.cz).s) });
    p.need = walkingTime(p);
  }
  S.walkAt = Math.max(CROSS.walk, ...S.crossers.map((p) => p.need));
  S.mine = S.conn.poly.len + 2.5;
}

const SIGNAL_PLANS = {
  opens: (at) => at(SIGNAL.rest) === 'g' && !/^[gy]$/.test(at(0)) && !/^[gy]$/.test(at(SIGNAL.rest - 0.4)),
  closes: (at) => at(0) === 'g' && at(SIGNAL.last) === 'g' && at(SIGNAL.last + 0.3) === 'y',
};

function holdSignal(S, plan) {
  const nodes = S.nodes.map((id) => MAP.nodes[id]).filter((n) => n.type === 'light');
  const kept = nodes.map((n) => [n, n.sigOff]);
  const shift = (by) => nodes.forEach((n) => (n.sigOff = (n.sigOff || 0) + by));
  for (let k = 0; k < 480 && !SIGNAL_PLANS[plan]((t) => ownSignal(S, t)); k++) shift(0.25);
  S.signal = { plan, shift, held: true, restore: () => kept.forEach(([n, off]) => (n.sigOff = off)) };
}

const ownSignal = (S, t = 0) =>
  S.node.type === 'light' ? sigState(S.node, S.conn.in.id, TR.time + t, S.conn.sigTurn || S.conn.turn) : 'g';

const ownSignalOf = (S, { path }) =>
  S.node.type === 'light' ? sigState(S.node, path.in.id, TR.time, path.sigTurn || path.turn) : 'g';

function toLine(S) {
  const P = EX.P;
  if (S.left) return -1e9;
  if (P.jx?.node === S.node) return -(P.s || 0) - P.len / 2;
  if (P.apNode === S.node) return P.apDist;
  if (!P.apNode || !S.before.includes(P.apNode.id)) return 1e9;
  return P.apDist + S.conn.in.lane[S.conn.inIdx].len + 6;
}

const brakingSpeed = (end, room) => Math.sqrt(end * end + 2 * LEARNER.brake * Math.max(0, room));

function arrival(S, beyond, signals = true) {
  const P = EX.P;
  const line = toLine(S);
  const goal = line + beyond;
  if (goal <= 0) return 0;
  const limit = ms(limitNow(P.e || S.conn.in, SIM.env));
  const cruise = S.cruise || limit * LEARNER.cruise;
  const usual = S.conn.turn !== 'straight' ? clamp(S.conn.vmax, 4, LEARNER.turn) : S.gives ? LEARNER.yield : cruise;
  const pushes = line > 0 && P.v > usual && P.v > brakingSpeed(usual, line) + 0.6 && (P.acc || 0) > -0.8;
  const slow = pushes ? P.v : usual;
  let left = goal;
  let v = P.v;
  let t = v < 0.3 && line > 1.5 ? LEARNER.start : 0;
  let waited = line <= 0;
  while (left > 0 && t < LEARNER.horizon) {
    const room = left - beyond;
    if (!waited && room <= 0.5) {
      waited = true;
      while (signals && ownSignal(S, t) !== 'g' && t < LEARNER.horizon) {
        t += 0.25;
        v = 0;
      }
      if (!v) t += LEARNER.start;
    }
    v = Math.min(v + LEARNER.accel * 0.2, cruise);
    v = Math.min(v, brakingSpeed(slow, room));
    left -= Math.max(v, 0.5) * 0.2;
    t += 0.2;
  }
  return t;
}

function noteCruise(S, dt) {
  const P = EX.P;
  S.steady = P.v > 4 && Math.abs(P.acc || 0) < 0.4 ? (S.steady || 0) + dt : 0;
  if (S.steady > 1.5) S.cruise = P.v;
}

function travel(v, metres, pace) {
  if (metres <= 0) return 0;
  const speedUp = Math.max(0, pace - v.v) / 1.5;
  return metres / pace + speedUp * 0.5;
}

function driveOther(S, v, eta) {
  const bike = v.type === 'bike';
  const metres = leftOver(v) + S.theirs;
  const limit = ms(limitNow(v.conn?.in || v.e, SIM.env));
  const usual = bike ? BIKE.pace : limit * 0.85;
  const set = (speed) => (bike ? (v.vb = speed) : (v.v0f = speed / limit));
  if (v.locked) return;
  v.sitT = TR.time;
  if (!v.released) {
    if (eta + S.late > travel(v, metres, usual)) return;
    if (S.runs && ownSignal(S) === 'g' && ownSignal(S, -SIGNAL.late) === 'g') return;
    v.released = true;
  }
  const wanted = metres / Math.max(0.5, eta + S.late);
  set(clamp(wanted, bike ? BIKE.slow : CAR.slow, bike ? BIKE.fast : limit));
  if (eta < LOCK.eta || travel(v, metres, usual) < LOCK.travel) {
    v.locked = true;
    set(clamp(wanted, bike ? 4 : limit * 0.55, bike ? BIKE.fast : limit));
  }
}

function cutOff(S, v) {
  const P = EX.P;
  const rest = leftOver(v) + S.theirs;
  const zone = range(S.conn, v.path)[1] - S.theirs + v.len;
  const mine = range(v.path, S.conn)[1] - S.mine + P.len;
  const room = toLine(S) + S.mine;
  if (rest <= 0 || room < -mine || P.v < 1.5) return false;
  if (room > (P.v * P.v) / (2 * EVADE.learner) + EVADE.spare) return false;
  if (rest < (v.v * v.v) / (2 * EVADE.brake)) return false;
  const pace = Math.max(v.v, 2);
  const late = (room + mine) / P.v + EVADE.after < rest / pace;
  const early = (rest + zone) / pace < room / P.v - EVADE.before;
  const waits = rest > (v.v * v.v) / (2 * EVADE.brake) + v.v * 0.4 + 1.5;
  return !late && !early && !waits;
}

function followFirst(v) {
  const first = v.behind;
  const bike = v.type === 'bike';
  if (!first.released) return;
  if (bike) v.vb = Math.max(first.vb, 4);
  else v.v0f = Math.max(first.v0f, 0.6);
}

function driveLead(S, v) {
  const P = EX.P;
  if (S.braked || v.lastConn === S.conn) {
    v.v0f = Math.max(v.v0f, 0.85);
    return;
  }
  v.sitT = TR.time;
  if (P.v < 0.4 && !v.released) return;
  v.released = true;
  const gap = hyp(v.x - P.x, v.z - P.z) - (v.len + P.len) / 2;
  const limit = ms(limitNow(v.conn?.in || v.e, SIM.env));
  const wait = Math.max(0, gap - Math.max(LEAD.least, P.v * LEAD.gap)) * LEAD.pull;
  v.v0f = clamp(0.88 - wait / limit, 3 / limit, 0.88);
  const line = leftOver(v);
  if (S.calm || line > leadBrakesAt(S, v) || line < 2) return;
  if (P.v > LEAD.speed && v.v > LEAD.speed && gap > 6 && gap < LEAD.near)
    v.sb = S.signal ? LEAD.atLight : LEAD.brakeFor;
  S.braked = true;
}

const leadBrakesAt = (S, v) => (S.signal ? (v.v * v.v) / LEAD.firm + 3 : LEAD.brakeAt);

function letWalk(S, eta) {
  if (S.walking || eta > S.walkAt) return;
  S.walking = true;
  for (const p of S.crossers) p.delay = p.t + S.walkAt - p.need;
}

function learnerNear(S) {
  const line = toLine(S);
  return arrival(S, 0, false) <= SIGNAL.release || (EX.P.v < 1 && line < SIGNAL.near);
}

function boredAtRed(S) {
  if (EX.P.v > 0.3 || EX.P.apNode !== S.node || ownSignal(S) !== 'r') return false;
  return S.node.arms.every(({ e }) => !/y/.test(sigState(S.node, e.id, TR.time, 'straight')));
}

function stepSignal(S, dt) {
  const signal = S.signal;
  if (!signal || S.left) return;
  if (!signal.held) {
    if (S.crossers?.some((p) => p.state === 'cross') && ownSignal(S) === 'g') signal.shift(-dt);
    else if (boredAtRed(S)) signal.shift(SIGNAL.quicker * dt);
  } else if (signal.plan === 'closes' ? S.braked : learnerNear(S)) signal.held = false;
  else signal.shift(-dt);
}

function hadToBrake(S, v) {
  const P = EX.P;
  if (v.passed || v.acc > FORCED || P.v < 1 || P.jx?.node !== S.node) return false;
  return v.cutOff || v.lead === P || (!v.lead && ownSignalOf(S, v) === 'g');
}

function noteMeeting(S) {
  const line = toLine(S);
  const near = line < MET.ahead && line > -S.conn.poly.len - 2;
  if (S.person?.state === 'cross' && near) S.met = true;
  if (S.crossers?.some((p) => p.state === 'cross') && near) S.met = true;
  if (S.hint === 'following' && S.braked && !S.calm) S.met = true;
  for (const v of S.other === 'ahead' ? [] : S.actors || []) {
    if (hadToBrake(S, v)) S.forced = true;
    if (v.passed || leftOver(v) + S.theirs > 0) continue;
    v.passed = true;
    S.passT ??= EX.t;
    S.passEta ??= arrival(S, S.mine, false);
    if (near && (S.passEta < MET.seconds || (EX.P.v < 1 && line < MET.waiting))) S.met = true;
  }
}

const outOfTheWay = (S, v) => leftOver(v) + range(S.conn, v.path)[1] + v.len <= 0;

function noteNobodyLeft(S) {
  if (S.other === 'ahead') return;
  const walkers = [...(S.crossers || []), ...(S.person ? [S.person] : [])];
  const gone = (S.actors || []).every((v) => outOfTheWay(S, v)) && walkers.every((p) => p.dead || p.state === 'leave');
  if (S.calm || gone) S.clearT ??= EX.t;
}

const FORCED_FAULTS = {
  lookout: [
    'Bei Grün in die Kreuzung gefahren, ohne auf ein Auto zu achten, das noch kreuzte (§ 1, § 11 Abs. 3 StVO)',
    'Drove into the junction on green without watching for a car that was still crossing',
  ],
  rowH: ['Vermeidbare Behinderung eines Vorfahrtberechtigten', 'Forced a vehicle with right of way to brake hard'],
};

function judgeForced(S) {
  if (!S.forced || S.said || !EX.P.jx) return;
  S.said = true;
  const code = S.runs ? 'lookout' : 'rowH';
  exFault(code, 2, 'VB', ...FORCED_FAULTS[code], 6);
}

function judgeStroller(S) {
  const p = S.person;
  if (!p || p.judged || p.dead) return;
  const P = EX.P;
  const room = (p.cx - P.x) * Math.cos(P.h) + (p.cz - P.z) * Math.sin(P.h) - P.len / 2;
  if (room > 0 || room < -4) return;
  p.judged = true;
  if (p.state === 'cross' && p.onRoad && p.walked < p.toPath + 1 && P.v > 3)
    exFault('pednear', 2, 'VB', 'Fußgänger gefährdet', 'Endangered a pedestrian', 6);
}

function outcome(S) {
  const last = (S.left ?? EX.t) + LEAVE / 2;
  const codes = [...CRASHES, ...FAULTS[S.hint]];
  const fault = EX.faults.find((f) => f.sev > 0 && f.t >= S.t0 && f.t <= last && codes.includes(f.code)) || null;
  const missed = !!fault || (S.forced && !S.calm);
  const state = missed ? 'missed' : S.calm ? 'calm' : S.met ? 'met' : 'apart';
  const elsewhere = !!fault && !S.forced && fault.t > S.clearT;
  return { state, fault, elsewhere, hint: S.hint, other: S.other, person: !!(S.person || S.crossers) };
}

export function closeScene() {
  if (!SCENE.now) return;
  SCENE.now.signal?.restore();
  SCENE.now = null;
  EX.scene = false;
  EX.hazardCoolT = EX.t;
}

export function openScene(spec) {
  closeScene();
  const node = spec && MAP.nodes[spec.node];
  const e = spec && MAP.edges[spec.from];
  const conn = node?.connMap[e?.id]?.find((c) => !c.bike && !c.far && c.out.id === spec.out);
  if (!conn) return null;
  const S = {
    ...spec,
    node,
    conn,
    arm: node.armOf[e.id],
    before: EX.plan.filter((st) => st.node !== spec.node).map((st) => st.node),
    t0: EX.t,
    late: rand(-0.2, 0.5),
    gives: node.type === 'rvl' || (node.type === 'prio' && !node.prio.includes(e.id)),
    result: null,
  };
  SCENE.now = S;
  EX.scene = true;
  EX.hazardCoolT = 1e9;
  clearNode(node);
  freeLane(e, conn.inIdx, e === EX.P.e ? conn.in.lane[conn.inIdx].project(EX.P.x, EX.P.z).s : 0, 1e9);
  if (S.other === 'ahead') stageAhead(S);
  if (node.type === 'light') holdSignal(S, S.other === 'ahead' && !S.calm ? 'closes' : 'opens');
  if (S.calm) return S;
  const walks = S.other === 'crossing';
  if (walks) stageCrossing(S);
  else if (S.other === 'beside') stageBeside(S);
  else if (S.hint === 'pedestrian') stageStroller(S, S.other);
  else if (S.other !== 'ahead') {
    const found = crossingArm(S, S.other);
    if (found) meetVehicles(S, isBike(S.hint) ? 'bike' : 'car', found.arm, found.conn);
    S.runs = !!found && S.hint === 'crossingLight' && node.type === 'light';
  }
  return S;
}

export function sceneTraffic(dt) {
  const S = SCENE.now;
  if (!S || S.result) return;
  noteCruise(S, dt);
  stepSignal(S, dt);
  if (S.crossers) letWalk(S, arrival(S, S.mine));
  if (S.other === 'ahead') for (const v of S.actors || []) driveLead(S, v);
  else if (S.actors) {
    const eta = arrival(S, S.mine);
    for (const v of S.actors) {
      if (v.behind) followFirst(v);
      else driveOther(S, v, eta);
      if (cutOff(S, v)) Object.assign(v, { sb: Math.max(v.sb || 0, 0.3), cutOff: true });
      if (S.runs && v.released && v.lastConn !== v.path) Object.assign(v, { commit: true, runsRed: true });
    }
  }
}

export function sceneJudge() {
  const S = SCENE.now;
  if (!S || S.result) return;
  noteMeeting(S);
  noteNobodyLeft(S);
  judgeForced(S);
  judgeStroller(S);
  if (!S.left && EX.lastExit?.node === S.node) S.left = EX.t;
  if (EX.crash || (S.left && EX.t - S.left > LEAVE)) S.result = outcome(S);
}
