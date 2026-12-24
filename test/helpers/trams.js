import { CITIES } from '../../js/data/cities.js';
import { MAP, cityFacts, realTown } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { TRAM, hasLight, redFor, streetAlong, tramways, zonesOn } from '../../js/core/tramways.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX, exStep } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { TR, endNode, trafficStep, updatePlayerNav } from '../../js/sim/traffic.js';
import { TRAMS, canStop, placeTram, tramTaking, wayOf } from '../../js/sim/trams.js';
import { DT, moveTo, useTown } from './district.js';
import { demoFrom } from './topic-drive.js';

export function tramCities() {
  return CITIES.map((c) => c.id).filter((id) => {
    useTown(id);
    return tramways(MAP, cityFacts()).lines.length > 0;
  });
}
export const tracks = () => tramways(MAP, cityFacts());
export const openLines = () => {
  const net = tracks();
  for (const line of net.lines) zonesOn(MAP, net, line);
  return net.lines.filter((line) => !line.closed);
};

const APPROACH = 38;
const CLEARS = 60;
const roomAfter = (line, s) => line.next.reduce((most, n) => Math.max(most, n.poly.len), 0) + line.poly.len - s;
const roomBefore = (line, s) => line.before.reduce((most, b) => Math.max(most, b.poly.len), 0) + s;
const kindOf = (m) => {
  if (m.rule === 'turn') return hasLight(m) ? 'turn at a light' : 'turn without a light';
  if (m.rule) return m.rule;
  if (hasLight(m)) return null;
  if (m.conn) return m.node.type === 'rvl' ? 'no priority sign' : null;
  return 'track across a street';
};
export function meetingPlaces() {
  const places = [];
  for (const line of openLines())
    for (const zone of line.zones)
      for (const m of zone.meets) {
        const kind = kindOf(m);
        const lane = m.conn ? m.conn.appr || m.conn.lead || m.conn.in.lane[m.conn.inIdx] : m.path;
        const from = m.conn ? lane.len : m.p0;
        if (!kind || from < APPROACH || roomBefore(line, m.s0) < 70 || roomAfter(line, zone.s1) < CLEARS || m.conn?.far)
          continue;
        places.push({ kind, line, zone, m, lane, from });
      }
  return places;
}
export function sampleOf(places, most = 2) {
  const kinds = new Map();
  for (const place of places) {
    if (!kinds.has(place.kind)) kinds.set(place.kind, []);
    const list = kinds.get(place.kind);
    const key = place.m.conn?.node.id || place.m.e.id;
    if (list.length < most && !list.some((q) => q.key === key)) list.push({ ...place, key });
  }
  return [...kinds.values()].flat();
}

export function quietDrive(e, dir, s, { v = 8, plan = [], seed = 1 } = {}) {
  SIM.lesson = null;
  setRng(mulberry32(seed * 7919));
  const spot = { edgeId: e.id, dir, s, v, plan };
  startSimDrive('free', true, spot);
  Object.assign(TR, { veh: [], peds: [], parked: [], bus: null, density: 0, spawnT: 1e9, pedT: 1e9 });
  TRAMS.list = [];
  TR.trams = [];
  Object.assign(EX, { doorT: 1e9, puT: 1e9, childT: 1e9, sbT: 1e9, sirT: 1e9 });
  return spot;
}
export function tramBack(line, s, metres) {
  let at = line;
  let left = s - metres;
  while (left < 0 && at.before.length) {
    at = at.before.reduce((a, b) => (a.poly.len > b.poly.len ? a : b));
    left += at.poly.len;
  }
  return { line: at, s: Math.max(1, left) };
}
export function sendTram(line, s, metres, v) {
  const from = tramBack(line, s, metres);
  const t = placeTram(TR, from.line, from.s, v);
  if (t) t.stops = [];
  return t;
}

export function careful(place, metres, { seconds = 45, v = 8 } = {}) {
  const { m, zone, line, from } = place;
  const e = m.conn ? m.conn.in : m.e;
  const dir = m.conn ? m.conn.inIdx : m.idx;
  const plan = m.conn ? [{ node: m.conn.node.id, out: m.conn.out.id }] : [];
  const spot = quietDrive(e, dir, from - APPROACH, { v, plan });
  demoFrom(spot);
  const tram = sendTram(line, zone.hold, metres, 7);
  const seen = { tram: !!tram, waited: 0, hardest: 0, passed: false };
  for (let t = 0; t < seconds && !EX.crash && AP.on; t += DT) {
    driveStep(DT, { keySteer: false }, null);
    if (P.v < 0.4) seen.waited += DT;
    if (tram?.brakesFor?.isPlayer) seen.hardest = Math.max(seen.hardest, -tram.acc);
    const past = m.conn ? P.e === m.conn.out && !P.jx : P.e !== m.e || (wayOf(P, m) ?? 0) < -(m.p1 - m.p0) - P.len;
    if (past) {
      seen.passed = true;
      seen.seconds = t;
      break;
    }
  }
  AP.on = false;
  return { ...seen, crash: EX.crash, faults: EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev) };
}

export function clockForTram({ zone }, seconds = 16) {
  const crossing = zone.meets.filter((m) => !m.rule && hasLight(m));
  for (let t = 1; t < 200; t++) if (crossing.every((m) => redFor(m, t, seconds))) return t;
  return 0;
}
export function careless(place, metres, { v = 7, seconds = 14, clock = 0 } = {}) {
  const { m, zone, line, lane, from } = place;
  const e = m.conn ? m.conn.in : m.e;
  const dir = m.conn ? m.conn.inIdx : m.idx;
  quietDrive(e, dir, from - 30, { v });
  if (clock) TR.time = clock;
  const tram = sendTram(line, zone.hold, metres, 9);
  const way = m.conn ? [lane, m.path, m.conn.out.lane[m.conn.outIdx]] : [lane];
  let s = from - 30;
  let taken = false;
  let eta = Infinity;
  for (let t = 0; t < seconds && !EX.crash; t += DT) {
    s += v * DT;
    let k = 0;
    let at = s;
    while (k < way.length - 1 && at > way[k].len) at -= way[k++].len;
    if (at > way[k].len) break;
    moveTo(way[k], at, v);
    updatePlayerNav(P);
    trafficStep(DT);
    const z = tram?.zones.find((q) => q.zone === zone && q.claimed);
    const room = wayOf(P, m) ?? -1;
    if (z && canStop(P, room)) taken = true;
    if (z && taken && room > 0) eta = tramTaking(tram, z, m);
    exStep(DT);
  }
  return {
    tram: !!tram,
    taken,
    eta,
    crash: EX.crash,
    faults: EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev),
  };
}

export function widePassages(least = 2.7) {
  const found = [];
  for (const line of openLines())
    for (let s = 60; s < line.poly.len - 60; s += 20) {
      const here = [-30, -15, 0, 15, 30, 45].map((d) => streetAlong(MAP, line, s + d));
      if (here.some((q) => !q || q.e !== here[0].e || q.room < least || q.e.oneway)) continue;
      found.push({ line, s, e: here[0].e, room: Math.min(...here.map((q) => q.room)) });
      s = line.poly.len;
    }
  return found;
}
export function streetStops() {
  return openLines().flatMap((line) =>
    line.stops.filter((stop) => stop.inStreet).map((stop) => ({ line, stop, e: stop.e, room: stop.room })),
  );
}
const along = (e, line, s) => {
  const p = line.poly.at(s);
  const q = e.poly.project(p.x, p.z);
  const a = e.poly.at(q.s);
  return { s: q.s, dir: a.dx * p.dx + a.dz * p.dz > 0 ? 0 : 1 };
};
export function tramAtStop({ line, stop }, seconds) {
  const from = tramBack(line, stop.s, 40);
  const t = placeTram(TR, from.line, from.s, 5);
  for (let k = 0; k < 40 / DT && !(t.openFor > seconds); k++) trafficStep(DT);
  return t;
}
function hold(line, s, d, v) {
  const p = line.at(s);
  moveTo({ at: () => ({ ...p, x: p.x - p.dz * d, z: p.z + p.dx * d }) }, 0, v);
}
export function passBeside({ line, s, e, room }, { side = null, v, metres = 90, from = 60 }) {
  const { dir } = along(e, line, s);
  Object.assign(P, { jx: null, lastEdge: e, e, dir });
  EX.started = true;
  const first = s - from;
  for (let at = first; at < first + metres + from && !EX.crash; at += v * DT) {
    hold(line.poly, at, side ?? TRAM.wid / 2 + room / 2, v);
    updatePlayerNav(P);
    trafficStep(DT);
    exStep(DT);
  }
  return { crash: EX.crash, faults: EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev) };
}
export function carefulBehind({ line, stop, e }, seconds = 120) {
  const { s, dir } = along(e, line, stop.s);
  const lane = e.lane[dir];
  const at = lane.project(e.poly.at(s).x, e.poly.at(s).z).s;
  const into =
    at < 64 &&
    endNode(e, 1 - dir).conns.find((c) => c.out === e && c.outIdx === dir && c.turn === 'straight' && !c.bike);
  const spot = into
    ? quietDrive(into.in, into.inIdx, into.in.lane[into.inIdx].len - 40, {
        v: 0,
        plan: [{ node: into.node.id, out: e.id }],
      })
    : quietDrive(e, dir, Math.max(4, at - 60), { v: 0 });
  const tram = tramAtStop({ line, stop }, 1.5);
  demoFrom(spot);
  const seen = { crossed: 0, waited: 0, passed: false, fastest: 0 };
  for (let t = 0; t < seconds && !EX.crash && AP.on; t += DT) {
    driveStep(DT, { keySteer: false }, null);
    if (P.v < 0.3) seen.waited += DT;
    const walking = TR.peds.filter((p) => p.passenger && p.onRoad);
    if (walking.length) seen.crossed += DT;
    if (walking.some((p) => Math.hypot(P.x - p.x, P.z - p.z) < 12)) seen.fastest = Math.max(seen.fastest, P.v);
    if (Math.hypot(P.x - tram.mods[0].x, P.z - tram.mods[0].z) > 60 && t > 10) {
      seen.passed = true;
      break;
    }
  }
  AP.on = false;
  return { ...seen, crash: EX.crash, faults: EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev) };
}
export const stepTraffic = () => trafficStep(DT);
export function stepAll(seconds, each) {
  EX.started = true;
  for (let k = 0; k < seconds / DT && !EX.crash; k++) {
    const { lead } = each(k);
    updatePlayerNav(P);
    if (lead) TR.veh = [];
    trafficStep(DT);
    if (lead) TR.veh = [lead];
    exStep(DT);
    TR.veh = [];
  }
  return { crash: EX.crash, faults: EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev) };
}
export { DT, EX, MAP, P, TR, TRAMS, endNode, realTown, useTown };
