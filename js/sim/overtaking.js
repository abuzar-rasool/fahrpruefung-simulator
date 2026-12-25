import { heightAt } from '../core/levels.js';
import { limitNow } from '../core/map.js';
import { solidLines } from '../core/road-lines.js';
import { signalSide } from '../core/roundabouts.js';
import { SIM } from '../core/state.js';
import { clamp, hyp, ms } from '../core/util.js';
import { besideCarLane, needsWholeStreet } from './cyclist-room.js';

const ROOM = { town: 1.9, country: 2.4 };
const RIDES_AT = -0.55;
const FASTER = 2.5;
const LOOK_EVERY = 0.5;
const SIGNAL = 1;
const SIDEWAYS = { speed: 1.3, steep: 0.17, gain: 1.2 };
const PULL = { gain: 1.8, brake: -1.2 };
const AHEAD_BEFORE_BACK = 8;
const TOGETHER = 60;
const RODE_AWAY = 5;
const REHEARSAL = { step: 0.25, longest: 25 };
const BEFORE_JUNCTION = { town: 25, country: 50, seconds: 2.5 };
const SIGHT = { step: 12, country: 6, town: 1, turned: 0.2, eye: 1.2 };
const EDGE_ROOM = 0.5;
const LINE_ROOM = 0.1;
const COMING = { seconds: 2, faster: 1.05, learner: 1.2 };
const FOLLOW = { metres: 2, seconds: 1.2, behind: 3, brake: 2, spare: 1.5 };
const BEHIND = { car: 45, learner: 60 };
const UNDER_WAY = 0.3;
const AGAIN = 8;
const CROSSING = 6;
const TRAM_ASIDE = 9;
const POCKET = { apart: 0.3, step: 5 };

const isRider = (w) => w?.type === 'bike' && !w.situation && !w.dead && (w.carLane || needsWholeStreet(w));
const ridesAt = (w) => (w.carLane ? Math.max(w.lo, RIDES_AT) : -besideCarLane(w));
const country = (e) => e.kind === 'land';
const waysOn = (e, idx) =>
  ((idx === 0 ? e.nb : e.na).connMap?.[e.id] || []).filter((c) => !c.bike && !c.closed && !c.out.noAI);

const pockets = new WeakMap();
function turningLaneAt(way, lane) {
  if (way === lane) return Infinity;
  if (!pockets.has(way)) {
    let s = 0;
    while (s < way.len && lane.project(way.at(s).x, way.at(s).z).dist < POCKET.apart) s += POCKET.step;
    pockets.set(way, s);
  }
  return pockets.get(way);
}

const wayOver = (c, from) => ({ conn: c, poly: c.poly, from });
const wayAlong = (c, from) => ({ e: c.out, idx: c.outIdx, poly: c.out.lane[c.outIdx], from });
const endOf = ({ poly, from }) => from + poly.len;

function roadAhead(v, reach) {
  const parts = [v.conn ? wayOver(v.conn, -v.s) : { e: v.e, idx: v.idx, poly: v.poly, from: -v.s }];
  if (v.conn) parts.push(wayAlong(v.conn, endOf(parts[0])));
  const { e, idx } = parts.at(-1);
  const pocket = v.conn ? Infinity : turningLaneAt(v.poly, e.lane[idx]) - v.s;
  const only = (ways) => (ways.length === 1 ? ways[0] : null);
  let to = endOf(parts.at(-1));
  if (pocket < to) return { e, parts, to: pocket };
  let c = v.conn ? only(waysOn(e, idx)) : v.next;
  while (c?.node.type === 'pass' && to < reach) {
    parts.push(wayOver(c, to), wayAlong(c, to + c.poly.len));
    to = endOf(parts.at(-1));
    c = only(waysOn(c.out, c.outIdx));
  }
  return { e, parts, to };
}

function extended({ parts, to }, reach) {
  const all = [...parts];
  let end = to;
  while (end < reach) {
    const { e, idx } = all.at(-1);
    const c = waysOn(e, idx).find((way) => way.turn === 'straight');
    if (!c) break;
    all.push(wayOver(c, end), wayAlong(c, end + c.poly.len));
    end = endOf(all.at(-1));
  }
  return { parts: all, to: Math.min(end, reach) };
}

const partAt = (parts, d) => {
  let k = parts.length - 1;
  while (k > 0 && parts[k].from > d) k--;
  return parts[k];
};
const pointAt = (parts, d) => {
  const part = partAt(parts, d);
  return part.poly.at(clamp(d - part.from, 0, part.poly.len));
};
const openTo = (e) => e.hw + (country(e) ? SIGHT.country : (e.sw || 0) + SIGHT.town);

function streetMetre({ e, idx, poly, from }, d) {
  const s = clamp(d - from, 0, poly.len);
  return idx === 0 ? e.trimA + s : e.len - e.trimB - s;
}

function hasBridge(part, to) {
  if (!part.e?.levels || part.from > to) return false;
  const [a, b] = [streetMetre(part, 0), streetMetre(part, to)];
  return part.e.levels.some(([start, end]) => start < Math.max(a, b) && end > Math.min(a, b));
}

function hidesBehindCrest(parts, to) {
  if (!parts.some(({ e }) => e?.levels)) return false;
  const height = (d) => {
    const part = partAt(parts, d);
    return part.e ? heightAt(part.e, streetMetre(part, d)) : 0;
  };
  const [here, there] = [height(0), height(to)].map((h) => h + SIGHT.eye);
  for (let d = SIGHT.step; d < to; d += SIGHT.step) if (height(d) > here + ((there - here) * d) / to) return true;
  return false;
}

function seesAlong({ parts, to }) {
  if (parts.some((part) => hasBridge(part, to)) || hidesBehindCrest(parts, to)) return false;
  const a = pointAt(parts, 0);
  const b = pointAt(parts, to);
  const long = hyp(b.x - a.x, b.z - a.z);
  if (long < to * 0.95) return false;
  const [nx, nz] = [-(b.z - a.z) / long, (b.x - a.x) / long];
  let open = 0;
  for (let d = SIGHT.step; d < to; d += SIGHT.step) {
    const part = partAt(parts, d);
    const p = part.poly.at(d - part.from);
    if (part.e) open = openTo(part.e);
    if (Math.abs((p.x - a.x) * nx + (p.z - a.z) * nz) > open) return false;
    if (Math.abs(p.dx * nx + p.dz * nz) > SIGHT.turned) return false;
  }
  return true;
}

const quiet = (e) =>
  e.narrow == null && e.rail == null && !e.closure && !e.fstr && !e.bikeStreet && !e.school && !e.bumps;
const laneMetre = (e, idx, s) => (idx === 0 ? s - e.trimA : e.len - e.trimB - s);
const solidMiddle = (e, from, to) =>
  solidLines(e).some((line) => line.kind === 'centre' && line.from + e.trimA < to && line.to + e.trimA > from);

function leftRoom(e, idx) {
  if (e.oneway) return { own: e.hw * 2 - e.lw / 2 - EDGE_ROOM, across: 0 };
  const own = e.lw * (e.nl?.[idx] || 1) - e.lw / 2 - LINE_ROOM;
  const open = !e.cs && !e.median && Math.max(...(e.nl || [1])) === 1;
  return { own, across: open ? e.lw + LINE_ROOM - EDGE_ROOM : 0 };
}

const LANE_STEP = 4;
function bendsInwards({ e, idx, poly }, from, to) {
  const outwards = (s) => {
    const p = poly.at(s);
    return e.core.project(p.x, p.z).d * (idx === 0 ? 1 : -1);
  };
  let widest = -Infinity;
  let least = Infinity;
  for (let s = 0; s < poly.len + LANE_STEP; s += LANE_STEP) {
    widest = Math.max(widest, outwards(Math.min(s, poly.len)));
    if (s >= from && s - LANE_STEP < to) least = Math.min(least, outwards(Math.min(s, to)));
  }
  return widest - least;
}

function wayPast(road, { want, limit, rural }, half, metres, spare) {
  let across = false;
  for (const part of road.parts) {
    const { e, idx, poly, from } = part;
    if (!e || from > metres + spare) continue;
    if (!quiet(e) || e.limit < limit || country(e) !== rural) return null;
    if (e.zebra != null) {
      const zebra = from + laneMetre(e, idx, e.zebra);
      if (zebra > -half && zebra < metres + spare) return null;
    }
    if (from > metres) continue;
    const room = leftRoom(e, idx);
    const [start, end] = [clamp(-from, 0, poly.len), clamp(metres - from, 0, poly.len)];
    const own = room.own - bendsInwards(part, start, end);
    if (want + half <= own) continue;
    const [a, b] = [start, end].map((s) => (idx === 0 ? e.trimA + s : e.len - e.trimB - s));
    if (want + half > own + room.across || solidMiddle(e, Math.min(a, b), Math.max(a, b))) return null;
    across = true;
  }
  return { across };
}

function sideStep(at, want, speed, dt) {
  const left = want - at.lo;
  const top = Math.min(SIDEWAYS.speed, SIDEWAYS.steep * speed, Math.sqrt(2 * SIDEWAYS.gain * Math.abs(left)));
  at.q += clamp(Math.sign(left) * top - at.q, -SIDEWAYS.gain * dt, SIDEWAYS.gain * dt);
  at.lo += at.q * dt;
}

function closingPace(at, want, gap, pace, speed) {
  const left = want - at.lo;
  if (left < 0.15 || gap < 0) return Infinity;
  const seconds = left / Math.min(SIDEWAYS.speed, SIDEWAYS.steep * Math.max(speed, 3)) + 0.6;
  return pace + Math.max(0, gap - 2) / seconds;
}

const metresAhead = (v, w) => {
  const h = v.h - (v.loH || 0);
  return (w.x - v.x) * Math.cos(h) + (w.z - v.z) * Math.sin(h);
};
const riderPace = (w) => Math.max(w.v, w.vb);

function ridersFrom(TR, v, w) {
  const further = (W) => metresAhead(v, W) - metresAhead(v, w);
  const others = TR.veh.filter(
    (W) => W.e === w.e && W.idx === w.idx && !W.conn && isRider(W) && further(W) > 0 && further(W) < TOGETHER,
  );
  return [w, ...others.sort((a, b) => further(a) - further(b))];
}

function rehearse(v, riders, v0, want, wait) {
  const { step } = REHEARSAL;
  const at = { lo: v.lo, q: v.over?.q || 0 };
  const w = riders[0];
  const beside = (v.len + w.len) / 2;
  const allOfThem = metresAhead(v, riders.at(-1)) - metresAhead(v, w);
  const pace = Math.max(...riders.map(riderPace));
  let speed = clamp(v.v + v.acc * wait, Math.min(v.v, pace), Math.max(v.v, v0));
  let metres = ((v.v + speed) / 2) * wait;
  let ahead = metresAhead(v, w) + pace * wait - metres;
  let back = false;
  for (let t = wait + step; t < REHEARSAL.longest; t += step) {
    const top = back ? v0 : Math.min(v0, closingPace(at, want, ahead - beside, pace, speed));
    speed = Math.max(0, speed + PULL.gain * Math.max(PULL.brake, 1 - (speed / top) ** 4) * step);
    sideStep(at, back ? 0 : want, speed, step);
    metres += speed * step;
    ahead += (pace - speed) * step;
    back ||= ahead + allOfThem < -(beside + AHEAD_BEFORE_BACK);
    if (back && at.lo < 0.2) return { seconds: t, metres, speed };
  }
  return null;
}

function comingAt(W, parts) {
  if (W.conn == null) {
    const same = parts.find((p) => p.e === W.e && p.idx !== W.idx);
    if (same) return same.from + (1 - W.s / W.poly.len) * same.poly.len;
  }
  let c = W.conn || W.next;
  let way = W.poly.len - W.s + (W.conn || !c ? 0 : c.poly.len);
  for (let k = 0; c && k < 3; k++) {
    const { out, outIdx } = c;
    const part = parts.find((p) => p.e === out && p.idx !== outIdx);
    if (part) return part.from + part.poly.len + way;
    const then = W.after;
    if (!then?.c || then.e !== out || k > 0) return null;
    way += out.lane[outIdx].len + then.c.poly.len;
    c = then.c;
  }
  return null;
}

function goingAt(W, parts) {
  const part = parts.find((p) => (W.conn ? p.conn === W.conn : p.e === W.e && p.idx === W.idx));
  return part ? part.from + W.s : null;
}

function tramComes(TR, v, run, limit, share) {
  const front = run.metres + v.len / 2;
  const h = v.h - (v.loH || 0);
  return TR.trams.some((m) => {
    const cos = Math.cos(m.h - h);
    const aside = (m.z - v.z) * Math.cos(h) - (m.x - v.x) * Math.sin(h);
    if (Math.abs(cos) < 0.7 || Math.abs(aside) > TRAM_ASIDE) return false;
    const ahead = metresAhead(v, m);
    if (ahead < 0) return cos > 0 && ahead > -BEHIND.car;
    const speed = Math.max(m.v, limit);
    return ahead < front + speed * run.seconds + share * COMING.seconds * (speed + run.speed);
  });
}

const onTheWay = ({ x, z }, parts) => parts.some(({ poly }) => poly.project(x, z).dist < CROSSING);

const roomBehind = (run, share) => ((1 + share) / 2) * (FOLLOW.metres + FOLLOW.seconds * run.speed);

function roadFree(TR, v, riders, road, run, across, limit, share) {
  const front = run.metres + v.len / 2;
  const meets = (d, half, speed) =>
    d - half - front < speed * run.seconds + share * COMING.seconds * (speed + run.speed);
  const inTheWay = (d, half, speed) => d - half + 0.8 * speed * run.seconds < front + roomBehind(run, share);
  const rider = metresAhead(v, riders[0]);
  for (const W of TR.veh) {
    if (W === v || riders.includes(W) || W.isGhost) continue;
    const half = W.len / 2;
    const going = goingAt(W, road.parts);
    if (W.type === 'bike' && !W.carLane && (going == null || !needsWholeStreet(W))) continue;
    if (going != null) {
      if (going < 0 && going > -BEHIND.car && (W.over || Math.abs(W.lo) > 1)) return false;
      if (going > 0 && going < rider) return false;
      if (going > rider && inTheWay(going, half, W.v)) return false;
      continue;
    }
    if (!across) continue;
    const coming = comingAt(W, road.parts);
    if (coming == null || coming < -half) continue;
    if (meets(coming, half, Math.max(W.v, limit * COMING.faster))) return false;
  }
  return !TR.peds.some((p) => p.onRoad && hyp(p.x - v.x, p.z - v.z) < front && onTheWay(p, road.parts));
}

function learnerClear(v, w, P, run, limit, share) {
  if (!P || v.isGhost) return true;
  const ahead = metresAhead(v, P);
  const h = v.h - (v.loH || 0);
  const left = (P.x - v.x) * Math.sin(h) - (P.z - v.z) * Math.cos(h) + v.lo;
  const same = Math.cos(P.h - h) > 0.9;
  const front = run.metres + v.len / 2;
  if (ahead < 0) return ahead < -BEHIND.learner || !same || left < 1.2;
  const inLane = same && Math.abs(left) < 1.2 && !P.jx;
  if (inLane && ahead > metresAhead(v, w))
    return ahead - P.len / 2 + 0.6 * P.v * run.seconds > front + 2 * roomBehind(run, share);
  const speed = Math.max(P.v, limit * COMING.learner);
  const away = hyp(P.x - v.x, P.z - v.z) - P.len / 2 - front;
  return away > speed * run.seconds + share * COMING.seconds * (speed + run.speed);
}

function planned(v, riders) {
  const rural = country(v.e);
  const want = Math.max(...riders.map(ridesAt)) + (v.wid + riders[0].wid) / 2 + (rural ? ROOM.country : ROOM.town);
  return { riders, want, rural, limit: v.e.limit };
}

function mayPass(TR, v, riders, v0, wait, share = 1) {
  const plan = v.over || planned(v, riders);
  const run = rehearse(v, riders, v0, plan.want, wait);
  if (!run) return null;
  const spare = share * Math.max(BEFORE_JUNCTION[plan.rural ? 'country' : 'town'], BEFORE_JUNCTION.seconds * run.speed);
  const reach = run.metres + spare + v.len / 2;
  const road = roadAhead(v, reach);
  if (road.to < reach) return null;
  const way = wayPast(road, plan, v.wid / 2, run.metres, spare);
  if (!way) return null;
  if (TR.siren || (TR.bus && road.parts.some((p) => p.e === TR.bus.e))) return null;
  const limit = ms(limitNow(road.e, SIM.env));
  const sight = run.metres + (way.across ? limit * run.seconds : spare);
  if (share === 1 && !seesAlong(extended(road, sight))) return null;
  if (!learnerClear(v, riders[0], TR.player, run, limit, share)) return null;
  if (TR.trams.length && tramComes(TR, v, run, limit, share)) return null;
  if (!roadFree(TR, v, riders, road, run, way.across, limit, share)) return null;
  return plan;
}

function considers(TR, v, v0) {
  const w = v.lead;
  if (v.type !== 'car' || !isRider(w) || v.conn || w.conn || TR.time < (v.overT || 0)) return;
  if (v.situation || v.pull || v.siren || v.waiting || v.sb > 0) return;
  if (v0 < riderPace(w) + FASTER || w.v < 2 || Math.cos(w.h - v.h) < 0.9) return;
  v.overT = TR.time + LOOK_EVERY;
  const all = ridersFrom(TR, v, w);
  let plan = null;
  for (let n = 1; !plan && n <= all.length; n++) plan = mayPass(TR, v, all.slice(0, n), v0, SIGNAL);
  if (plan) v.over = { ...plan, from: metresAhead(v, w), q: 0, st: 'signal', t: 0, backAt: Infinity };
}

function staysBehind(TR, v, v0, gap) {
  const O = v.over;
  const closing = v.v - O.riders[0].v;
  if (gap < 2 + (Math.max(0, closing) * closing) / 4 || TR.time < v.overT) return false;
  v.overT = TR.time + LOOK_EVERY;
  return !mayPass(TR, v, O.riders, v0, O.st === 'signal' ? SIGNAL - O.t : 0, UNDER_WAY);
}

export function overtakeStep(TR, v, v0, dt) {
  if (!v.over) considers(TR, v, v0);
  const O = v.over;
  if (!O) return v0;
  O.t += dt;
  const [w, last] = [O.riders[0], O.riders.at(-1)];
  const ahead = metresAhead(v, w);
  const beside = (v.len + w.len) / 2;
  const gap = ahead - beside;
  const toLast = metresAhead(v, last) + beside + AHEAD_BEFORE_BACK;
  const past = toLast < 0;
  const rodeAway = ahead > O.from + RODE_AWAY;
  if (O.st !== 'back' && (past || w.dead || rodeAway || staysBehind(TR, v, v0, gap))) {
    if (!past) v.overT = TR.time + AGAIN;
    if (O.st === 'signal') {
      v.over = null;
      return v0;
    }
    O.st = 'back';
  } else if (O.st === 'signal' && O.t >= SIGNAL) O.st = 'out';
  if (O.st !== 'back') O.backAt = (toLast / Math.max(1.5, v.v - w.v)) * v.v;
  if (O.st !== 'signal') {
    const at = { lo: v.lo, q: O.q };
    sideStep(at, O.st === 'back' ? 0 : O.want, v.v, dt);
    O.q = at.q;
    v.lo = at.lo;
    v.loH = -Math.atan2(at.q, Math.max(v.v, 1));
  }
  if (O.st === 'back') {
    if (Math.abs(v.lo) < 0.03) {
      Object.assign(v, { over: null, lo: 0, loH: 0, ind: v.conn ? signalSide(v.conn) : v.ind });
      return v0;
    }
    v.ind = 1;
    return gap > 0 ? Math.min(v0, Math.max(w.v / 2, w.v + (gap - FOLLOW.behind - (v.T || 1.3) * w.v) / 3)) : v0;
  }
  v.ind = O.want - v.lo > 0.3 ? -1 : 0;
  return O.st === 'signal' ? v0 : Math.min(v0, closingPace({ lo: v.lo }, O.want, gap, w.v, v.v));
}

export function calmBrake({ over, v, lead, leadGap }, acc) {
  if (over?.st !== 'back' || !over.riders.includes(lead)) return acc;
  const closing = Math.max(0, v - lead.v);
  const needed = closing ** 2 / (2 * Math.max(0.5, leadGap - FOLLOW.metres));
  return Math.max(acc, -Math.max(FOLLOW.brake, FOLLOW.spare * needed));
}

export function offsetAhead(v, d) {
  const O = v.over;
  const change = 3 * Math.max(v.v, 4);
  if (O.st === 'signal') return v.lo;
  if (O.st === 'back') return v.lo * Math.max(0, 1 - d / change);
  if (d > O.backAt) return O.want * Math.max(0, 1 - (d - O.backAt) / change);
  return v.lo + (O.want - v.lo) * Math.min(1, d / change);
}
