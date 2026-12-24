import { isAdvisory } from '../core/cycle-lanes.js';
import { clamp } from '../core/util.js';

export const BIKE_GAP = { town: 1.5, rural: 2, lane: 0.7 };
const ASIDE = { spare: 0.2, line: 0.1, metres: 12, seconds: 3, behind: 2, slope: 0.025 };
const FOLLOW = { car: 1.8, rides: 1, ahead: 1 };

export const outOfTown = (e) => !!e && e.kind === 'land';
export const inCycleLane = (w) => !w.carLane || (w.cycleLo != null && w.lo - w.cycleLo < 0.3);
export const isPass = (c) => c?.node.type === 'pass';
const streetOf = ({ conn: c, e, idx, s }) => (c ? { e: c.in, idx: c.inIdx, s: c.in.lane[c.inIdx].len } : { e, idx, s });

export function onAdvisoryLane(w) {
  if (!inCycleLane(w) || (w.conn && !isPass(w.conn))) return false;
  const { e, idx, s } = streetOf(w);
  return !!e?.advisory && isAdvisory(e, idx, idx === 0 ? e.trimA + s : e.len - e.trimB - s);
}
export const bikeGapNeed = (e, w) =>
  inCycleLane(w) && !onAdvisoryLane(w) ? BIKE_GAP.lane : outOfTown(e) ? BIKE_GAP.rural : BIKE_GAP.town;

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

function advisoryAhead({ e, idx, poly, next }) {
  const ways = [];
  if (e.advisory) ways.push({ e, idx, poly });
  if (isPass(next) && next.out.advisory) ways.push({ e: next.out, idx: next.outIdx, poly: next.out.lane[next.outIdx] });
  return ways;
}

export function roomForCyclists(car, others, toTheMiddle = false) {
  let aside = 0;
  const ways = advisoryAhead(car);
  if (!ways.length) return aside;
  const long = (w) => (car.len + w.len) / 2;
  for (const w of others) {
    if (w.type !== 'bike' || !onAdvisoryLane(w)) continue;
    const at = streetOf(w);
    const way = ways.find(({ e, idx }) => e === at.e && idx === at.idx);
    if (!way) continue;
    const ahead = (w.x - car.x) * Math.cos(car.h) + (w.z - car.z) * Math.sin(car.h);
    if (ahead < -long(w) - ASIDE.behind || ahead > long(w) + ASIDE.metres + ASIDE.seconds * car.v) continue;
    const tight = needsWholeStreet(w);
    if (tight && !toTheMiddle) continue;
    const between = Math.abs(way.poly.project(w.x, w.z).d) - (car.wid + w.wid) / 2;
    const free = ownHalf(way.e, car.wid) - (tight ? 0 : ASIDE.line);
    aside = Math.max(aside, Math.min(bikeGapNeed(way.e, w) + ASIDE.spare - between, free));
  }
  return aside;
}

export function learnerAside(P, others, lane) {
  if (!P.e || P.jx || !(P.e.advisory || isPass(P.apConn))) return 0;
  const { x, z, h, v, len, wid, e, dir: idx, ln, apConn: next } = P;
  const poly = lane || e.lanes?.[idx]?.[ln] || e.lane[idx];
  return roomForCyclists({ x, z, h, v, len, wid, e, idx, next, poly }, others, true);
}

export function makeRoom(v, others, dt) {
  if (v.type !== 'car' || v.over || v.pull || v.siren || isPass(v.conn)) return;
  const want = v.conn ? 0 : roomForCyclists(v, others);
  if (!want && !v.aside) return;
  const most = ASIDE.slope * v.v * dt;
  const step = clamp(want - v.lo, -most, most);
  v.lo += step;
  v.loH = -Math.atan2(step, Math.max(v.v * dt, 1e-3));
  v.aside = want > 0 || v.lo > 0;
}
