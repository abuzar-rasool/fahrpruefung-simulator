import { Poly, clamp, hyp, ms, mulberry32, wrapPi } from '../core/util.js';
import { MAP, START, driveDice } from '../core/map.js';
import { isBoarding } from './local-traffic.js';

export const VAN = {
  len: 5.9,
  wid: 2.05,
  kerbGap: 0.12,
  half: 3,
  ramp: 10,
  passLat: -1,
  runIn: 45,
  runOut: 45,
  minHalfWidth: 2.7,
  hint: 45,
};
const COURTESY = { after: 12, lasts: 14 };
const SITE = { after: 15, lasts: 20, near: 26, apart: 10 };
export const VAN_GAP = { fault: 0.4, serious: 0.2, seriousSpeed: ms(20) };
export const HURRY = {
  speed: 2.7,
  react: 1.2,
  decel: 4,
  wetDecel: 3,
  margin: 3,
  pause: 0.5,
  run: 10,
  ahead: 6,
  minBusTime: 9,
  busWaits: 70,
};

const QUOTA = {
  exam: { van: 1, chance: 0.7, rest: 0 },
  free: { van: 99, chance: 1, rest: 200 },
};
const VAN_ODDS = { main: 0.4, town: 0.35, zone: 0.25 };
const FIRST = 50;
const LOOK_EVERY = 0.5;
const STAGE = { near: 60, far: 380, view: 200, cone: 0.95 };
const CLEAR = { behind: 150, seen: 250, far: 600, stale: 300 };
const BUS_CYCLE = 64;
const BUS_STAYS = 26;
const BUS_CLOCK = 12;
const DOORS_OPEN = 12;
const COATS = [0xc0392b, 0x2e6f95, 0xd4a017, 0x5b3a8c, 0x3d5a40];

export const STREET = {
  rng: mulberry32(1),
  mode: 'exam',
  van: null,
  vansLeft: 0,
  vanT: 0,
  lookT: 0,
  tried: new Map(),
  hurry: null,
  busVisit: null,
  pull: null,
  sites: new Set(),
};

export const setDeliveryPull = (pull) => {
  STREET.pull = pull;
};

const laneAlong = (e, idx, es) => (idx === 0 ? es - e.trimA : e.len - e.trimB - es);
const headingOf = (d) => Math.atan2(d.dz, d.dx);

export function streetReset() {
  if (STREET.van) reopenLane(STREET.van);
  for (const nw of STREET.sites) Object.assign(nw, { heldT: 0, letThrough: false });
  STREET.sites.clear();
  Object.assign(STREET, { van: null, hurry: null, busVisit: null, vansLeft: 0, tried: new Map() });
}

export function streetInit(mode) {
  const rng = driveDice(29, mode);
  const q = QUOTA[mode] || QUOTA.free;
  Object.assign(STREET, {
    rng,
    mode,
    vansLeft: rng() < q.chance ? q.van : 0,
    vanT: FIRST + rng() * 60,
    lookT: 0,
    tried: new Map(),
    busVisit: null,
    hurry: null,
  });
}

export function streetQuiet() {
  STREET.vansLeft = 0;
}

const nearTask = (e) =>
  (MAP.role.sites || []).some((q) => {
    const n = MAP.nodes[q.node];
    return !!n && [e.na, e.nb].some((m) => hyp(m.x - n.x, m.z - n.z) < 45);
  });

export function vanFits(e) {
  if (!VAN_ODDS[e.kind] || !e.sw || e.oneway || e.hw < VAN.minHalfWidth) return false;
  if (e.noAI || e.dead || e.lot || e.private || e.cut || e.temp || e.closure || e.cond || e.pairLink) return false;
  if (e.narrow || e.bay || e.bus || e.bike || e.bikeStreet || e.vb || e.school || e.cs || e.median || e.nl)
    return false;
  if (e.zebra != null || e.zebraNear || e.rail != null || e.levels?.length || e.tl.some(Boolean)) return false;
  return e.id !== START.edge && e.id !== MAP.role.park && e.id !== MAP.role.siren && !nearTask(e);
}

export function vanSpots(e, idx, parked) {
  const lane = e.lane[idx];
  if (!vanFits(e) || !lane || lane.len < VAN.runIn + VAN.runOut) return [];
  const side = idx === 0 ? 1 : -1;
  const middle = e.poly.at(e.len / 2);
  const spots = [];
  for (const c of parked) {
    if (c.type !== 'car' || c.bay || c.van || hyp(c.x - middle.x, c.z - middle.z) > e.len) continue;
    const q = e.poly.project(c.x, c.z);
    if (Math.abs(q.d * side - e.hw - 1) > 0.4 || q.dist > e.hw + 2) continue;
    const at = lane.project(c.x, c.z).s;
    if (at < VAN.runIn || at > lane.len - VAN.runOut) continue;
    if (Math.abs(lane.turn(at - 35, at)) > 0.12 || Math.abs(lane.turn(at, at + 15)) > 0.12) continue;
    spots.push({ e, idx, s: at });
  }
  return spots;
}

function laneAround(lane, s, shift) {
  const pts = [];
  const put = (q) => {
    const w =
      clamp((q - (s - VAN.half - VAN.ramp)) / VAN.ramp, 0, 1) * clamp((s + VAN.half + VAN.ramp - q) / VAN.ramp, 0, 1);
    const p = lane.at(q);
    const d = shift * w * w * (3 - 2 * w);
    pts.push({ x: p.x + p.dz * d, z: p.z - p.dx * d });
  };
  for (let q = 0; q < lane.len - 0.5; q += 2) put(q);
  put(lane.len);
  return new Poly(pts);
}

const laneBusy = (TR, e, idx, s) =>
  TR.veh.some((w) => {
    if (w.jam && (w.e === e || w.conn?.out === e)) return true;
    return w.e === e && w.idx === idx && !w.conn && w.s > s - 45 && w.s < s + 25;
  });

function switchLane(TR, van, from, to) {
  van.e.lane[van.idx] = to;
  for (const w of TR.veh) if (w.poly === from && w.s < van.s - VAN.half - VAN.ramp) w.poly = to;
}

export function parkVan(TR, { e, idx, s }) {
  if (laneBusy(TR, e, idx, s)) return null;
  const lane = e.lane[idx];
  const on = lane.at(s);
  const mid = e.poly.project(on.x, on.z).s;
  const p = e.poly.at(mid);
  const side = idx === 0 ? 1 : -1;
  const d = side * (e.hw - VAN.kerbGap - VAN.wid / 2);
  const car = {
    type: 'car',
    van: true,
    sty: 3,
    parked: true,
    delivery: true,
    x: p.x - p.dz * d,
    z: p.z + p.dx * d,
    h: headingOf(p) + (side < 0 ? Math.PI : 0),
    v: 0,
    len: VAN.len,
    wid: VAN.wid,
    ind: 0,
    brake: false,
    haz: true,
    color: 0xf2f2ee,
  };
  if (MAP.info.city) car.heightEdge = e;
  const van = { e, idx, s, car, lane, t0: TR.time, near: null, gap: Infinity, fastest: 0, passed: false };
  e.narrow = { s0: mid - VAN.half, s1: mid + VAN.half, side, van: true, live: true };
  switchLane(TR, van, lane, laneAround(lane, s, e.lw / 2 - VAN.passLat));
  TR.parked.push(car);
  STREET.van = van;
  return van;
}

function reopenLane(van) {
  van.e.narrow = undefined;
  van.e.lane[van.idx] = van.lane;
}

function removeVan(TR) {
  const van = STREET.van;
  reopenLane(van);
  TR.parked = TR.parked.filter((c) => c !== van.car);
  STREET.van = null;
}

function letThroughStep(nw, waiting, passing, { after, lasts }, dt) {
  if (nw.letThrough || (waiting && !passing)) nw.heldT = (nw.heldT || 0) + dt;
  else if (passing) nw.heldT = 0;
  if (nw.heldT > after + lasts) nw.heldT = 0;
  nw.letThrough = nw.heldT > after;
}

function vanCourtesy(dt, TR) {
  const van = STREET.van;
  const at = (w) => (w.isPlayer ? laneAlong(w.e, w.dir, w.es) : w.s) - van.s;
  const own = TR.veh.filter((w) => w.e === van.e && w.idx === van.idx && !w.conn);
  if (TR.player && TR.player.e === van.e && TR.player.dir === van.idx && !TR.player.jx) own.push(TR.player);
  const past = -VAN.half - 2;
  const waiting = own.some((w) => w.v < 0.3 && at(w) < past && at(w) > -VAN.half - VAN.ramp - 12);
  const passing = own.some((w) => at(w) >= past && at(w) < VAN.half + VAN.ramp);
  letThroughStep(van.e.narrow, waiting, passing, COURTESY, dt);
}

function siteCourtesy(dt, TR) {
  const sites = new Map([...STREET.sites].map((nw) => [nw, { own: [], blocked: false }]));
  const see = (w, e, idx, inJunction) => {
    const nw = e?.narrow;
    if (!nw || nw.live || inJunction || w.type === 'bike') return;
    const es = w.isPlayer ? w.es : e.poly.project(w.x, w.z).s;
    if (!sites.has(nw)) sites.set(nw, { own: [], blocked: false });
    const site = sites.get(nw);
    if (idx === (nw.side < 0 ? 1 : 0)) site.own.push({ v: w.v, at: idx === 0 ? es - nw.s0 : nw.s1 - es });
    else if (es > nw.s0 - SITE.apart && es < nw.s1 + SITE.apart) site.blocked = true;
  };
  for (const w of TR.veh) see(w, w.e, w.idx, !!w.conn);
  if (TR.player) see(TR.player, TR.player.e, TR.player.dir, !!TR.player.jx);
  for (const [nw, { own, blocked }] of sites) {
    const waiting = own.some(({ v, at }) => v < 0.3 && at < -3 && at > -SITE.near);
    const passing = own.some(({ at }) => at >= -3 && at < nw.s1 - nw.s0 + 3);
    letThroughStep(nw, waiting, passing, SITE, nw.letThrough && waiting && blocked ? 0 : dt);
    if (nw.heldT) STREET.sites.add(nw);
    else STREET.sites.delete(nw);
  }
}

export function courtesyStep(dt, TR) {
  if (STREET.van) vanCourtesy(dt, TR);
  siteCourtesy(dt, TR);
}

const inView = (P, q) => Math.abs(wrapPi(Math.atan2(q.z - P.z, q.x - P.x) - P.h)) < STAGE.cone;

function mayLeave(TR, P, plan) {
  const van = STREET.van;
  const d = hyp(van.car.x - P.x, van.car.z - P.z);
  if (d > CLEAR.far) return true;
  if (P.e === van.e) return false;
  const ahead = !van.passed && (P.e === van.e || plan.some((st) => st.out === van.e.id));
  if (ahead && TR.time - van.t0 < CLEAR.stale) return false;
  return d > (inView(P, van.car) ? CLEAR.seen : CLEAR.behind);
}

function streetsAhead(P, plan) {
  const list = P.jx || !P.e ? [] : [{ e: P.e, idx: P.dir }];
  for (const [i, st] of plan.slice(0, 5).entries()) {
    if (st.task || st.uturn || st.ab) break;
    const next = plan[i + 1];
    const e = MAP.edges[st.out];
    if (!e || e.na === e.nb) break;
    if (next && (next.task || next.uturn)) break;
    list.push({ e, idx: e.na.id === st.node ? 0 : 1 });
  }
  return list;
}

function vanInRange(P, spot) {
  const q = spot.e.lane[spot.idx].at(spot.s);
  const d = hyp(q.x - P.x, q.z - P.z);
  if (P.e === spot.e && !P.jx && laneAlong(P.e, P.dir, P.es) > spot.s - STAGE.near) return false;
  return d > STAGE.near && d < STAGE.far && (d > STAGE.view || !inView(P, q));
}

function lookForVan(TR, P, plan, queued) {
  for (const { e, idx } of streetsAhead(P, plan)) {
    const key = e.id + ':' + idx;
    if (queued(e) || TR.time - (STREET.tried.get(key) ?? -1e9) < 180) continue;
    const spots = vanSpots(e, idx, TR.parked).filter((q) => vanInRange(P, q));
    if (!spots.length) continue;
    STREET.tried.set(key, TR.time);
    const drawn = STREET.pull?.get(e)?.[idx === 0 ? 1 : 0] || 0;
    if (STREET.rng() >= VAN_ODDS[e.kind] + Math.min(0.5, drawn * 0.15)) continue;
    const van = parkVan(TR, spots[Math.floor(STREET.rng() * spots.length)]);
    if (van) return van;
  }
  return null;
}

export function vanStep(dt, TR, P, plan, quiet, queued = () => false) {
  if (STREET.van) {
    if (mayLeave(TR, P, plan)) removeVan(TR);
    return;
  }
  STREET.lookT -= dt;
  if (STREET.lookT > 0 || !quiet || !STREET.vansLeft || TR.time < STREET.vanT) return;
  STREET.lookT = LOOK_EVERY;
  if (!lookForVan(TR, P, plan, queued)) return;
  STREET.vansLeft--;
  STREET.vanT = TR.time + (QUOTA[STREET.mode] || QUOTA.free).rest;
}

export function sideGap(P, car) {
  const c = Math.cos(car.h);
  const s = Math.sin(car.h);
  const ch = Math.cos(P.h);
  const sh = Math.sin(P.h);
  let gap = Infinity;
  for (const edge of [-1, 1])
    for (let k = -2; k <= 2; k++) {
      const lx = (k / 2) * (P.len / 2);
      const lz = (edge * P.wid) / 2;
      const dx = P.x + ch * lx - sh * lz - car.x;
      const dz = P.z + sh * lx + ch * lz - car.z;
      if (Math.abs(dx * c + dz * s) < car.len / 2) gap = Math.min(gap, Math.abs(dz * c - dx * s) - car.wid / 2);
    }
  return gap;
}

export function trackVan(P, t) {
  const van = STREET.van;
  if (!van || van.passed || P.e !== van.e || P.dir !== van.idx || P.jx) return null;
  const along = laneAlong(P.e, P.dir, P.es) - van.s;
  if (along < -VAN.hint) return null;
  if (van.near == null) van.near = t;
  const gap = sideGap(P, van.car);
  if (gap < Infinity) {
    van.gap = Math.min(van.gap, gap);
    van.fastest = Math.max(van.fastest, P.v);
  }
  if (along < (P.len + VAN.len) / 2 + 0.5) return { near: along };
  van.passed = true;
  return van.gap < Infinity ? { passed: { gap: van.gap, fastest: van.fastest, since: van.near } } : null;
}

export const stoppingRoom = (v, wet = false) =>
  v * HURRY.react + (v * v) / (2 * (wet ? HURRY.wetDecel : HURRY.decel)) + HURRY.margin;

const lineAhead = (w, p) => {
  const c = Math.cos(w.h);
  const s = Math.sin(w.h);
  return (p.cx - w.x) * c + (p.cz - w.z) * s;
};

export function roomToCross(w, p, wet) {
  if (hyp(w.x - p.cx, w.z - p.cz) > 140) return true;
  const along = lineAhead(w, p);
  const half = (w.len || 4.3) / 2;
  if (along < -half - 1) return true;
  return along - half > (w.v < 0.3 ? 1.5 : stoppingRoom(w.v, wet));
}

const busTimeLeft = (TR, bus) => BUS_STAYS - ((TR.time + BUS_CLOCK + (bus.shift || 0)) % BUS_CYCLE);

export function hurryLine(bus) {
  const e = bus.e;
  const dir = bus.idx === 0 ? 1 : -1;
  const s = e.bus.s + dir * 4.8;
  return s > e.trimA + 8 && s < e.len - e.trimB - 8 ? s : null;
}

function hiddenByParked(TR, dir, e, s, from) {
  const q = e.poly.at(s);
  const travel = dir === 0 ? 1 : -1;
  return TR.parked.some((c) => {
    if (c.type !== 'car' || hyp(c.x - q.x, c.z - q.z) > 22) return false;
    const r = e.poly.project(c.x, c.z);
    if (r.d * from < 0) return false;
    const before = (s - r.s) * travel;
    const nearSide = from === travel;
    return before > -4 && before < (nearSide ? 14 : 4);
  });
}

function waitingPerson(TR, bus, dir, seen) {
  const e = bus.e;
  const s = hurryLine(bus);
  const from = bus.idx === 0 ? -1 : 1;
  if (hiddenByParked(TR, dir, e, s, from)) return null;
  const q = e.poly.at(s);
  const outX = -q.dz * from;
  const outZ = q.dx * from;
  const walk = e.hw + Math.max(0.7, (e.sw || 2) - 0.45);
  const beyond = dir === 0 ? 1 : -1;
  const x = q.x + outX * walk + q.dx * beyond * HURRY.run;
  const z = q.z + outZ * walk + q.dz * beyond * HURRY.run;
  if (seen(x, z)) return null;
  const person = {
    id: TR.nextId++,
    type: 'ped',
    hurry: true,
    e,
    cs: s,
    cx: q.x,
    cz: q.z,
    x,
    z,
    dirX: -q.dx * beyond,
    dirZ: -q.dz * beyond,
    acrossX: -outX,
    acrossZ: -outZ,
    run: HURRY.run,
    h: Math.atan2(-q.dz * beyond, -q.dx * beyond),
    v: 0,
    len: 0.5,
    wid: 0.5,
    state: 'stand',
    onRoad: false,
    t: 0,
    waitT: 0,
    color: COATS[Math.floor(STREET.rng() * COATS.length)],
  };
  if (MAP.info.city) person.heightEdge = e;
  TR.peds.push(person);
  return person;
}

export function hurryPersonStep(p, dt, TR, wet) {
  const e = p.e;
  const out = -((p.x - p.cx) * p.acrossX + (p.z - p.cz) * p.acrossZ);
  if (p.state === 'stand') return;
  if (p.state === 'run') {
    p.run -= p.v * dt;
    if (p.run <= 0) {
      p.state = 'kerb';
      Object.assign(p, { dirX: p.acrossX, dirZ: p.acrossZ, h: Math.atan2(p.acrossZ, p.acrossX) });
    }
    return;
  }
  if (p.state === 'kerb') {
    p.v = out > e.hw + 0.5 ? HURRY.speed * 0.7 : 0;
    if (p.v) return;
    p.waitT += dt;
    if (p.waitT < HURRY.pause) return;
    const free = TR.veh.every((w) => roomToCross(w, p, wet)) && (!TR.player || roomToCross(TR.player, p, wet));
    if (free && busTimeLeft(TR, TR.bus || {}) > 1) p.state = 'cross';
    else if (!TR.bus || TR.bus.st !== 'stop') p.state = 'missed';
    return;
  }
  if (p.state === 'cross') {
    p.v = HURRY.speed;
    p.onRoad = Math.abs(out) < e.hw + 0.3;
    if (out < -e.hw - 0.3) {
      p.onRoad = false;
      p.dead = true;
    }
    return;
  }
  p.v = 0;
  if (p.waitT > 0 && TR.player && hyp(TR.player.x - p.x, TR.player.z - p.z) > 90) p.dead = true;
}

export function busDoorStep(bus, dt) {
  const held = STREET.hurry && !STREET.hurry.p.dead && STREET.hurry.p.state !== 'missed';
  bus.doorT = clamp((bus.doorT || 0) + (held && isBoarding(bus) ? dt : -dt), 0, 1);
}

function callBus(TR, P) {
  const bus = TR.bus;
  const stop = bus.e.poly.at(bus.e.bus.s);
  const away = hyp(P.x - stop.x, P.z - stop.z);
  const unseen = away > 120 || (away > 60 && !inView(P, stop));
  if ((bus.st === 'stop' && away > 60) || (bus.st === 'away' && unseen))
    bus.shift = BUS_CYCLE - ((TR.time + BUS_CLOCK) % BUS_CYCLE);
}

function holdBus(bus, visit, dt) {
  bus.shift = ((bus.shift || 0) - dt + BUS_CYCLE) % BUS_CYCLE;
  bus.boardT = Math.min(bus.boardT, DOORS_OPEN);
  visit.held += dt;
}

function wayToBus(P, bus, plan, room) {
  if (P.jx && P.conn?.out === bus.e) return P.conn.outIdx;
  if (!P.jx && P.e === bus.e) return room > 0 ? P.dir : null;
  const step = plan.slice(0, 2).find((st) => st.out === bus.e.id);
  return step ? (bus.e.na.id === step.node ? 0 : 1) : null;
}

const roomToLine = (P, bus, s) => (P.jx || P.e !== bus.e ? null : (P.dir === 0 ? s - P.es : P.es - s) - P.len / 2);

function endVisit() {
  const { person } = STREET.busVisit || {};
  if (person) Object.assign(person, { state: 'missed', waitT: 1 });
  STREET.busVisit = null;
}

export function hurryStage(dt, TR, P, plan, { wanted, quiet, wet, seen }) {
  const bus = TR.bus;
  const s = bus ? hurryLine(bus) : null;
  if (s == null || STREET.hurry) return null;
  const room = roomToLine(P, bus, s);
  const dir = wanted ? wayToBus(P, bus, plan, room) : null;
  if (dir == null) {
    endVisit();
    return null;
  }
  const visit = (STREET.busVisit ??= { planned: false, person: null, held: 0 });
  if (!(visit.planned ||= quiet)) return null;
  visit.person ??= waitingPerson(TR, bus, dir, seen);
  if (!visit.person) return null;
  if (!isBoarding(bus)) {
    callBus(TR, P);
    return null;
  }
  const spare = room == null ? Infinity : (room - stoppingRoom(P.v, wet)) / Math.max(P.v, 3);
  if (spare > HURRY.ahead) {
    if (visit.held < HURRY.busWaits && busTimeLeft(TR, bus) < BUS_STAYS - 4) holdBus(bus, visit, dt);
    return null;
  }
  const { person } = visit;
  const needs = HURRY.run / HURRY.speed + HURRY.pause + 1;
  if (!quiet || spare < needs || bus.boardT < 1 || busTimeLeft(TR, bus) < HURRY.minBusTime) return null;
  Object.assign(person, { state: 'run', v: HURRY.speed });
  STREET.hurry = { p: person, slowest: Infinity, v0: P.v, near: false };
  STREET.busVisit = null;
  return person;
}

export function trackHurry(P) {
  const H = STREET.hurry;
  if (!H) return null;
  const p = H.p;
  const ahead = lineAhead(P, p);
  if (ahead > 0 && ahead < 70) {
    H.near = true;
    if (p.state !== 'run') H.slowest = Math.min(H.slowest, P.v);
  }
  const over = p.dead || p.state === 'missed' || ahead < -P.len;
  if (!over) return null;
  STREET.hurry = null;
  return { crossed: p.dead && ahead > 0, reacted: H.near && H.slowest < Math.max(ms(12), H.v0 * 0.75) };
}

export function hurryStopRoom(poly, s, len) {
  const H = STREET.hurry;
  if (!H || H.p.dead || H.p.state === 'missed') return null;
  const q = poly.project(H.p.cx, H.p.cz);
  return q.dist < H.p.e.hw + 1 ? q.s - s - len / 2 : null;
}
