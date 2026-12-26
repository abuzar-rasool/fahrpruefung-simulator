import { MAP, cityFacts, realTown } from '../core/map.js';
import { TRAM, findZones, hasLight, hasTracks, paceOn, pathOf, redFor, tramways, zonesOn } from '../core/tramways.js';
import { clamp, hyp, ms, mulberry32 } from '../core/util.js';
import { boxGap, endNode, laneS, mayVanish } from './traffic.js';
import { callPassengers, letPassengersOut, passengersBusy, passengersGiveUp, stepOut } from './tram-passengers.js';

export const TRAMS = { net: null, rng: null, drives: 0, list: [], lookT: 0, nextId: 0, job: null };

const RING = {
  near: 45,
  far: 450,
  gone: 560,
  prepared: 800,
  perKm: 1.1,
  most: 4,
  every: 1.5,
  apart: 160,
  tries: 14,
  room: 6,
};
const LENGTHS = [5, 7];
const ACC = 1;
const BRAKE = { soft: 1, hard: 2.7 };
const AHEAD = 140;
const HALF = TRAM.wid / 2;
const LINE_ROOM = 1.5;
const TOGETHER = 12;
const STOP = { doorsAfter: 0.8, doorTime: 1.2, stays: 18, longest: 45, near: 0.35 };
const PATIENCE = { tail: 40, gap: 25, light: 25, wholeCycle: 42, learner: 70 };
const SHORT_OF_MOUTH = 12;

const lengthOf = (t) => t.count * TRAM.module;
const tailOf = (t) => t.u - lengthOf(t);
const poly = (part) => part.line.poly;

function partAt(t, u) {
  const { route } = t;
  let k = route.length - 1;
  while (k > 0 && route[k].u0 > u) k--;
  return route[k];
}
export function trackPoint(t, u) {
  const part = partAt(t, u);
  return poly(part).at(u - part.u0);
}
export const partOf = (t) => {
  const part = partAt(t, t.u);
  return { line: part.line, s: t.u - part.u0 };
};
function paceAt(t, u) {
  const part = partAt(t, u);
  const { v, step } = part.line.pace;
  return v[clamp(Math.round((u - part.u0) / step), 0, v.length - 1)];
}
function levelAtTrack(t, u) {
  const part = partAt(t, u);
  const { level, step } = part.line.pace;
  return level[clamp(Math.round((u - part.u0) / step), 0, level.length - 1)];
}

function pose(t) {
  let front = trackPoint(t, t.u);
  t.mods.forEach((m, k) => {
    const middle = t.u - (k + 0.5) * TRAM.module;
    const rear = trackPoint(t, t.u - (k + 1) * TRAM.module);
    Object.assign(m, {
      x: (front.x + rear.x) / 2,
      z: (front.z + rear.z) / 2,
      h: Math.atan2(front.z - rear.z, front.x - rear.x),
      v: t.v,
      lv: levelAtTrack(t, middle),
      brake: t.acc < -0.5 || t.v < 0.1,
    });
    front = rear;
  });
}

function addPart(t, line, u0) {
  t.route.push({ line, u0 });
  paceOn(MAP, line);
  for (const zone of zonesOn(MAP, TRAMS.net, line))
    t.zones.push({ zone, base: u0, u0: u0 + zone.s0, u1: u0 + zone.s1, hold: u0 + zone.hold, claimed: 0 });
  for (const stop of line.stops) t.stops.push({ ...stop, u: u0 + stop.s, line });
}

const open = (line) => {
  zonesOn(MAP, TRAMS.net, line);
  return !line.closed;
};
function reach(line, left) {
  if (left <= 0 || !open(line)) return 0;
  return line.poly.len + Math.max(0, ...line.next.map((next) => reach(next, left - line.poly.len)));
}
const GOES_ON = 300;
function nextLine(line) {
  const ways = line.next.filter(open).map((next) => ({ next, far: reach(next, GOES_ON) }));
  const long = ways.filter((w) => w.far >= GOES_ON);
  const pool = long.length ? long : ways.filter((w) => w.far === Math.max(...ways.map((q) => q.far)));
  return pool.length ? pool[Math.floor(TRAMS.rng() * pool.length)].next : null;
}
function extend(t) {
  while (!t.ends) {
    const last = t.route.at(-1);
    const end = last.u0 + poly(last).len;
    if (end > t.u + AHEAD) break;
    const next = nextLine(last.line);
    if (next) addPart(t, next, end);
    else t.ends = end;
  }
  const tail = tailOf(t);
  while (t.route.length > 1 && t.route[1].u0 < tail - 1) t.route.shift();
  while (t.zones.length && t.zones[0].u1 < tail - 2) t.zones.shift();
}

function stopFront(t, q) {
  if (q.front != null) return q.front;
  const half = lengthOf(t) / 2;
  let front = q.u + half;
  const behind = t.zones.filter((z) => z.u1 <= q.u).at(-1);
  if (behind && front - 2 * half < behind.u1 + 1) front = Math.min(behind.u1 + 1 + 2 * half, q.u + half * 1.7);
  const ahead = t.zones.find((z) => z.u1 > q.u);
  if (ahead) front = Math.min(front, ahead.hold - LINE_ROOM);
  if (t.ends) front = Math.min(front, t.ends - 1);
  if (front < q.u + 2 || q.u < t.u + 40) q.front = front;
  return front;
}

function easeTo(v, room, end) {
  if (room <= 0.05) return v > end ? -BRAKE.hard : 0;
  const allowed = Math.sqrt(end * end + 2 * BRAKE.soft * room);
  const need = (end * end - v * v) / (2 * room);
  const free = clamp((allowed - v) / 0.6, 0, 1);
  return need + (ACC - need) * free;
}

function paceLimit(t) {
  let slowest = Infinity;
  for (let u = t.u; u > tailOf(t); u -= 4) slowest = Math.min(slowest, paceAt(t, u));
  let acc = v0Acc(t.v, slowest);
  const look = Math.min(AHEAD - 10, (t.v * t.v) / 2 + 8);
  for (let d = 4; d <= look; d += 4) {
    const v = paceAt(t, t.u + d);
    if (v < t.v + 1) acc = Math.min(acc, easeTo(t.v, d, v));
  }
  return acc;
}
const v0Acc = (v, v0) => clamp((v0 - v) / 1.2, -BRAKE.soft, ACC);

function timetable(t, upTo) {
  const step = 3;
  const times = [0];
  let v = t.v;
  let time = 0;
  for (let u = t.u; u < upTo; u += step) {
    const next = Math.min(Math.sqrt(v * v + 2 * ACC * step), Math.max(v, paceAt(t, Math.min(u, t.u + AHEAD - 10))));
    const back = paceAt(t, u - lengthOf(t) / 2);
    const pace = Math.max(1, Math.min(next, back + 0.5));
    time += step / Math.max(0.5, (v + pace) / 2);
    v = pace;
    times.push(time);
  }
  return (u) => times[clamp(Math.ceil((u - t.u) / step), 0, times.length - 1)];
}

const usesWay = (W, m) => W.isPlayer || W.isGhost || !!m.conn || m.ways.has(W.e === m.e && !W.conn ? W.poly : m.path);
export function wayOf(W, m) {
  const half = W.len / 2;
  if (W.isPlayer) {
    if (W.jx) return W.conn && (W.conn === m.conn || W.conn.poly === m.path) ? m.p0 - W.s - half : null;
    if (!W.e) return null;
    if (!m.conn) return W.e === m.e && W.dir === m.idx ? m.p0 - laneS(W.e, W.dir, W.es) - half : null;
    return m.conn.in === W.e && m.conn.inIdx === W.dir && W.apNode === m.node ? W.apDist + m.p0 : null;
  }
  if (!usesWay(W, m)) return null;
  const here = pathOf(W);
  if (here === m.path) return m.p0 - W.s - half;
  if (!here) return null;
  const left = W.poly.len - W.s - half;
  if (m.conn) return W.next === m.conn && !W.conn ? left + m.p0 : null;
  if (W.conn) return W.conn.out === m.e && W.conn.outIdx === m.idx ? left + m.p0 : null;
  return W.next?.out === m.e && W.next.outIdx === m.idx ? left + W.next.poly.len + m.p0 : null;
}
export const canStop = (W, room, brake = 3) => room > (W.v * W.v) / (2 * brake) + W.v * 0.4;
const usersOf = (TR) => (TR.player ? [TR.player, ...TR.veh] : TR.veh);

function blocksMeet(t, W, m, leave, red) {
  const room = wayOf(W, m);
  if (room == null) return false;
  const across = room + (m.p1 - m.p0) + W.len;
  if (across < 0) return false;
  if (room < 0.3) return !m.conn || W.v < 0.5 || across / W.v > 4;
  if (W.v < 0.5) return false;
  if (!canStop(W, room)) return true;
  if (m.rule || red) return false;
  const soon = room / Math.max(W.v, 3) < leave + 1.5;
  const askable = !hasLight(m) && t.waited > (W.isPlayer ? PATIENCE.learner : PATIENCE.gap);
  return soon && !askable;
}
const staysRed = (m, time, enter, leave) => {
  const from = Math.max(0, enter - 1.5);
  return redFor(m, time + from, leave - from + 1);
};
function goesWithoutRed(t, m, P) {
  const { node } = m.signals[0];
  const seen = P && hyp(P.x - node.x, P.z - node.z) < 90 + P.v * 4;
  return t.waited > (seen ? PATIENCE.wholeCycle : PATIENCE.light);
}
function mayEnter(t, group, TR) {
  const last = group.at(-1);
  const when = timetable(t, last.u1 + lengthOf(t) + 4);
  const users = usersOf(TR).filter((W) => hyp(W.x - t.mods[0].x, W.z - t.mods[0].z) < 170);
  t.heldBy = null;
  return group.every((z) =>
    z.zone.meets.every((m) => {
      const leave = when(z.base + m.s1 + lengthOf(t) + 1);
      const lit = !m.rule && hasLight(m);
      const red = lit && staysRed(m, TR.time, when(z.base + m.s0), leave);
      if (lit && !red && !goesWithoutRed(t, m, TR.player)) return false;
      t.heldBy = users.find((W) => blocksMeet(t, W, m, leave, red)) || null;
      return !t.heldBy;
    }),
  );
}
const FIRST_CAR = 6;
const waysOut = (e, idx) =>
  (endNode(e, idx).connMap?.[e.id] || []).filter((c) => c.inIdx === idx && !c.bike && !c.closed);
function whereCrossed(zone, c) {
  const mouth = zone.byPath.get(c.out.lane[c.outIdx]);
  return Math.min(zone.byPath.get(c.poly)?.s0 ?? Infinity, mouth?.p0 < SHORT_OF_MOUTH ? mouth.s0 : Infinity);
}
function carsLeaveOver(behind, ahead) {
  const ways = ahead.meets.flatMap(({ conn, e, idx, p1 }) => {
    if (conn) return [conn];
    return p1 < e.lane[idx].len - FIRST_CAR ? [] : waysOut(e, idx);
  });
  return ways.some((c) => whereCrossed(behind, c) < Infinity);
}
function groupFrom(t, k) {
  const group = [t.zones[k]];
  while (group.length < 5 && t.zones[k + group.length]) {
    const last = group.at(-1);
    const next = t.zones[k + group.length];
    const gap = next.hold - last.u1;
    const tailClears = group.length < 3 && (t.waited < PATIENCE.tail || carsLeaveOver(last.zone, next.zone));
    if (gap > (tailClears ? lengthOf(t) + 1 : TOGETHER)) break;
    const between = t.stops.find((q) => stopFront(t, q) > group.at(-1).u1 && stopFront(t, q) < next.u0);
    if (between) break;
    group.push(next);
  }
  return group;
}
function standsOnTrack(t, W, from, to) {
  for (let u = from; u <= to; u += 1) {
    const { x, z } = trackPoint(t, u);
    if (boxGap(W, x, z) < HALF + 0.12) return true;
  }
  return false;
}
function shutsIn(t, W, taken) {
  const idx = W.isPlayer ? W.dir : W.idx;
  if (!W.e || W.conn || W.jx) return false;
  return taken.some(({ zone, base }) => {
    const m = zone.byPath.get(W.e.lane[idx]);
    if (!m || !standsOnTrack(t, W, base + m.s0, base + m.s1)) return false;
    const crosses = (c) => taken.some((q) => q.base + whereCrossed(q.zone, c) < base + m.s0);
    return m.most < 0 || waysOut(W.e, idx).some(crosses);
  });
}
function lookAgain(t, TR) {
  if (t.v > 2 || t.at) return;
  const taken = t.zones.filter((z) => z.claimed && z.u0 > t.u);
  if (taken.length && usersOf(TR).some((W) => shutsIn(t, W, taken))) for (const z of taken) z.claimed = 0;
}
function zoneLimit(t, dt, TR) {
  lookAgain(t, TR);
  const k = t.zones.findIndex((z) => !z.claimed && z.u1 > t.u);
  if (k < 0) return ACC;
  const z = t.zones[k];
  const room = z.hold - LINE_ROOM - t.u;
  if (t.ends && t.ends < z.u1 + lengthOf(t)) {
    t.ended = room < 1;
    return easeTo(t.v, Math.max(0, room), 0);
  }
  const stop = t.stops[0];
  const stopsFirst = !!stop && stopFront(t, stop) < z.u0 && !t.leaving;
  if (!stopsFirst && room < (t.v * t.v) / (2 * BRAKE.soft) + t.v * 4 + 10) {
    if (t.v < 0.3) t.waited += dt;
    t.checkT -= dt;
    if (t.checkT <= 0) {
      t.checkT = 0.2;
      const group = groupFrom(t, k);
      if (mayEnter(t, group, TR)) {
        for (const q of group) q.claimed = TR.time;
        t.waited = 0;
        return ACC;
      }
    }
  }
  return easeTo(t.v, Math.max(0, room), 0);
}

const SEEN = { d: 0, lv: 0, W: null };
const GRIP = 5;
function willBeThere(W, x, z, seconds) {
  const c = Math.cos(W.h);
  const s = Math.sin(W.h);
  const along = (x - W.x) * c + (z - W.z) * s - W.len / 2 - HALF;
  if (along < 0 || canStop(W, along, GRIP)) return false;
  const move = Math.max(0, W.v * seconds);
  return boxGap({ x: W.x + c * move, z: W.z + s * move, h: W.h, len: W.len, wid: W.wid }, x, z) < HALF + 0.3;
}
function inTheWay(t, TR) {
  const range = Math.min(AHEAD - 12, (t.v * t.v) / (2 * BRAKE.soft) + 14);
  const head = t.mods[0];
  const near = (W) => hyp(W.x - head.x, W.z - head.z) < range + 14;
  const users = usersOf(TR).filter(near);
  if (TR.bus?.st === 'go' && near(TR.bus)) users.push(TR.bus);
  const peds = TR.peds.filter((p) => p.onRoad && near(p));
  const trams = TRAMS.list.filter((o) => o !== t && o.mods.some(near));
  t.held = [];
  SEEN.W = null;
  for (let d = 0.6; d < range; d += 2) {
    if (t.ends && t.u + d > t.ends) break;
    const q = trackPoint(t, t.u + d);
    const lv = levelAtTrack(t, t.u + d);
    const found = (W, speed = 0) => Object.assign(SEEN, { d, lv: speed, W });
    for (const W of users) {
      if ((W.lv || 0) !== lv) continue;
      const cos = Math.cos(W.h) * q.dx + Math.sin(W.h) * q.dz;
      if (boxGap(W, q.x, q.z) < HALF + 0.12) {
        const leaves = Math.abs(cos) < 0.7 && W.v > 2 && d / Math.max(t.v, 2) > (W.len + 3) / W.v;
        if (!leaves) return found(W, W.v * Math.max(0, cos));
      } else if (cos < 0.7 && W.v > 1 && willBeThere(W, q.x, q.z, d / Math.max(t.v, 3))) return found(W);
    }
    for (const p of peds) if (boxGap(p, q.x, q.z) < HALF + 0.5) return found(p);
    for (const o of trams) {
      if (o.mods.some((m) => m.lv === lv && boxGap(m, q.x, q.z) < HALF + 0.05)) {
        const m = o.mods.at(-1);
        return found(m, o.v * Math.max(0, Math.cos(m.h) * q.dx + Math.sin(m.h) * q.dz));
      }
      if (o.held.some((h) => h.lv === lv && hyp(h.x - q.x, h.z - q.z) < TRAM.wid)) return found(o.mods[0]);
    }
    t.held.push({ x: q.x, z: q.z, lv });
  }
  return null;
}
function leadLimit(t, TR) {
  const seen = inTheWay(t, TR);
  t.lead = seen?.W || null;
  if (!seen) return ACC;
  const room = seen.d - 1.8;
  if (room <= 0.1) return t.v > seen.lv ? -BRAKE.hard : v0Acc(t.v, seen.lv);
  return easeTo(t.v, room, Math.min(seen.lv, t.v));
}

function nextStop(t) {
  while (t.stops.length && !t.at && stopFront(t, t.stops[0]) < t.u + (t.v * t.v) / (2 * BRAKE.soft) - 0.5)
    t.stops.shift();
  return t.stops[0] || null;
}
function stopLimit(t) {
  if (t.leaving) return ACC;
  const q = nextStop(t);
  if (!q) return ACC;
  return easeTo(t.v, Math.max(0, stopFront(t, q) - t.u), 0);
}
function serveStop(t, dt) {
  const q = t.stops[0];
  if (!t.at) {
    if (q && !t.leaving && t.v < 0.12 && Math.abs(stopFront(t, q) - t.u) < STOP.near)
      Object.assign(t, { at: q, stood: 0, v: 0 });
    else {
      if (q) callPassengers(t, q, TRAMS.rng);
      return;
    }
  }
  t.stood += dt;
  const busy = passengersBusy(t);
  const shut = t.stood > STOP.longest || (t.stood > STOP.stays && !busy);
  if (t.stood > STOP.doorsAfter && !shut && !t.closing) {
    if (!t.doors) letPassengersOut(t, TRAMS.rng);
    t.doors = Math.min(1, t.doors + dt / STOP.doorTime);
    t.openFor += dt;
    stepOut(t, dt);
  } else if (shut || t.closing) {
    t.closing = true;
    t.doors = Math.max(0, t.doors - dt / STOP.doorTime);
    t.leaving = t.doors < 0.4;
    if (!t.doors) {
      passengersGiveUp(t);
      Object.assign(t, { at: null, closing: false, openFor: 0, waited: 0 });
      t.stops.shift();
    }
  }
}

function drive(t, dt, TR) {
  extend(t);
  serveStop(t, dt);
  const seen = leadLimit(t, TR);
  const zones = zoneLimit(t, dt, TR);
  const plan = Math.min(
    paceLimit(t),
    zones,
    stopLimit(t),
    t.ends ? easeTo(t.v, Math.max(0, t.ends - 0.5 - t.u), 0) : ACC,
  );
  let acc = Math.min(plan, seen);
  if (t.at) acc = -BRAKE.soft;
  t.acc = clamp(acc, -BRAKE.hard, ACC);
  t.brakesFor = seen < 0 && seen <= plan + 0.1 ? t.lead : null;
  const v = Math.max(0, t.v + t.acc * dt);
  t.v = v < 0.05 && t.acc <= 0 ? 0 : v;
  t.u += t.v * dt;
  if (t.leaving && !t.at && t.v > 1) t.leaving = false;
  t.stuck = t.v < 0.1 && !t.at ? t.stuck + dt : 0;
  pose(t);
}

const boundsNear = (bb, x, z, r) => bb.x0 < x + r && bb.x1 > x - r && bb.z0 < z + r && bb.z1 > z - r;
function metresNear(line, P) {
  let n = 0;
  for (let s = 10; s < line.poly.len; s += 20) {
    const p = line.poly.at(s);
    if (hyp(p.x - P.x, p.z - P.z) < RING.far) n += 20;
  }
  return n;
}
function buildBack(t, line, s) {
  const parts = [{ line, u0: 0 }];
  while (parts[0].u0 > s - lengthOf(t) - 1) {
    const before = parts[0].line.before.filter(open);
    if (!before.length) return false;
    const back = before[Math.floor(TRAMS.rng() * before.length)];
    parts.unshift({ line: back, u0: parts[0].u0 - back.poly.len });
  }
  for (const part of parts) addPart(t, part.line, part.u0);
  t.u = s;
  return true;
}
const onRoadHere = (TR, m) =>
  usersOf(TR).some((W) => hyp(W.x - m.x, W.z - m.z) < 12 && boxGap(m, W.x, W.z) < RING.room) ||
  TR.peds.some((p) => p.onRoad && hyp(p.x - m.x, p.z - m.z) < 10);
function freePlace(t, TR, P, atStart) {
  const tail = tailOf(t);
  if (t.zones.some((z) => z.u0 < t.u + 8 && z.u1 > tail - 2)) return false;
  if (t.stops.some((q) => Math.abs(q.u - t.u) < 25)) return false;
  for (const m of t.mods) {
    const d = hyp(m.x - P.x, m.z - P.z);
    if (d < RING.near || d > RING.far || (!atStart && !mayVanish(P, m.x, m.z))) return false;
    if (onRoadHere(TR, m)) return false;
  }
  const head = t.mods[0];
  return !TRAMS.list.some((o) => {
    const q = o.mods[0];
    const apart = Math.cos(q.h - head.h) > 0 ? RING.apart : 45;
    return hyp(q.x - head.x, q.z - head.z) < apart;
  });
}
function newTram(line, s) {
  const count = LENGTHS[Math.floor(TRAMS.rng() * LENGTHS.length)];
  const t = {
    id: ++TRAMS.nextId,
    count,
    route: [],
    zones: [],
    stops: [],
    held: [],
    passengers: [],
    u: 0,
    v: 0,
    acc: 0,
    doors: 0,
    openFor: 0,
    stood: 0,
    waited: 0,
    stuck: 0,
    checkT: 0,
    ends: 0,
    at: null,
    lead: null,
    heldBy: null,
    brakesFor: null,
    ended: false,
    leaving: false,
    closing: false,
  };
  t.mods = Array.from({ length: count }, (_, k) => ({
    type: 'tram',
    tram: t,
    k,
    id: `tram${t.id}-${k}`,
    len: TRAM.module,
    wid: TRAM.wid,
  }));
  return buildBack(t, line, s) ? t : null;
}
export function placeTram(TR, line, s, v = 0) {
  const t = newTram(line, s);
  if (!t) return null;
  t.v = v;
  t.stops = t.stops.filter((q) => q.u > t.u);
  extend(t);
  pose(t);
  TRAMS.list.push(t);
  share(TR);
  return t;
}
function sendOne(TR, P, lines, atStart) {
  const total = lines.reduce((sum, q) => sum + q.m, 0);
  for (let k = 0; k < RING.tries; k++) {
    let r = TRAMS.rng() * total;
    const { line } = lines.find((q) => (r -= q.m) <= 0) || lines.at(-1);
    const t = newTram(line, TRAMS.rng() * line.poly.len);
    if (!t) continue;
    t.stops = t.stops.filter((q) => q.u > t.u);
    extend(t);
    if (t.ends && t.ends < t.u + 60) continue;
    pose(t);
    if (!freePlace(t, TR, P, atStart)) continue;
    t.v = Math.min(7, paceAt(t, t.u), t.stops.length ? Math.sqrt(2 * Math.max(1, stopFront(t, t.stops[0]) - t.u)) : 7);
    pose(t);
    TRAMS.list.push(t);
    return true;
  }
  return false;
}
function linesNear(P, atStart) {
  return TRAMS.net.lines
    .filter((line) => boundsNear(line.bb, P.x, P.z, RING.far) && (line.zones || atStart) && open(line))
    .map((line) => ({ line, m: metresNear(line, P) }))
    .filter((q) => q.m > 0);
}
const share = (TR) => {
  TR.trams = TRAMS.list.flatMap((t) => t.mods);
};
function look(TR, P, atStart = false) {
  const before = TRAMS.list.length;
  TRAMS.net = tramways(MAP, cityFacts());
  TRAMS.list = TRAMS.list.filter((t) => {
    const far = t.mods.every((m) => hyp(m.x - P.x, m.z - P.z) > RING.gone);
    const done = t.ended || (t.ends && t.u > t.ends - 2) || t.stuck > 150;
    const keep = !far && !(done && t.mods.every((m) => mayVanish(P, m.x, m.z)));
    if (!keep) passengersGiveUp(t);
    return keep;
  });
  const lines = linesNear(P, atStart);
  const km = lines.reduce((sum, q) => sum + q.m, 0) / 1000;
  const want = TR.density ? Math.min(RING.most, Math.round(km * RING.perKm)) : 0;
  const tries = atStart ? want : 1;
  for (let k = 0; k < tries && TRAMS.list.length < want; k++) sendOne(TR, P, lines, atStart);
  if (TRAMS.list.length || before) share(TR);
}

function prepareLines(P) {
  if (!TRAMS.job) {
    const line = TRAMS.net.lines.find((q) => !q.zones && boundsNear(q.bb, P.x, P.z, RING.prepared));
    if (!line) return;
    TRAMS.job = findZones(MAP, TRAMS.net, line);
  }
  if (TRAMS.job.next().done) TRAMS.job = null;
}

export function tramsInit(TR) {
  const town = realTown();
  Object.assign(TRAMS, { net: tramways(MAP, cityFacts()), list: [], lookT: RING.every, job: null });
  TR.trams = [];
  if (!hasTracks(MAP, TRAMS.net) || !TR.player) return;
  const name = [...town.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0);
  TRAMS.rng = mulberry32((MAP.seed * 7919 + name + TRAMS.drives++ * 211 + 17) | 0);
  look(TR, TR.player, true);
}
export function tramsStep(dt, TR) {
  if (!TRAMS.net || !hasTracks(MAP, TRAMS.net) || !TR.player) return;
  TRAMS.lookT -= dt;
  if (TRAMS.lookT <= 0) {
    TRAMS.lookT = RING.every;
    look(TR, TR.player);
  }
  prepareLines(TR.player);
  for (const t of TRAMS.list) drive(t, dt, TR);
}
export function clearTrams(TR, x, z, r, only = null) {
  const keep = TRAMS.list.filter((t) => {
    const clear = t.mods.every((m) => hyp(m.x - x, m.z - z) > r + m.len) || (!!only && !only(t));
    if (!clear) passengersGiveUp(t);
    return clear;
  });
  if (keep.length === TRAMS.list.length) return;
  TRAMS.list = keep;
  share(TR);
}
const PLACED = 6;
export const makeRoomOnTracks = (TR, { x, z }) =>
  clearTrams(TR, x, z, PLACED, (t) => !TR.player || t.mods.every((m) => mayVanish(TR.player, m.x, m.z)));

const secondsFor = (v, metres, most) => {
  if (metres <= 0) return 0;
  const up = (most * most - v * v) / 2;
  if (metres < up) return Math.sqrt(v * v + 2 * metres) - v;
  return most - v + (metres - up) / most;
};
const MARGIN = { learner: 4, car: 2.5 };
const USUAL_CAR = 4.3;
export function tramTaking(t, z, m) {
  if (tailOf(t) > z.base + m.s1 + 0.5) return Infinity;
  const metres = z.base + m.s0 - t.u;
  if (metres <= 0) return 0;
  if (t.v < 0.5 && t.lead && !t.at) return Infinity;
  return z.claimed ? secondsFor(t.v, metres, Math.max(t.v, ms(40))) : Infinity;
}
function takes(t, z, m, v, room) {
  const { len = USUAL_CAR } = v;
  const eta = tramTaking(t, z, m);
  if (eta === Infinity) return false;
  if (eta === 0) return room > -0.5 || !v.conn;
  if (room < (v.v * v.v) / (2 * GRIP)) return false;
  const across = secondsFor(v.v, room + (m.p1 - m.p0) + len, Math.max(v.v, 6)) + (v.v < 1 ? 1 : 0);
  return eta < across + (v.isGhost || v.isPlayer ? MARGIN.learner : MARGIN.car);
}
export function tramHasWay(v, c, front) {
  for (const t of TRAMS.list)
    for (const z of t.zones) {
      const m = z.zone.byPath.get(c.poly);
      if (m && takes(t, z, m, v, front + m.p0)) return true;
      const out = z.zone.byPath.get(c.out.lane[c.outIdx]);
      if (out && out.p0 < SHORT_OF_MOUTH && takes(t, z, out, v, front + c.poly.len + out.p0)) return true;
    }
  return false;
}
const LOOKS_PAST = { from: 25, metres: 5 };
const COMES_TO_REST = { below: 1.5, brakes: -0.7 };
const metresToRest = ({ v, acc }) =>
  v < COMES_TO_REST.below ? 0 : acc < COMES_TO_REST.brakes ? (v * v) / (-2 * acc) : Infinity;
const leadStands = (v, room) => !!v.lead && v.leadGap + metresToRest(v.lead) - 2 < room;
export function tramGap(v, stopsIn = 1e9) {
  if (!TRAMS.list.length) return 1e9;
  const e = v.conn ? v.conn.out : v.e;
  const idx = v.conn ? v.conn.outIdx : v.idx;
  const lane = e?.lane[idx];
  const before = v.conn ? v.conn.poly.len - v.s : -v.s;
  let crossings = null;
  for (const t of TRAMS.list)
    for (const z of t.zones) {
      const m = z.zone.byPath.get(lane);
      if (!m || !usesWay(v, m) || (v.conn && m.p0 < 1)) continue;
      const room = before + m.p0 - v.len / 2;
      if (room < -0.3 || room > 60) continue;
      (crossings ||= []).push({ room, past: room + (m.p1 - m.p0) + v.len, taken: takes(t, z, m, v, room) });
    }
  let gap = 1e9;
  if (!crossings) return gap;
  v.looksPast = Math.max(...crossings.map(({ room, past }) => (room < LOOKS_PAST.from ? past + LOOKS_PAST.metres : 0)));
  for (const { room, past, taken } of crossings.sort((a, b) => b.room - a.room)) {
    const wouldStand = (leadStands(v, past + 1) || Math.min(stopsIn, gap) < past) && room > (v.v * v.v) / (2 * GRIP);
    if (wouldStand || taken) gap = Math.max(0, room - 1);
  }
  return gap;
}

const BESIDE = { left: 0.8, right: 7, pace: 1.4, behind: 1.2 };
export const servesInStreet = (t) => !!t.at?.inStreet && (t.doors > 0 || passengersBusy(t));
export function besideTram(t, v) {
  const head = t.mods[0];
  const tail = t.mods.at(-1);
  const c = Math.cos(tail.h);
  const s = Math.sin(tail.h);
  if (Math.cos(v.h - tail.h) < 0.8 || (v.lv || 0) !== tail.lv) return null;
  const right = -(v.x - tail.x) * s + (v.z - tail.z) * c;
  if (right < BESIDE.left || right > BESIDE.right) return null;
  const toTail = (tail.x - v.x) * c + (tail.z - v.z) * s - (tail.len + v.len) / 2;
  const toHead = (head.x - v.x) * c + (head.z - v.z) * s + (head.len + v.len) / 2;
  return { toTail, toHead, right };
}
export function tramStopRule(v) {
  for (const t of TRAMS.list) {
    if (!servesInStreet(t)) continue;
    const q = besideTram(t, v);
    if (!q || q.toTail > 60 || q.toHead < 0) continue;
    if (q.toTail > -0.5 && canStop(v, q.toTail)) return { gap: Math.max(0, q.toTail - BESIDE.behind), v0: Infinity };
    return { gap: 1e9, v0: BESIDE.pace };
  }
  return null;
}
