import { guessConn, limitNow, sigState } from '../core/map.js';
import { SIM } from '../core/state.js';
import { clamp, hyp, ms } from '../core/util.js';
import { EX, FORCED_TO_BRAKE, exFault } from './examiner.js';
import { BIKE, CAR, SLOWEST, carPace, crossingPeds, givesWay, range, usualPace } from './situations.js';
import { stoppingRoom } from './street-events.js';
import { RIDER, TR, crossingPedStep, endNode, laneOf, mkVeh, placeOnLane } from './traffic.js';
import { makeRoomOnTracks } from './trams.js';

const LEARNER = { accel: 1.7, brake: 1.8, atYellow: 3, cruise: 0.85, yield: 6.5, turn: 6.5, start: 1.2, horizon: 60 };
const STEADY = { v: 4, acc: 0.4, seconds: 1.5 };
const LOCK = { eta: 3.2, travel: 2.8 };
const EVADE = { brake: 4.4, learner: 5, spare: 0.5, before: 0.6, after: 0.4 };
const CROSS = { walk: 5.6, pace: 1.35, hurry: 2.4, ahead: 3, second: 1, look: 2.2, side: 0.5, beyond: 2.5, free: 1 };
const AT_KERB = { early: 1.5, slow: 3, starts: 0.3 };
const MET = { ahead: 40, seconds: 6, waiting: 9 };
const REACH = 400;
export const FAR = 1e9;
const FORCED = { acc: -3.5, within: 2 };
const LOST = { pace: 0.7, gives: 1.5, start: 2, longest: 90 };

const anybody = (w) => !!w;
export function clearLane(e, idx, s0, s1, mayGo = anybody) {
  TR.veh = TR.veh.filter(
    (w) => w.situation || w.conn || w.e !== e || w.idx !== idx || w.s < s0 || w.s > s1 || !mayGo(w),
  );
}

export function approach(type, conn, place, mayGo) {
  const v = mkVeh(type);
  const { e, idx, chain, s } = place;
  const waits = type === 'bike' ? { vb: 0 } : { v0f: 0 };
  Object.assign(v, { own: { v0f: v.v0f, vb: v.vb }, ...waits, aggr: false, situation: true });
  Object.assign(v, { path: conn, way: [...chain, conn] });
  if (type === 'bike' && !conn.bike) Object.assign(v, { carLane: true, lo: RIDER.lane });
  clearLane(e, idx, s - 12, FAR, mayGo);
  for (const c of chain) clearLane(c.out, c.outIdx, 0, FAR, mayGo);
  placeOnLane(v, e, idx, s);
  makeRoomOnTracks(TR, v);
  TR.veh.push(v);
  return v;
}

export const aimAt = (S, v, late) =>
  Object.assign(v, { mine: range(v.path, S.conn)[0], theirs: range(S.conn, v.path)[0], late });

const laneTo = (v, c) =>
  v.type !== 'bike' || v.carLane ? c.appr || c.lead || c.in.lane[c.inIdx] : laneOf(v, c.in, c.inIdx);

export function leftOver(v) {
  const c = v.path;
  const front = v.s + v.len / 2;
  if (v.conn === c) return -front;
  if (v.lastConn === c) return -c.poly.len - front;
  let k = v.way.indexOf(v.conn || v.next);
  if (k < 0) return -FAR;
  let left = v.poly.len - front;
  if (v.conn) left += laneTo(v, v.way[++k]).len;
  for (; v.way[k] !== c; k++) left += v.way[k].poly.len + laneTo(v, v.way[k + 1]).len;
  return left;
}

export const ownSignal = (S, t = 0) =>
  S.node.type === 'light' ? sigState(S.node, S.conn.in.id, TR.time + t, S.conn.sigTurn || S.conn.turn) : 'g';

const signalOf = (S, { path }) =>
  S.node.type === 'light' ? sigState(S.node, path.in.id, TR.time, path.sigTurn || path.turn) : 'g';

const wayOn = (n, e, { out }) => n.connMap[e.id]?.find((c) => !c.bike && c.out.id === out);

function nextStretch(P) {
  if (!P.jx) return P.apNode ? { e: P.e, idx: P.dir, metres: P.apDist, k: 0 } : null;
  const c = P.conn;
  if (!c) return null;
  const metres = c.poly.len - (P.s || 0) - P.len / 2 + c.out.lane[c.outIdx].len;
  return { e: c.out, idx: c.outIdx, metres, k: EX.plan[0]?.node === P.jx.node.id ? 1 : 0 };
}

export function junctionsAhead() {
  const P = EX.P;
  const list = [];
  for (let at = nextStretch(P); at && at.metres < REACH;) {
    const n = endNode(at.e, at.idx);
    if (!n.connMap[at.e.id]) break;
    const step = EX.plan[at.k];
    const planned = step?.node === n.id && !step.ab && !step.uturn;
    const c = planned ? wayOn(n, at.e, step) : EX.roam ? guessConn(n, at.e, list.length ? 0 : P.ind) : null;
    list.push({ n, e: at.e, idx: at.idx, c, metres: at.metres, step: planned ? step : null });
    if (!c || c.bike || c.closed) break;
    const next = c.out.lane[c.outIdx];
    at = { e: c.out, idx: c.outIdx, metres: at.metres + c.poly.len + next.len, k: at.k + 1 };
  }
  return list;
}

const passingSpeed = (c, gives, cruise) =>
  c.turn !== 'straight' ? clamp(c.vmax, 4, LEARNER.turn) : gives ? LEARNER.yield : cruise;

function redFor({ node, in: e, sigTurn, turn }, from) {
  let wait = 0;
  while (sigState(node, e.id, from + wait, sigTurn || turn) !== 'g' && wait < LOST.longest) wait += 0.5;
  return wait && wait + LOST.start;
}

function slowedBy(c, cruise) {
  const drop = cruise - passingSpeed(c, givesWay(c), cruise);
  return (drop * drop * (1 / LEARNER.accel + 1 / LEARNER.brake)) / (2 * cruise);
}

export function secondsLostBefore(node) {
  const list = junctionsAhead();
  const at = list.findIndex(({ n }) => n === node);
  let lost = 0;
  for (const { n, e, c, metres } of list.slice(0, Math.max(0, at))) {
    const limit = ms(limitNow(e, SIM.env));
    if (n.type === 'light') lost += redFor(c, TR.time + lost + metres / (limit * LOST.pace));
    else if (givesWay(c)) lost += LOST.gives;
    lost += slowedBy(c, limit * LEARNER.cruise);
  }
  return lost;
}

export function toLine(S) {
  const P = EX.P;
  if (S.left != null) return -FAR;
  if (P.jx?.node === S.node) return -(P.s || 0) - P.len / 2;
  const q = junctionsAhead().find(({ n }) => n === S.node);
  return q?.e === S.conn.in ? q.metres : FAR;
}

const paceOn = (e) => (EX.P.demo ? carPace(e) : ms(limitNow(e, SIM.env)) * LEARNER.cruise);

export function notePace(S, dt) {
  const P = EX.P;
  if (!P.e || P.jx) return;
  S.steady = P.v > STEADY.v && Math.abs(P.acc || 0) < STEADY.acc ? (S.steady || 0) + dt : 0;
  if (S.steady > STEADY.seconds) S.share = P.v / paceOn(P.e);
}

function cruiseTo({ node, conn, share = 1 }) {
  const here = EX.P.e;
  const pace = (e) => paceOn(e) * (e === here ? share : Math.min(1, share));
  if (here === conn.in) return pace(here);
  const list = junctionsAhead();
  let at = 0;
  let seconds = 0;
  for (const { e, metres } of list.slice(0, list.findIndex(({ n }) => n === node) + 1)) {
    seconds += (metres - at) / pace(e);
    at = metres;
  }
  return at > 0 ? at / seconds : pace(conn.in);
}

const AT_LINE = 0.5;
const tooLateToStop = (v, room) => room < (v * v) / (2 * LEARNER.atYellow);
const brakingSpeed = (end, room) => Math.sqrt(end * end + 2 * LEARNER.brake * Math.max(0, room));

export function arrival(S, beyond, signals = true) {
  const P = EX.P;
  const line = toLine(S);
  const goal = line + beyond;
  if (goal <= 0) return 0;
  const cruise = cruiseTo(S);
  const usual = passingSpeed(S.conn, S.gives, cruise);
  const tooFast = line > 0 && P.v > usual && P.v > brakingSpeed(usual, line) + 0.6;
  const pushes = tooFast && S.conn.turn === 'straight' && (P.acc || 0) > -0.8;
  const slow = pushes ? P.v : usual;
  let left = goal;
  let v = P.v;
  let t = v < 0.3 && line > 1.5 ? LEARNER.start : 0;
  let waited = P.jx?.node === S.node;
  let sawYellow = false;
  while (left > 0 && t < LEARNER.horizon) {
    const room = left - beyond;
    if (signals && !waited) {
      const yellow = ownSignal(S, t) === 'y';
      waited = yellow && !sawYellow && tooLateToStop(v, room);
      sawYellow = yellow;
    }
    if (!waited && room <= AT_LINE) {
      waited = true;
      while (signals && ownSignal(S, t) !== 'g' && t < LEARNER.horizon) {
        t += 0.25;
        v = 0;
      }
      if (!v) t += LEARNER.start;
    }
    v = Math.min(v + LEARNER.accel * 0.2, cruise);
    v = Math.min(v, brakingSpeed(slow, room));
    const step = Math.max(v, 0.5) * 0.2;
    left -= waited ? step : Math.min(step, room - AT_LINE + 0.01);
    t += 0.2;
  }
  return t;
}

function travel(v, metres, pace) {
  if (metres <= 0) return 0;
  const speedUp = Math.max(0, pace - v.v) / 1.5;
  return metres / pace + speedUp * 0.5;
}

const wayLeft = (v) => v.way.slice(Math.max(0, v.way.indexOf(v.conn || v.next)));
function timeFor(v) {
  const metres = leftOver(v) + v.theirs;
  const pace = usualPace(v.type, wayLeft(v));
  return v.fresh ? metres / (pace * SLOWEST) : travel(v, metres, pace);
}
export const due = (v, eta) => eta + v.late <= timeFor(v);

export function driveOther(v, eta, goes = due(v, eta), mayStand = false) {
  const bike = v.type === 'bike';
  const metres = leftOver(v) + v.theirs;
  const e = v.conn?.in || v.e;
  const limit = ms(limitNow(e, SIM.env));
  const top = bike ? BIKE.fast : Math.min(limit, e.vcap || Infinity);
  const set = (speed) => {
    if (bike) v.vb = speed;
    else v.v0f = speed / limit;
    return speed;
  };
  if (v.locked) return;
  v.sitT = TR.time;
  if (!v.released && !goes) return;
  v.released = true;
  const wanted = metres / Math.max(0.5, eta + v.late);
  const slowest = bike ? BIKE.slow : CAR.slow;
  if (mayStand && wanted < slowest) {
    set(0);
    return;
  }
  const speed = set(clamp(wanted, slowest, top));
  if (v.fresh) Object.assign(v, { v: speed, fresh: false });
  if (eta < LOCK.eta || timeFor(v) < LOCK.travel) {
    v.locked = true;
    set(clamp(wanted, bike ? 4 : top * 0.55, top));
  }
}

const canStillStop = (room) => room > (EX.P.v * EX.P.v) / (2 * EVADE.learner) + EVADE.spare;

export function cutOff(S, v) {
  const P = EX.P;
  const rest = leftOver(v) + v.theirs;
  const zone = range(S.conn, v.path)[1] - v.theirs + v.len;
  const mine = range(v.path, S.conn)[1] - v.mine + P.len;
  const room = toLine(S) + v.mine;
  if (rest <= 0 || room < -mine || P.v < 1.5) return false;
  if (canStillStop(room)) return false;
  if (rest < (v.v * v.v) / (2 * EVADE.brake)) return false;
  const pace = Math.max(v.v, 2);
  const late = (room + mine) / P.v + EVADE.after < rest / pace;
  const early = (rest + zone) / pace < room / P.v - EVADE.before;
  const waits = rest > (v.v * v.v) / (2 * EVADE.brake) + v.v * 0.4 + 1.5;
  return !late && !early && !waits;
}

const othersInTheWay = (S, v) => TR.veh.some((w) => w !== v && w.conn?.node === S.node && range(v.path, w.conn));
function hadToBrake(S, v) {
  const P = EX.P;
  if (P.v < 1) {
    const stoodToo = v.v < 1 && signalOf(S, v) === 'g' && toLine(S) < MET.waiting;
    Object.assign(v, { brakedT: -FAR, stoodToo });
  }
  if (v.passed || v.tookPrio || P.v < 1 || P.jx?.node !== S.node || v.stoodToo) return false;
  const hard = v.acc <= FORCED.acc;
  if (hard && !v.lead && signalOf(S, v) === 'g' && !othersInTheWay(S, v)) v.brakedT = EX.t;
  const forUs = EX.t - (v.brakedT ?? -FAR) < FORCED.within;
  return v.cutOff || (hard && v.lead === P) || (forUs && !canStillStop(toLine(S) + v.mine));
}

export function nearJunction(S) {
  const line = toLine(S);
  return line < MET.ahead && line > -S.conn.poly.len - 2;
}

export function notePassing(S) {
  const near = nearJunction(S);
  const waiting = EX.P.v < 1 && toLine(S) < MET.waiting;
  if (near && S.crossers?.some((p) => p.state === 'cross' && p.e === S.conn.out)) S.met = true;
  for (const v of S.actors || []) {
    if (v.yields) continue;
    if (hadToBrake(S, v)) S.forced = true;
    if (v.passed || leftOver(v) + v.theirs > 0) continue;
    v.passed = true;
    S.passT ??= EX.t;
    S.passEta ??= arrival(S, v.mine, false);
    if (near && (S.passEta < MET.seconds || waiting)) S.met = true;
  }
}

const FORCED_FAULTS = {
  lookout: [
    'Bei Grün in die Kreuzung gefahren, ohne auf ein Auto zu achten, das noch kreuzte (§ 1, § 11 Abs. 3 StVO)',
    'Drove into the junction on green without watching for a car that was still crossing',
  ],
  rowH: FORCED_TO_BRAKE,
};

export function judgeForced(S) {
  if (!S.forced || S.said || !EX.P.jx) return;
  S.said = true;
  const code = S.runs ? 'lookout' : 'rowH';
  exFault(code, 2, 'VB', ...FORCED_FAULTS[code], 6);
}

const CRASHES = ['crash', 'pedhit'];
export const faultFrom = (S, codes) =>
  EX.faults.find(
    (f) => f.sev > 0 && f.t >= S.t0 && f.t <= (S.left ?? EX.t) + 0.8 && [...CRASHES, ...codes].includes(f.code),
  ) || null;

export const outOfTheWay = (S, v) => leftOver(v) + range(S.conn, v.path)[1] + v.len <= 0;

function roomBefore({ meet }) {
  const P = TR.player;
  const dx = meet.x - P.x;
  const dz = meet.z - P.z;
  return dx * Math.cos(P.h) + dz * Math.sin(P.h) > -1 ? hyp(dx, dz) - P.len / 2 : FAR;
}

const tooCloseToStop = (p) => TR.player.v > 1 && roomBefore(p) < stoppingRoom(TR.player.v, !!SIM.env?.wet);

function carKeepsComing(p) {
  const P = TR.player;
  const room = roomBefore(p);
  const stops = P.acc < -1 && room > (P.v * P.v) / (-2 * P.acc) + 1;
  return P.v > 1.5 && room < P.v * CROSS.look && !stops;
}

function crossWithCare(p, dt) {
  const walks = p.state === 'cross';
  if (p.state === 'kerb' && (p.holds || tooCloseToStop(p))) {
    p.v = 0;
    return;
  }
  crossingPedStep(p, dt);
  if (!walks || !carKeepsComing(p)) return;
  const { wid } = TR.player;
  const toLane = (p.meet.x - p.x) * p.dirX + (p.meet.z - p.z) * p.dirZ - wid / 2 - CROSS.side;
  if (toLane >= CROSS.side) return;
  p.v = toLane > 0 ? 0 : CROSS.hurry;
  if (toLane > -wid - CROSS.side) p.pushedT = EX.t;
}

function planWalk(p, atKerb, later) {
  const metres = (p.meet.x - p.x) * p.dirX + (p.meet.z - p.z) * p.dirZ;
  const toKerb = hyp(p.x - p.cx, p.z - p.cz) - p.e.hw;
  p.stepOut = Math.max((metres - toKerb) / CROSS.pace, CROSS.ahead) - later;
  p.need = toKerb / CROSS.pace + Math.max(p.stepOut, atKerb);
}

export function stageCrossing(S, count) {
  S.crossers = crossingPeds(S.conn, 0, count);
  const lane = S.conn.out.lane[S.conn.outIdx];
  const atKerb = beyondCrossing(S) / passingSpeed(S.conn, S.gives, LEARNER.turn) + AT_KERB.early;
  for (const [k, p] of S.crossers.entries()) {
    Object.assign(p, { delay: FAR, act: crossWithCare, trusts: true, meet: lane.at(lane.project(p.cx, p.cz).s) });
    planWalk(p, atKerb, (k % 2) * CROSS.second);
  }
  S.walkAt = Math.max(CROSS.walk, ...S.crossers.map((p) => p.need));
}

export const beyondCrossing = (S) => S.conn.poly.len + CROSS.beyond;

const standsOn = ({ e, cx, cz }, w) => {
  const along = (w.x - cx) * Math.cos(w.h) + (w.z - cz) * Math.sin(w.h);
  return w.e === e && !w.conn && w.v < 1 && Math.abs(along) < w.len / 2 + CROSS.free;
};

export function letWalk(S, eta) {
  const { v, acc, len } = TR.player;
  const comes = v > AT_KERB.slow || acc > AT_KERB.starts;
  const red = toLine(S) > -len / 2 && ownSignal(S) !== 'g';
  for (const p of S.crossers) p.holds = red || (comes && eta > p.stepOut);
  if (S.walking || eta > S.walkAt || TR.veh.some((w) => standsOn(S.crossers[0], w))) return;
  S.walking = true;
  for (const p of S.crossers) p.delay = p.t + S.walkAt - p.need;
}
