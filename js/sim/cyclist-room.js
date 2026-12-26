import { isAdvisory } from '../core/cycle-lanes.js';
import { clamp } from '../core/util.js';

export const BIKE_GAP = { town: 1.5, rural: 2, lane: 0.7 };
const ASIDE = { spare: 0.2, line: 0.1, metres: 12, seconds: 3, behind: 2, slope: 0.025 };
const FOLLOW = { car: 1.8, rides: 1, ahead: 1 };
const MEET = {
  metres: 15,
  seconds: 7,
  behind: 1,
  kerb: 0.5,
  most: 1,
  slope: 0.05,
  turns: 0.1,
  pace: 12,
  least: 1.5,
  brake: 1.5,
};

export const outOfTown = (e) => !!e && e.kind === 'land';
export const inCycleLane = (w) => !w.carLane || (w.cycleLo != null && w.lo - w.cycleLo < 0.3);
export const isPass = (c) => c?.node.type === 'pass';
const streetOf = ({ conn: c, e, idx, s }) => (c ? { e: c.in, idx: c.inIdx, s: c.in.lane[c.inIdx].len } : { e, idx, s });

const advisoryAt = (e, idx, s) => !!e?.advisory && isAdvisory(e, idx, idx === 0 ? e.trimA + s : e.len - e.trimB - s);
export function onAdvisoryLane(w) {
  if (!inCycleLane(w) || (w.conn && !isPass(w.conn))) return false;
  const { e, idx, s } = streetOf(w);
  return advisoryAt(e, idx, s);
}
const fullGap = (e) => (outOfTown(e) ? BIKE_GAP.rural : BIKE_GAP.town);
export const bikeGapNeed = (e, w) => (inCycleLane(w) && !onAdvisoryLane(w) ? BIKE_GAP.lane : fullGap(e));

const laneApart = new WeakMap();
export function besideCarLane(w) {
  const { e, idx } = streetOf(w);
  if (!e.blane?.[idx]) return 0;
  if (!laneApart.has(e)) laneApart.set(e, []);
  const known = laneApart.get(e);
  if (known[idx] == null) {
    const p = e.blane[idx].at(e.blane[idx].len / 2);
    known[idx] = Math.abs(e.lane[idx].project(p.x, p.z).d);
  }
  return known[idx];
}

const ownHalf = (e, wid) => (e.lw - wid) / 2;
function halfTooNarrow(w) {
  if (!onAdvisoryLane(w)) return false;
  const { e } = streetOf(w);
  return besideCarLane(w) - (FOLLOW.car + w.wid) / 2 + ownHalf(e, FOLLOW.car) - ASIDE.line < bikeGapNeed(e, w);
}
export const needsWholeStreet = (w) => w.type === 'bike' && !w.carLane && halfTooNarrow(w);
export const carsPullOutFor = (w) => !inCycleLane(w) || halfTooNarrow(w);
export function staysBehindRider(v, w) {
  if (v.type !== 'car' || v.conn || w.v < FOLLOW.rides || !needsWholeStreet(w)) return false;
  const ahead = (w.x - v.x) * Math.cos(v.h) + (w.z - v.z) * Math.sin(v.h);
  return ahead > (v.len + w.len) / 2 + FOLLOW.ahead;
}

const QUEUE = { car: 1.8, least: 0.9, most: 2.4, edge: 0.35, aside: 0.8, step: 8 };
function toTheEdge({ e, idx, poly }, s) {
  const { x, z } = poly.at(Math.min(s, poly.len));
  return e.hw - e.core.project(x, z).d * (idx === 0 ? 1 : -1);
}
export const outermost = (lane) => QUEUE.edge - toTheEdge(lane, 0);
export function besideQueue(v) {
  let room = Infinity;
  for (let s = v.s; s < v.poly.len + QUEUE.step; s += QUEUE.step) {
    const free = toTheEdge(v, s) - QUEUE.car / 2;
    if (free < QUEUE.least || free > QUEUE.most) return null;
    room = Math.min(room, free);
  }
  return -QUEUE.car / 2 - Math.min(room - QUEUE.edge, QUEUE.aside);
}

export const ridesAgainstOneWay = (w) => w.type === 'bike' && !w.conn && !!w.e?.counterLane && !w.e.lane[w.idx];
function metresAgainst(w, e) {
  if (w.type !== 'bike' || !e?.counterLane) return null;
  const way = w.conn || w.next;
  if (w.conn?.in === e && !e.lane[way.inIdx]) return -w.s;
  if (ridesAgainstOneWay(w) && w.e === e) return w.poly.len - w.s;
  if (way?.out !== e || e.lane[way.outIdx]) return null;
  return e.counterLane.len + (w.conn ? 0 : way.poly.len) + w.poly.len - w.s;
}
export const meetsCyclist = (car, w) => metresAgainst(w, car.conn?.out ?? car.e) != null;
function piecesAhead({ e, idx, conn, next, s, x, z }) {
  if (conn) return [{ e: conn.out, from: conn.poly.len - s }];
  const at = e.core.project(x, z).s;
  const from = idx === 0 ? -at : at - e.core.len;
  const pieces = [{ e, from }];
  if (isPass(next)) pieces.push({ e: next.out, from: from + e.core.len + next.poly.len });
  return pieces;
}
const mayMeetCyclist = ({ e, conn, next }) =>
  (conn ? [conn.out] : [e, isPass(next) && next.out]).some((q) => q?.counterLane);
function cyclistComing(car, others) {
  if (!mayMeetCyclist(car)) return null;
  let first = null;
  for (const { e, from } of piecesAhead(car))
    for (const w of others) {
      const metres = metresAgainst(w, e);
      if (metres == null) continue;
      const ahead = from + metres;
      const passed = ahead < -(car.len + w.len) / 2 - MEET.behind;
      if (passed || ahead > MEET.metres + MEET.seconds * (car.v + w.v)) continue;
      if (!first || ahead < first.ahead) first = { w, ahead };
    }
  return first;
}
function toTheRight({ e, idx, conn, wid }) {
  const street = conn?.out ?? e;
  const lane = street.lane[conn?.outIdx ?? idx];
  const { x, z } = lane.at(lane.len / 2);
  return clamp(street.hw - Math.abs(street.core.project(x, z).d) - wid / 2 - MEET.kerb, 0, MEET.most);
}
function paceToMeet(car, { w, ahead }) {
  const at = ({ x, z }) => w.e.core.project(x, z).d;
  const room = Math.abs(at(w) - (car.conn || car.e !== w.e ? 0 : at(car))) - (car.wid + w.wid) / 2;
  const metres = (Math.max(0, ahead - (car.len + w.len) / 2) * car.v) / Math.max(car.v + w.v, 1);
  return Math.hypot(Math.max(MEET.least, room * MEET.pace), Math.sqrt(2 * MEET.brake * metres));
}

const goesStraightOn = (c) => isPass(c) || c?.turn === 'straight';
const startsWith = (c, { e, idx }) => c.out === e && c.outIdx === idx;
const endsWith = (c, { e, idx }) => c.in === e && c.inIdx === idx;
const crossesOnAdvisoryLane = ({ conn: c }) =>
  !!c?.bike && (advisoryAt(c.in, c.inIdx, c.in.lane[c.inIdx].len) || advisoryAt(c.out, c.outIdx, 0));
function wayBeside(car, w) {
  const c = car.conn || car.next;
  const straight = goesStraightOn(c);
  if (w.conn && !isPass(w.conn)) {
    if (!crossesOnAdvisoryLane(w)) return null;
    if (!car.conn && startsWith(w.conn, car)) return car;
    if (!straight || w.conn.in !== c.in || w.conn.out !== c.out) return null;
    return { e: c.in, poly: c.poly, later: besideCarLane({ e: c.out, idx: c.outIdx }) };
  }
  if (!onAdvisoryLane(w)) return null;
  const { e, idx } = streetOf(w);
  const ahead = straight && startsWith(c, { e, idx });
  if (ahead || (car.conn && straight && endsWith(c, { e, idx }))) return { e, poly: e.lane[idx] };
  return !car.conn && car.e === e && car.idx === idx ? car : null;
}
const nearAdvisoryLane = ({ e, conn, next }) =>
  !!(conn ? conn.in.advisory || conn.out.advisory : e.advisory || (goesStraightOn(next) && next.out.advisory));

export function roomForCyclists(car, others, toTheMiddle = false) {
  let aside = 0;
  if (!nearAdvisoryLane(car)) return aside;
  const long = (w) => (car.len + w.len) / 2;
  for (const w of others) {
    const way = w.type === 'bike' && wayBeside(car, w);
    if (!way) continue;
    const ahead = (w.x - car.x) * Math.cos(car.h) + (w.z - car.z) * Math.sin(car.h);
    if (ahead < -long(w) - ASIDE.behind || ahead > long(w) + ASIDE.metres + ASIDE.seconds * car.v) continue;
    const tight = needsWholeStreet(w);
    if (tight && !toTheMiddle) continue;
    const between = Math.min(Math.abs(way.poly.project(w.x, w.z).d), way.later ?? Infinity) - (car.wid + w.wid) / 2;
    const free = ownHalf(way.e, car.wid) - (tight ? 0 : ASIDE.line);
    aside = Math.max(aside, Math.min(fullGap(way.e) + ASIDE.spare - between, free));
  }
  return aside;
}

export function learnerAside(P, others, lane) {
  if (!P.e || P.jx || !(P.e.advisory || P.e.counterLane || isPass(P.apConn))) return 0;
  const { x, z, h, v, len, wid, e, dir: idx, ln, apConn: next } = P;
  const poly = lane || e.lanes?.[idx]?.[ln] || e.lane[idx];
  const car = { x, z, h, v, len, wid, e, idx, conn: null, next, poly };
  return cyclistComing(car, others) ? -toTheRight(car) : roomForCyclists(car, others, true);
}

export function makeRoom(v, others, v0, dt, right = 0) {
  if (v.type !== 'car' || v.over || v.pull || v.siren) return v0;
  const coming = cyclistComing(v, others);
  moveAside(v, others, !!coming, dt, right);
  return coming && ridesAgainstOneWay(coming.w) ? Math.min(v0, paceToMeet(v, coming)) : v0;
}
function moveAside(v, others, meets, dt, right) {
  if (isPass(v.conn) && !meets) return;
  const want = meets ? -toTheRight(v) : roomForCyclists(v, others) || -right;
  if (!want && !v.aside) return;
  const inTurn = right || (v.conn && (meets || v.lo < 0));
  const slope = inTurn ? MEET.turns : meets ? MEET.slope : ASIDE.slope;
  const most = slope * v.v * dt;
  const step = clamp(want - v.lo, -most, most);
  v.lo += step;
  v.loH = -Math.atan2(step, Math.max(v.v * dt, 1e-3));
  v.aside = want !== 0 || v.lo !== 0;
}
