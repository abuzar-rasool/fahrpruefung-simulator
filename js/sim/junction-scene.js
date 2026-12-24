import { MAP, limitNow, sigState } from '../core/map.js';
import { SIM } from '../core/state.js';
import { clamp, hyp, ms, rand } from '../core/util.js';
import { EX, exFault } from './examiner.js';
import {
  aimAt,
  approach,
  arrival,
  beyondCrossing,
  clearLane,
  cutOff,
  driveOther,
  due,
  faultFrom,
  leftOver,
  letWalk,
  nearJunction,
  notePace,
  notePassing,
  outOfTheWay,
  ownSignal,
  stageCrossing,
  toLine,
} from './meeting.js';
import { whoAndWhere } from './right-of-way.js';
import {
  BIKE,
  CAR,
  LANE_START,
  connFrom,
  fromLeft,
  fromRight,
  opposite,
  otherArms,
  range,
  startPlace,
} from './situations.js';
import { roomToCross, stoppingRoom } from './street-events.js';
import { TR, endNode, mkPed, mkVeh, placeOnLane, setPose } from './traffic.js';

const SECOND = { bike: 14, car: 18 };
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
const SIGNAL = { rest: 4, last: 0.4, release: 5, near: 14, late: 5, quicker: 2, longer: 25 };
const STROLL = { before: 12, back: 1, pace: 1.4, hurry: 2.6, spare: 6, stop: 2.4, clear: 9 };
const LEAVE = 1.6;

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

export const SCENE = { now: null };

const isBike = (hint) => /Bike$/.test(hint);

function clearNode(n) {
  TR.veh = TR.veh.filter((w) => !w.conn || w.conn.node !== n);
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
  const eta = arrival(S, range(conn, S.conn)[0], false);
  const back = clamp((eta - 1.5) * pace - range(S.conn, conn)[0], near, far);
  const place = startPlace(type, arm, conn, back);
  const come = () => aimAt(S, approach(type, conn, place), S.late);
  const first = come();
  const least = LANE_START + QUEUE_GAP * S.more;
  if (first.s < least) {
    first.s = Math.min(least, first.poly.len - QUEUE_GAP);
    setPose(first);
  }
  const gap = Math.min(SECOND[type], (first.s - LANE_START) / S.more);
  const others = [];
  for (let k = 1; k <= S.more; k++) {
    const next = Object.assign(come(), { s: first.s - gap * k, behind: first });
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
  const bike = aimAt(S, approach('bike', conn, startPlace('bike', S.arm, conn, 40)), S.late);
  const lane = bike.poly;
  bike.s = clamp(lane.project(P.x, P.z).s + 34, 3, lane.len - 25);
  setPose(bike);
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
  clearLane(e, idx, s - LEAD.ahead - 2, 1e9);
  if (e !== S.conn.in) clearLane(S.conn.in, S.conn.inIdx, 0, 1e9);
  const way = conn === S.conn ? [conn] : [conn, S.conn];
  Object.assign(v, { aggr: false, situation: true, v0f: 0, path: S.conn, way });
  placeOnLane(v, e, idx, s);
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

const SIGNAL_PLANS = {
  opens: (at) => at(SIGNAL.rest) === 'g' && !/^[gy]$/.test(at(0)) && !/^[gy]$/.test(at(SIGNAL.rest - 0.4)),
  closes: (at) => at(0) === 'g' && at(SIGNAL.last) === 'g' && at(SIGNAL.last + 0.3) === 'y',
};

function holdSignal(S, plan) {
  const nodes = S.nodes.map((id) => MAP.nodes[id]).filter((n) => n.type === 'light');
  const kept = nodes.map((n) => [n, n.sigOff]);
  const shift = (by) => nodes.forEach((n) => (n.sigOff = (n.sigOff || 0) + by));
  for (let k = 0; k < 480 && !SIGNAL_PLANS[plan]((t) => ownSignal(S, t)); k++) shift(0.25);
  S.signal = {
    plan,
    shift,
    held: true,
    longer: SIGNAL.longer,
    restore: () => kept.forEach(([n, off]) => (n.sigOff = off)),
  };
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

function learnerNear(S) {
  const line = toLine(S);
  return arrival(S, 0, false) <= SIGNAL.release || (EX.P.v < 1 && line < SIGNAL.near);
}

function boredAtRed(S) {
  if (EX.P.v > 0.3 || EX.P.apNode !== S.node || ownSignal(S) !== 'r') return false;
  return S.node.arms.every(({ e }) => !/y/.test(sigState(S.node, e.id, TR.time, 'straight')));
}

function greenEndsTooSoon(S) {
  const signal = S.signal;
  if (ownSignal(S) === 'r') signal.wasRed = true;
  return signal.wasRed && EX.P.apNode === S.node && ownSignal(S) === 'g' && ownSignal(S, SIGNAL.last) === 'y';
}

function stepSignal(S, dt) {
  const signal = S.signal;
  if (!signal || S.left) return;
  if (!signal.held) {
    if (S.crossers?.some((p) => p.state === 'cross') && ownSignal(S) === 'g') signal.shift(-dt);
    else if (boredAtRed(S)) signal.shift(SIGNAL.quicker * dt);
    else if (greenEndsTooSoon(S) && signal.longer > 0) {
      signal.longer -= dt;
      signal.shift(-dt);
    }
  } else if (signal.plan === 'closes' ? S.braked : learnerNear(S)) signal.held = false;
  else signal.shift(-dt);
}

function noteMeeting(S) {
  if (S.person?.state === 'cross' && nearJunction(S)) S.met = true;
  if (S.hint === 'following' && S.braked && !S.calm) S.met = true;
  if (S.other !== 'ahead') notePassing(S);
}

function noteNobodyLeft(S) {
  if (S.other === 'ahead') return;
  const walkers = [...(S.crossers || []), ...(S.person ? [S.person] : [])];
  const gone = (S.actors || []).every((v) => outOfTheWay(S, v)) && walkers.every((p) => p.dead || p.state === 'leave');
  if (S.calm || gone) S.clearT ??= EX.t;
}

function judgeLookout(S) {
  if (!S.forced || !S.runs || S.said) return;
  S.said = true;
  const [de, en] = whoAndWhere(S.forced, S.forced.path, S.conn);
  exFault(
    'lookout',
    2,
    'VB',
    `Bei Grün in die Kreuzung gefahren, ohne auf den Querverkehr zu achten: ${de} musste stark bremsen (§ 1, § 11 Abs. 3 StVO)`,
    `Drove into the junction on green without a look at crossing traffic: ${en} had to brake hard`,
    6,
  );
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
  const fault = faultFrom(S, FAULTS[S.hint]);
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
    t0: EX.t,
    late: rand(-0.2, 0.5),
    gives: node.type === 'rvl' || (node.type === 'prio' && !node.prio.includes(e.id)),
    result: null,
  };
  SCENE.now = S;
  EX.scene = true;
  EX.hazardCoolT = 1e9;
  clearNode(node);
  clearLane(e, conn.inIdx, e === EX.P.e ? conn.in.lane[conn.inIdx].project(EX.P.x, EX.P.z).s : 0, 1e9);
  if (S.other === 'ahead') stageAhead(S);
  if (node.type === 'light') holdSignal(S, S.other === 'ahead' && !S.calm ? 'closes' : 'opens');
  if (S.calm) return S;
  const walks = S.other === 'crossing';
  if (walks) stageCrossing(S, 2 + S.more);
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
  notePace(S, dt);
  stepSignal(S, dt);
  if (S.crossers) letWalk(S, arrival(S, beyondCrossing(S)));
  if (S.other === 'ahead') for (const v of S.actors || []) driveLead(S, v);
  else if (S.actors) {
    const eta = arrival(S, S.actors[0].mine);
    const mayStart = !S.runs || ownSignal(S) !== 'g' || ownSignal(S, -SIGNAL.late) !== 'g';
    for (const v of S.actors) {
      if (v.behind) followFirst(v);
      else driveOther(v, eta, mayStart && due(v, eta));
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
  judgeLookout(S);
  judgeStroller(S);
  if (!S.left && EX.lastExit?.node === S.node) S.left = EX.t;
  if (EX.crash || (S.left && EX.t - S.left > LEAVE)) S.result = outcome(S);
}
