import { speedBeforeBump } from './bumps.js';
import { RNG, addAll, clamp, hyp, kmh, ms, mulberry32, pick, rand, wrapPi } from '../core/util.js';
import { BOX, boxAlong, rowFrame, rowPoint } from '../core/bays.js';
import {
  MAP,
  TAIL_ROOM,
  WAITS_BEFORE,
  cityFacts,
  fastMerge,
  groupOf,
  guessConn,
  leftish,
  limitNow,
  locate,
  sigState,
  splitFlows,
  yieldsTo,
} from '../core/map.js';
import { BEND, paceBeforeBends } from '../core/bends.js';
import { CW, laneEnding } from '../core/carriageway.js';
import { counterLane, counterWays } from '../core/counter-lane.js';
import { useAutobahn } from '../core/autobahn.js';
import { laneLevel, levelAt } from '../core/levels.js';
import { signalSide } from '../core/roundabouts.js';
import { gridAdd, gridNear, listGrid, listNear, makeGrid, mapGrids } from '../core/grid.js';
import { SIM } from '../core/state.js';
import { VEHICLE_FIELDS, withFields } from '../core/fields.js';
import { closureProps, closuresOf } from '../core/closures.js';
import { loweredFree } from '../core/kerbs.js';
import { roadsOnPavement } from '../core/pavement.js';
import { walkBlocksOf } from '../core/pavement-houses.js';
import { liesOnOtherRoad, preferred } from '../core/shared-lanes.js';
import {
  canPullOut,
  bendsForOne,
  carsPerKm,
  driveBus,
  moreRiders,
  parkBus,
  placeBus,
  riderPlace,
  roadPull,
  serveStops,
  speedBeforeBend,
  stillPullingOut,
  throughput,
  wayOutFree,
} from './local-traffic.js';
import { contactTime } from './contact.js';
import { clearOfTracks, keepsTramsMoving, tramways } from '../core/tramways.js';
import { tramGap, tramHasWay, tramStopRule, tramsInit, tramsStep } from './trams.js';
import { STREET, busDoorStep, courtesyStep, hurryPersonStep, streetReset } from './street-events.js';
import { calmBrake, offsetAhead, overtakeStep } from './overtaking.js';
import {
  BIKE_GAP,
  besideQueue,
  makeRoom,
  meetsCyclist,
  outermost,
  ridesAgainstOneWay,
  staysBehindRider,
} from './cyclist-room.js';

export const TR = {
  parked: [],
  bus: null,
  train: { x: -9999, z: 0, on: false, len: 70 },
  veh: [],
  ab: [],
  trams: [],
  peds: [],
  time: 0,
  nextId: 1,
  density: 1,
  player: null,
  events: [],
  spawnT: 0,
  pedT: 8,
  abGapE: 150,
  abGapW: 150,
  parkBubble: { t: 0, edges: new Map(), empty: new Set(), asked: 0 },
  learnersWay: [],
};
const CAR_COLORS = [0xd9d9d9, 0x2b2b2e, 0x8a8f96, 0xf2f2f2, 0x1f3a5f, 0x7a1f1f, 0x3d5a40, 0xb8b0a0, 0x4a4d52, 0x9aa7b5];

export const isMotor = (v) => v.type === 'car' || v.type === 'bus';
export function mkVeh(type) {
  const bike = type === 'bike';
  return withFields(VEHICLE_FIELDS, {
    id: TR.nextId++,
    type,
    len: bike ? 1.8 : 4.3,
    wid: bike ? 0.6 : 1.8,
    x: 0,
    z: 0,
    h: 0,
    v: 0,
    acc: 0,
    e: null,
    idx: 0,
    conn: null,
    poly: null,
    s: 0,
    next: null,
    ind: 0,
    brake: false,
    aggr: !bike && RNG() < 0.025,
    v0f: rand(0.88, 1.04),
    vb: rand(4.2, 6),
    waitT: 0,
    waiting: false,
    stopped: false,
    stopT: 0,
    commit: false,
    tookPrio: false,
    wentFirst: false,
    inside: false,
    sb: 0,
    color: pick(CAR_COLORS),
    apNode: null,
    apConn: null,
    apDist: 1e9,
    jn: null,
    dead: false,
    lo: 0,
    loH: 0,
    lead: null,
    leadGap: 1e9,
    stuckT: 0,
    roomT: 0,
    lockT: 0,
    besideT: 0,
    passing: null,
    passUntil: 0,
    trail: null,
    cycleLo: null,
    rollUp: null,
  });
}
export const laneOf = (v, e, idx) =>
  v.type === 'bike' && !v.carLane && e.blane ? e.blane[idx] : e.lane[idx] || counterLane(e);
export const endNode = (e, idx) => (idx === 0 ? e.nb : e.na);

const freeMotorway = (e) => MAP.world && MAP.cityOnly && e.kind === 'motorway' && !e.closed && !e.dead && !e.cut;
const carTurn = (c) => !c.closed && (!c.out.noAI || (freeMotorway(c.in) && freeMotorway(c.out)));

export function chooseNext(v) {
  const pre = v.after;
  v.after = null;
  if (pre && pre.e === v.e && pre.idx === v.idx && (!pre.c || carTurn(pre.c))) {
    v.next = pre.c;
    return;
  }
  v.next = pickNext(v, v.e, v.idx, v.lastConn);
}
function preChoose(v, c) {
  if (v.isGhost) return;
  v.after = null;
  if (v.type === 'bike') return;
  const next = pickNext(v, c.out, c.outIdx, c);
  v.after = { e: c.out, idx: c.outIdx, c: next };
  v.ahead = (next && (next.appr || next.lead)) || null;
  v.aheadFor = c;
}
function wayPull(v, c) {
  if (v.type === 'bike') return c.out.fstr ? 4 : c.out.zone ? 1 : 0.2;
  return MAP.info.city ? roadPull(c) : c.out.zone && !c.in.zone ? 0.6 : 1;
}
const EDGE_ROAD = 60;
const EDGE_SEEN = 200;
function endsInSight(e, idx) {
  const n = endNode(e, idx);
  return n.type === 'portal' && !!TR.player && hyp(n.x - TR.player.x, n.z - TR.player.z) < EDGE_SEEN;
}
let blindLanes = { edges: null, lanes: null };
const opensTo = (e, idx) => (endNode(e, idx).connMap?.[e.id] || []).filter((c) => !c.bike && !c.out.noAI && !c.closed);
export function blindRoads(edges) {
  const lanes = new Set();
  let open = edges.flatMap((e) => (e.noAI ? [] : [0, 1].filter((idx) => e.lane[idx]).map((idx) => ({ e, idx }))));
  for (let found = true; found;) {
    const left = open.filter(({ e, idx }) => {
      if (endNode(e, idx).type === 'portal') return e.lane[idx].len >= EDGE_ROAD;
      return opensTo(e, idx).some((c) => !lanes.has(c.out.lane[c.outIdx]));
    });
    found = left.length < open.length;
    const kept = new Set(left);
    for (const q of open) if (!kept.has(q)) lanes.add(q.e.lane[q.idx]);
    open = left;
  }
  const blind = new Map(edges.map((e) => [e, [0, 1].map((idx) => !!e.lane[idx] && lanes.has(e.lane[idx]))]));
  return blind;
}
function findBlindLanes(edges) {
  blindLanes = { edges, lanes: blindRoads(edges) };
}
export function leadsOn(e, idx) {
  if (e.blind) return !e.blind[idx];
  if (blindLanes.edges !== MAP.edgeList) findBlindLanes(MAP.edgeList);
  return !blindLanes.lanes.get(e)?.[idx];
}
export const sharesRoad = (e, idx) => !!MAP.info.city && !!e.lane[idx] && liesOnOtherRoad(MAP, e, idx);
const waysOn = (e, idx) => (e.lane[idx] ? endNode(e, idx).connMap?.[e.id] || [] : counterWays(e)).filter(carTurn);
const COMES_BACK = { metres: 15, facing: -0.87 };
function comesBack({ in: e, inIdx, out: o, outIdx }, last) {
  const own = e.lane[inIdx];
  const before = own?.len < COMES_BACK.metres && last?.out === e ? last.in.lane[last.inIdx] : own;
  const after = o.lane[outIdx];
  if (!before || !after) return false;
  const facing = (metres) => {
    const [a, b] = [before.at(Math.max(0, before.len - metres)), after.at(Math.min(metres, after.len))];
    return a.dx * b.dx + a.dz * b.dz;
  };
  return facing(0) < 0 && facing(COMES_BACK.metres) < COMES_BACK.facing;
}
const KEPT_FREE_AHEAD = 5;
function keptFree(e, idx) {
  if (TR.learnersWay.includes(e)) return true;
  if (!TR.keepsFree) return false;
  for (let k = 0; k < KEPT_FREE_AHEAD && e.id !== TR.keepsFree; k++) {
    const [way, another] = waysOn(e, idx);
    if (!way || another) return false;
    e = way.out;
    idx = way.outIdx;
  }
  return e.id === TR.keepsFree;
}
function pickNext(v, e, idx, last) {
  const own = v.way?.find((c) => c.in === e && c.inIdx === idx);
  if (own) return own;
  const n = endNode(e, idx);
  if (v.type === 'bike' && !v.carLane) return n.bconnMap ? n.bconnMap[e.id] || null : null;
  const through = preferred(waysOn(e, idx), (c) => v.type === 'bike' || leadsOn(c.out, c.outIdx));
  const free = preferred(through, (c) => !keptFree(c.out, c.outIdx));
  const open = v.type === 'bus' ? preferred(free, (c) => c.turn === 'straight') : free;
  const usable = v.type === 'bike' ? preferred(open, (c) => !sideLane(c)) : open;
  const onward = preferred(usable, (c) => leadsOn(c.out, c.outIdx) && !endsInSight(c.out, c.outIdx));
  const clear = preferred(onward, (c) => !sharesRoad(c.out, c.outIdx));
  const fresh = preferred(clear, (c) => !v.trail?.includes(c.out));
  const all = preferred(fresh, (c) => !comesBack(c, last));
  const via = e.pairLink ? last : null;
  const pocket = via && !via.far && (via.node.connMap[via.in.id] || []).some((q) => q.far && q.out === e);
  const ahead = !via
    ? all
    : via.far
      ? all.filter((c) => c.turn === via.far)
      : via.turn !== 'straight'
        ? all.filter((c) => c.turn !== via.turn)
        : pocket
          ? all.filter((c) => c.turn !== 'left')
          : all;
  const list = ahead.length ? ahead : all;
  if (!list.length) return null;
  let tot = 0;
  const w = list.map((c) => {
    const k = (c.turn === 'straight' && !c.far ? 3 : 1.5) * wayPull(v, c);
    tot += k;
    return k;
  });
  let r = RNG() * tot;
  let i = 0;
  while (i < list.length - 1 && r > w[i]) {
    r -= w[i];
    i++;
  }
  return list[i];
}
const TRAIL = 4;
export const RIDER = {
  lane: -0.55,
  ease: 32,
  rate: 0.09,
  stop: 5,
  patience: 3,
  beside: 0.4,
  behind: 6,
  seconds: 2.5,
  brake: 2,
  brakeLate: 4,
  room: 1,
};
const ROLL_UP = { from: 45, queue: 28, stands: 1.5, pace: 2.6, swing: 4.5, rate: 0.2, gap: 6, behind: 1.5 };
const rolledUp = (W) => W.rollUp?.lo < RIDER.lane;
const cycleLaneGoesOn = (e, idx) => {
  const n = endNode(e, idx);
  return n.type === 'portal' || !!n.bconnMap?.[e.id];
};
function cycleLaneOffset(e, idx) {
  const lane = e.blane[idx];
  const p = lane.at(lane.len / 2);
  return -e.lane[idx].project(p.x, p.z).d;
}
function rideInCarLane(v, e, idx, s) {
  const p = e.blane[idx].at(s);
  const at = e.lane[idx].project(p.x, p.z);
  Object.assign(v, { carLane: true, lo: -at.d });
  return at.s;
}
export function placeOnLane(v, e, idx, s) {
  if (v.type === 'bike' && !v.carLane && e.blane && !cycleLaneGoesOn(e, idx)) s = rideInCarLane(v, e, idx, s);
  if (v.type === 'bike' && v.carLane) v.cycleLo = e.blane ? cycleLaneOffset(e, idx) : null;
  v.trail = [e, ...(v.trail || [])].slice(0, TRAIL);
  v.e = e;
  v.idx = idx;
  v.conn = null;
  v.poly = laneOf(v, e, idx);
  v.s = s;
  chooseNext(v);
  if (v.next) preChoose(v, v.next);
  if (v.next && (v.next.appr || v.next.lead) && (v.type !== 'bike' || v.carLane)) v.poly = v.next.appr || v.next.lead;
  setPose(v);
}
export const usesCycleLane = (v) => v.type === 'bike' && !v.carLane;
const CHOOSES_BEFORE = 70;
function mayStillChoose(v) {
  if (v.conn) return false;
  if (unseen(TR.player, v.x, v.z)) return true;
  const here = v.poly.at(v.s);
  const starts = waysOn(v.e, v.idx).map((c) => (c.appr || c.lead || laneOf(v, v.e, v.idx)).at(v.s));
  return v.poly.len - v.s > CHOOSES_BEFORE && starts.every(({ x, z }) => hyp(x - here.x, z - here.z) < 0.1);
}
export function leaveToLearner(way) {
  TR.learnersWay = way;
  const goesThere = (c) => !!c && way.includes(c.out) && waysOn(c.in, c.inIdx).some(({ out }) => !way.includes(out));
  for (const v of TR.veh) {
    if (v.situation || v.isGhost || usesCycleLane(v)) continue;
    if (goesThere(v.next) && mayStillChoose(v)) placeOnLane(v, v.e, v.idx, v.s);
    else if (goesThere(v.after?.c)) preChoose(v, v.conn || v.next);
  }
}
const leftX = (p, metres) => p.x + p.dz * metres;
const leftZ = (p, metres) => p.z - p.dx * metres;
export function setPose(v) {
  v.lv = v.conn ? connLevel(v.conn, v.s) : v.e?.levels ? levelAt(v.e, edgeS(v)) : 0;
  const p = v.poly.at(v.s);
  const lo = v.lo || 0;
  v.x = leftX(p, lo);
  v.z = leftZ(p, lo);
  v.h = v.type === 'bus' ? followFrontAxle(v, p) : Math.atan2(p.dz, p.dx) + (v.loH || 0);
}
const BUS_AXLE = 3.2;
function followFrontAxle(v, { dx, dz }) {
  const h = v.rear ? Math.atan2(v.z - v.rear.z, v.x - v.rear.x) : Math.atan2(dz, dx);
  v.rear = { x: v.x - BUS_AXLE * Math.cos(h), z: v.z - BUS_AXLE * Math.sin(h) };
  return h;
}
const TIGHTEST_TURN = 0.5;
function turnWhileDriving(v, facing, metres) {
  const turn = wrapPi(v.h - v.loH - facing);
  const most = metres / (TIGHTEST_TURN * v.len);
  if (Math.abs(turn) > most) v.h = facing + Math.sign(turn) * most + v.loH;
}
export function navInfo(v) {
  if (v.conn) {
    v.jn = v.conn.node;
    v.apNode = null;
    v.apConn = null;
    v.apDist = 1e9;
  } else {
    v.jn = null;
    v.apNode = v.next ? endNode(v.e, v.idx) : null;
    v.apConn = v.next;
    v.apDist = v.poly.len - v.s - v.len / 2;
  }
}

const FULL_BRAKE = 9;
const PULLS = 1.8;
const BRAKES = 2.2;
const TIME_GAP = 1.3;
const EASE = 2 * Math.sqrt(PULLS * BRAKES);
const calmBefore = (gap) => (EASE / 2) * (Math.sqrt(TIME_GAP * TIME_GAP + (4 * Math.max(0, gap)) / EASE) - TIME_GAP);
const FIRM_BRAKE = 3.5;
const enoughBrake = (v, gap) => Math.max(FIRM_BRAKE, (1.25 * v * v) / (2 * Math.max(gap, 0.01)));
export function idm(v, v0, gap, lv, s0, T) {
  if (v0 < 0.05) return v > 0 ? -2.5 : 0;
  const ss = s0 + Math.max(0, v * (T || TIME_GAP) + (v * (v - lv)) / EASE);
  const g = Math.max(gap, 0.05);
  return Math.max(-FULL_BRAKE, PULLS * (Math.max(-1.2, 1 - Math.pow(v / v0, 4)) - (ss / g) * (ss / g)));
}

const LS = {
  x: new Float32Array(64),
  z: new Float32Array(64),
  d: new Float32Array(64),
  h: new Float32Array(64),
  l: new Int8Array(64),
  reach: 0,
};
function connLevel(c, s) {
  const leaving = s < c.poly.len / 2;
  const e = leaving ? c.in : c.out;
  if (!e?.levels) return 0;
  const atB = leaving ? c.inIdx === 0 : c.outIdx !== 0;
  return levelAt(e, atB ? e.len - e.trimB : e.trimA);
}
function secondTurn(v, e, idx) {
  const c = v.isGhost ? v.yc : v.after?.c;
  return c?.in === e && c.inIdx === idx ? c : null;
}
function sideAhead({ lo, rollUp }, d) {
  return rollUp?.on ? lo + (rollUp.lo - lo) * Math.min(1, d / ROLL_UP.swing) : lo || 0;
}
function pathAhead(v, least = 0) {
  let n = 0;
  let d = 0;
  let poly = v.poly;
  let s = v.s + v.len / 2;
  let stage = 0;
  let across = v.conn;
  let le = v.conn ? null : v.e;
  let li = v.idx;
  const last = rolledUp(v) ? 2 : 0;
  const range = Math.max(clamp(v.v * 3 + 12, 14, 80), Math.min(least, 80));
  LS.reach = range + v.len / 2 + 1.5 + 2 * Math.abs(v.over?.want || v.lo || 0);
  while (d < range && n < 64) {
    if (s > poly.len) {
      s -= poly.len;
      let np = null;
      if (stage === 0) {
        if (v.conn) {
          np = (v.aheadFor === v.conn && v.ahead) || laneOf(v, v.conn.out, v.conn.outIdx);
          across = null;
          le = v.conn.out;
          li = v.conn.outIdx;
          stage = 2;
        } else if (v.next) {
          np = v.next.poly;
          across = v.next;
          stage = 1;
        }
      } else if (stage === 1) {
        np = (v.aheadFor === v.next && v.ahead) || laneOf(v, v.next.out, v.next.outIdx);
        across = null;
        le = v.next.out;
        li = v.next.outIdx;
        stage = 2;
      } else if (stage === 2) {
        across = secondTurn(v, le, li);
        np = across && across.poly;
        stage = 3;
      } else if (stage === 3) {
        le = across.out;
        li = across.outIdx;
        across = null;
        np = laneOf(v, le, li);
        stage = 4;
      }
      if (!np) break;
      poly = np;
      continue;
    }
    const p = poly.at(s);
    const lo = v.over ? offsetAhead(v, d) : stage <= last ? sideAhead(v, d) : 0;
    LS.x[n] = leftX(p, lo);
    LS.z[n] = leftZ(p, lo);
    LS.d[n] = d;
    LS.h[n] = Math.atan2(p.dz, p.dx);
    LS.l[n] = across ? connLevel(across, s) : laneLevel(le, li, s);
    n++;
    s += 1.5;
    d += 1.5;
  }
  return n;
}
const LEAD = { gap: 1e9, lv: 0, w: null };
const heldByMe = (v, W) => MAP.info.city && v.isGhost && !!v.conn && W.v < 0.3 && W.lead === TR.player;
const waitsFor = (W, v) => W.v < 0.3 && (W.lead === v || (!!v.isGhost && !!W.lead?.isPlayer));
const ridesAhead = (v, W) => rolledUp(W) && !W.rollUp.on && !waitsFor(W, v);
const squeezesPast = (v, W) => v.type !== W.type && (meetsCyclist(v, W) || meetsCyclist(W, v));
function apartFrom(v, W) {
  if (heldByMe(v, W) || squeezesPast(v, W)) return 0.05;
  return staysBehindRider(v, W) || ridesAhead(v, W) ? BIKE_GAP.town : 0.25;
}
const LEARNER_NEXT = { seconds: [1, 2], least: 0.8 };
const learnerTurnsInto = (P, { conn, e, idx }) =>
  MAP.info.city && !!P.jx && !conn && P.conn?.out === e && P.conn.outIdx !== idx && P.v >= LEARNER_NEXT.least;
const REAR_AXLE = 1.3;
function learnerMoving(P, seconds) {
  const { len, wid } = P;
  const turned = (P.yawRate || 0) * seconds;
  const way = P.sv * seconds;
  const h = P.h + turned;
  const x = P.x - Math.cos(P.h) * REAR_AXLE + Math.cos(P.h + turned / 2) * way + Math.cos(h) * REAR_AXLE;
  const z = P.z - Math.sin(P.h) * REAR_AXLE + Math.sin(P.h + turned / 2) * way + Math.sin(h) * REAR_AXLE;
  return { x, z, h, len, wid };
}
const LEARNER_WAY = { off: 0.5, step: 0.5, seconds: 3, metres: 20, brake: 3.5, late: 3, stands: 0.3, axle: 1 };
const learnerAt = (P) => (P.conn ? Math.max(0, P.s) : -P.apDist - P.len / 2);
const exitLane = (c) => c.out.lane[c.outIdx] || counterLane(c.out);
function alongWay(c, s) {
  const lane = c.appr || c.lead || c.in.lane[c.inIdx];
  const exit = exitLane(c);
  const { len } = c.poly;
  const at = (m) => {
    if (m < 0) return lane.at(Math.max(0, lane.len + m));
    return m > len ? exit.at(Math.min(m - len, exit.len)) : c.poly.at(m);
  };
  const [{ x, z }, rear, front] = [s, s - LEARNER_WAY.axle, s + LEARNER_WAY.axle].map(at);
  const h = Math.atan2(front.z - rear.z, front.x - rear.x);
  return { x, z, dx: Math.cos(h), dz: Math.sin(h), h };
}
function learnerWay(P) {
  const c = nextWay(P);
  if (!c || P.sv < 0) return null;
  return Math.abs(wrapPi(P.h - alongWay(c, learnerAt(P)).h)) < LEARNER_WAY.off ? c : null;
}
function learnerAfter(P, metres, way = P.conn) {
  const { x, z, h, len, wid } = P;
  if (!way) return { x: x + Math.cos(h) * metres, z: z + Math.sin(h) * metres, h, len, wid };
  const from = learnerAt(P);
  const nextLine = way.poly.len + exitLane(way).len - len / 2;
  const to = Math.min(from + metres, Math.max(from, nextLine));
  const [now, then] = [from, to].map((s) => alongWay(way, s));
  const [dx, dz] = [x - now.x, z - now.z];
  const left = dx * now.dz - dz * now.dx;
  const on = dx * now.dx + dz * now.dz;
  const at = { x: leftX(then, left) + then.dx * on, z: leftZ(then, left) + then.dz * on };
  return { ...at, h: h + then.h - now.h, len, wid };
}
const BACKING_NEXT = [1.5, 3];
const ROLLS_UP_TO_LINE = { near: 32, slowest: 1 };
function learnerAtLine(P, v) {
  const c = v.conn || v.next;
  if (!MAP.info.city || !c || P.jx || P.apNode !== c.node || !P.apConn || P.apConn.in === c.in) return null;
  if (P.apDist <= 0 || P.apDist > ROLLS_UP_TO_LINE.near) return null;
  const { e, dir, loc, len } = P;
  const q = e.poly.at(dir === 0 ? e.len - e.trimB - len / 2 : e.trimA + len / 2);
  return { x: leftX(q, -loc.d), z: leftZ(q, -loc.d), h: Math.atan2(q.dz, q.dx) + (dir === 0 ? 0 : Math.PI) };
}
function secondsToPass(v, metres) {
  const pace = Math.max(ROLLS_UP_TO_LINE.slowest, Math.min(v.v, (v.conn || v.next).vmax));
  const line = v.conn ? 0 : clamp(v.poly.len - v.s - v.len / 2, 0, metres);
  return (2 * line) / (v.v + pace) + (metres - line + v.len) / pace;
}
const meetsAtLine = (P, v) => (metres, along) => P.v * secondsToPass(v, metres) > P.apDist - P.len / 2 + along;
const nextWay = (P) => P.conn || P.apConn;
function learnerPassesBeside(P, c) {
  const way = nextWay(P);
  return MAP.info.city && way?.node === c.node && way.in === c.out && !c.node.cr[c.id + '|' + way.id];
}
const ROOM_TO_BACK_UP = 6;
const keptClear = (P, k) => (TR.learnerBacksUp && Math.cos(P.h - LS.h[k]) > 0.7 ? ROOM_TO_BACK_UP : 0);
function insideArea(v, { x, z, h, len }) {
  return Math.abs((v.x - x) * Math.cos(h) + (v.z - z) * Math.sin(h)) < (len + v.len) / 2 + 1;
}
function playerLead(v, P, n) {
  const room = v.wid / 2 + (P.v < 1 && ridesAgainstOneWay(v) ? 0.05 : 0.25);
  const area = TR.keepClear;
  if (area && !insideArea(v, area)) learnerInPath(area, area, n, room);
  const reach = Math.min(90, LS.reach + P.len / 2 + room);
  if (hyp(P.x - v.x, P.z - v.z) > reach) return;
  if (!v.conn || !learnerPassesBeside(P, v.conn)) learnerInPath(P, P, n, room);
  const atLine = learnerAtLine(P, v);
  if (atLine) learnerInPath(P, atLine, n, room, meetsAtLine(P, v));
  if (learnerTurnsInto(P, v)) {
    const toExit = P.conn.poly.len - learnerAt(P);
    for (const seconds of LEARNER_NEXT.seconds)
      learnerInPath(P, learnerAfter(P, Math.min(P.v * seconds, toExit)), n, room);
  }
  if (TR.learnerBacksUp && P.sv < -0.05)
    for (const seconds of BACKING_NEXT) learnerInPath(P, learnerMoving(P, seconds), n, room);
}
function learnerInPath(P, pose, n, room, meets = null) {
  const cx = Math.cos(pose.h);
  const cz = Math.sin(pose.h);
  for (let k = 0; k < n; k++) {
    if (LS.d[k] - 1 > LEAD.gap) return;
    const x = LS.x[k] - pose.x;
    const z = LS.z[k] - pose.z;
    const along = x * cx + z * cz;
    const beyondEnd = Math.max(0, Math.abs(along) - P.len / 2);
    const beyondSide = Math.max(0, Math.abs(z * cx - x * cz) - P.wid / 2);
    if (beyondEnd * beyondEnd + beyondSide * beyondSide >= room * room) continue;
    if (meets && !meets(LS.d[k], along)) continue;
    if (![k - 1, k, k + 1].some((q) => LS.l[clamp(q, 0, n - 1)] === (P.lv || 0))) continue;
    const g = Math.max(0, LS.d[k] - P.wid / 2 - 0.3 - keptClear(P, k));
    if (g < LEAD.gap) {
      LEAD.gap = g;
      LEAD.lv = meets ? 0 : P.v * Math.max(0, Math.cos(pose.h - LS.h[k]));
      LEAD.w = TR.player;
    }
    return;
  }
}
function leadCheck(v, W, n) {
  const wl = W.lv || 0;
  const dx = W.x - v.x;
  const dz = W.z - v.z;
  const r = (v.wid + W.wid) / 2 + apartFrom(v, W);
  const reach = Math.min(90, LS.reach + (W.len || 0) / 2 + r);
  if (dx * dx + dz * dz > reach * reach) return;
  const r2 = r * r;
  const hl = Math.max(0, W.len / 2 - W.wid / 2);
  const cx = Math.cos(W.h);
  const cz = Math.sin(W.h);
  for (let k = 0; k < n; k++) {
    if (LS.d[k] - 1 > LEAD.gap) return;
    for (let o = -1; o <= 1; o++) {
      const px = W.x + cx * hl * o - LS.x[k];
      const pz = W.z + cz * hl * o - LS.z[k];
      if (px * px + pz * pz < r2) {
        if (wl !== LS.l[k] && wl !== LS.l[Math.max(0, k - 1)] && wl !== LS.l[Math.min(n - 1, k + 1)]) break;
        const g = Math.max(0, LS.d[k] - W.wid / 2 - 0.3);
        if (g < LEAD.gap) {
          LEAD.gap = g;
          LEAD.lv = W.v * Math.max(0, Math.cos(W.h - LS.h[k]));
          LEAD.w = W;
        }
        return;
      }
    }
  }
}
const QUEUED = { stands: 0.5, near: 25, look: 14, step: 0.5, room: 0.2, keeps: 0.8 };
function linesAhead(v) {
  const c = v.conn || v.next;
  const lane = c && ((v.aheadFor === c && v.ahead) || laneOf(v, c.out, c.outIdx));
  return v.conn || !c ? [v.poly, lane] : [v.poly, c.poly, lane];
}
const frontTouches = (v, q, W) =>
  [-1, 1].some((side) => {
    const across = (side * v.wid) / 2;
    const x = q.x + (q.dx * v.len) / 2 - q.dz * across;
    const z = q.z + (q.dz * v.len) / 2 + q.dx * across;
    return boxGap(W, x, z) < QUEUED.room;
  });
function queueBeside(v, W) {
  const street = v.conn ? v.conn.out : v.next?.out;
  if (W.v > QUEUED.stands || W.conn || (W.e !== street && W.e !== v.e) || W.poly === v.poly) return;
  if (hyp(W.x - v.x, W.z - v.z) > QUEUED.near) return;
  const look = Math.max(QUEUED.look, v.looksPast || 0);
  let metres = 0;
  let s = v.s;
  for (const line of linesAhead(v)) {
    for (; line && s <= line.len && metres < look; s += QUEUED.step, metres += QUEUED.step) {
      if (!frontTouches(v, line.at(s), W)) continue;
      const gap = Math.max(0, metres - QUEUED.keeps);
      if (gap < LEAD.gap) Object.assign(LEAD, { gap, lv: 0, w: W });
      return;
    }
    s -= line?.len ?? 0;
  }
}
const LETS_BY = { near: 24, far: 12, step: 0.5, slowest: 1.5, keeps: 0.6, waitsWith: [0.5, 0.35, 0.2, 0.1] };
const BRAKES_FOR_LEARNER = { beside: 3, across: 8.5 };
const LEARNER_ROOM = {
  drives: { room: 0.2, sure: 0.4 },
  waits: { room: 0.35, sure: 1 },
  close: { room: 0.1, sure: 0.4 },
};
function learnerStopsIn(P, way, c) {
  const { node } = way;
  const shared = node.cr[way.id + '|' + c.id];
  const gives = !!shared && yieldsTo(way, c);
  if (P.jx && !gives) return Infinity;
  const toLine = P.jx ? 0 : P.apDist;
  const toItsWay = gives ? shared[0] - learnerAt(P) - P.len / 2 : 0;
  const metres = metresToStop(P);
  if (metres < Math.max(toLine, toItsWay) + LEARNER_WAY.late) return metres;
  const room = (node.type === 'light' ? !hasGreen(node, way) : gives) ? toLine : toItsWay;
  return !P.jx && P.v * P.v < 2 * LEARNER_WAY.brake * room ? room : Infinity;
}
function learnerPath(P, way, c) {
  const { x, z, h, len, wid, v } = P;
  const { step, seconds, metres, stands } = LEARNER_WAY;
  const at = way ? learnerAt(P) : 0;
  const goes = v < stands ? 0 : way ? metres : Math.min(metres, v * seconds);
  const far = Math.min(goes, way ? learnerStopsIn(P, way, c) : Infinity);
  const path = [{ x, z, h, len, wid, from: 0, to: 0 }];
  for (let ahead = (Math.floor(at / step) + 1) * step - at; ahead <= far; ahead += step) {
    const pose = way ? learnerAfter(P, ahead, way) : learnerMoving(P, ahead / v);
    path.push({ ...pose, from: ahead / v, to: ahead / v });
  }
  if (far < goes || v < stands) path.at(-1).to = Infinity;
  return path;
}
const IN_FRONT = { ahead: [0.6, 1.4, 2.2], seconds: [0, 0.4, 0.8], room: 0.2 };
function learnerInFront(v, P) {
  const path = IN_FRONT.seconds.map((t) => learnerAfter(P, P.v * t, null));
  return IN_FRONT.ahead.some((metres) => {
    const q = v.poly.at(Math.min(v.s + metres, v.poly.len));
    return [-1, 0, 1].some((side) => {
      const left = (v.lo || 0) + (v.wid * side) / 2;
      const x = leftX(q, left) + (q.dx * v.len) / 2;
      const z = leftZ(q, left) + (q.dz * v.len) / 2;
      return path.some((pose) => boxGap(pose, x, z) < IN_FRONT.room);
    });
  });
}
function metresToLearner(v, P) {
  const c = v.conn;
  if (!P || !MAP.info.city || v.isGhost || !c || (v.lv || 0) !== (P.lv || 0)) return Infinity;
  const [x, z] = [P.x - v.x, P.z - v.z];
  if (hyp(x, z) > LETS_BY.near || (!P.jx && (P.e !== c.out || P.dir === c.outIdx))) return Infinity;
  if (x * Math.cos(v.h) + z * Math.sin(v.h) < -P.len / 2) return Infinity;
  const way = learnerWay(P);
  if (way === c) return Infinity;
  const path = learnerPath(P, way, c);
  const cars = outlineOf(c);
  const { step, keeps } = LETS_BY;
  const end = Math.min(v.s + LETS_BY.far, (cars.length - 1) * SWINGS_OUT.step);
  const arrives = (s) => (s - v.s) / Math.max(v.v, LETS_BY.slowest);
  const touches = (s, room, when) => {
    const q = cars[Math.round(s / SWINGS_OUT.step)];
    const [len, wid] = [v.len + 2 * room, v.wid + 2 * room];
    const car = { x: leftX(q, v.lo || 0), z: leftZ(q, v.lo || 0), h: q.h, len, wid };
    return path.some((pose) => when(pose) && contactTime(car, pose) < Infinity);
  };
  const meeting = ({ room, sure }) => {
    for (let s = (Math.floor(v.s / step) + 1) * step; s < end; s += step) {
      const t = arrives(s);
      if (touches(s, room, ({ from, to }) => t > from - sure && t < to + sure)) return s;
    }
    return Infinity;
  };
  const { drives, waits, close } = LEARNER_ROOM;
  const meets = meeting(P.v < LEARNER_WAY.stands ? close : v.givesRoom ? waits : drives);
  if (meets === Infinity) return Infinity;
  const { beside, across } = BRAKES_FOR_LEARNER;
  const crosses = way && c.node.cr[c.id + '|' + way.id];
  const brake = crosses ? across : beside;
  const nearest = v.s + (v.v * v.v) / (2 * brake);
  for (const room of LETS_BY.waitsWith)
    for (let s = meets - step; s > nearest - step; s -= step) {
      const place = Math.max(s, nearest);
      if (!touches(place, room, ({ to }) => to > arrives(place) - close.sure)) return place - v.s;
    }
  if (crosses && c.turn === 'straight') return learnerInFront(v, P) ? 0 : Infinity;
  return Math.max(0, meeting(close) - keeps - v.s);
}
const noRoom = new WeakMap();
function noRoomUntil(a, b) {
  const known = noRoom.get(a) || noRoom.set(a, new Map()).get(a);
  if (!known.has(b)) {
    let last = -1;
    outlineOf(b).forEach((car, i) => {
      if (i % 2 === 0 && outlineOf(a).some((other) => contactTime(car, other) < Infinity)) last = i;
    });
    known.set(b, last * SWINGS_OUT.step);
  }
  return known.get(b);
}
function learnerComesOut(v, c, front) {
  const P = TR.player;
  if (!P || v.isGhost || v.type === 'bike' || P.v < LEARNER_WAY.stands || !learnerPassesBeside(P, c)) return false;
  const way = nextWay(P);
  const until = noRoomUntil(c, way);
  if (until < 0 || learnerStopsIn(P, way, c) < Infinity) return false;
  const metres = front - WAITS_BEFORE - (c.back || 0);
  if (v.v > 1 && v.v * v.v > 2 * BRAKES_FOR_LEARNER.beside * metres) return false;
  return P.jx ? P.s < until : P.apDist / P.v < secondsPullingAway(v, front + c.poly.len, c.vmax);
}
const VEH_GRID = { cell: 128, slack: 8, arr: null, t: -1, g: null, near: [] };
function vehGridStale(G) {
  const items = G.g.items;
  const n = items.length;
  return (
    G.arr !== TR.veh ||
    G.t !== TR.time ||
    TR.veh.length < n ||
    (n > 0 && (TR.veh[0] !== items[0] || TR.veh[n - 1] !== items[n - 1]))
  );
}
function vehiclesNear(x, z, r) {
  const G = VEH_GRID;
  if (!G.g || vehGridStale(G)) {
    G.arr = TR.veh;
    G.t = TR.time;
    G.g = makeGrid(G.cell);
    for (const w of TR.veh) gridAdd(G.g, w, w.x, w.z);
  }
  gridNear(G.g, x, z, r + G.slack, G.near);
  for (let i = G.g.items.length; i < TR.veh.length; i++) G.near.push(i);
  return G.near;
}
function sameMouth(v, W) {
  const c = v.conn;
  const wc = W.conn;
  if (W === v || !wc || wc === c || wc.node !== c.node || wc.in !== c.in || wc.inIdx !== c.inIdx) return;
  if (!(W.s > v.s)) return;
  const a = c.poly.at(0);
  const b = wc.poly.at(0);
  if (hyp(a.x - b.x, a.z - b.z) > 1) return;
  const g = Math.max(0, W.s - v.s - ((W.len || 4.3) + v.len) / 2);
  if (g < LEAD.gap) {
    LEAD.gap = g;
    LEAD.lv = W.v || 0;
    LEAD.w = W;
  }
}
const sameExit = (c, o) =>
  MAP.info.city && c.in === o.in && c.out === o.out && c.outIdx === o.outIdx && !c.bike && !o.bike;
function roomBehind(v, c, P) {
  const toExit = c.poly.len - (v.conn ? v.s : v.s - v.poly.len);
  return toExit - (P.conn.poly.len - P.s) - (v.len + P.len) / 2;
}
function followIntoExit(v, P) {
  const c = v.conn || v.next;
  if (!c || !P.conn || c === P.conn || !sameExit(c, P.conn)) return;
  const gap = roomBehind(v, c, P);
  if (gap > 0 && gap < LEAD.gap) Object.assign(LEAD, { gap, lv: P.v, w: P });
}
const HEAD_LOCK = { after: 5, passes: 8 };
const passesBy = (v, W) => v.passing === W && TR.time < v.passUntil;
function freeHeadLock(v, dt) {
  const W = v.lead;
  const locked = !!W && W.lead === v && v.v < 0.3 && W.v < 0.3;
  v.lockT = locked ? (v.lockT || 0) + dt : 0;
  if (v.lockT < HEAD_LOCK.after || passesBy(W, v) || (W.conn && !v.conn)) return;
  Object.assign(v, { passing: W, passUntil: TR.time + HEAD_LOCK.passes, lockT: 0 });
}
function letBusOut(v, b) {
  if (v.conn || v.e !== b.e || v.idx !== b.idx || !isMotor(v) || !stillPullingOut(b)) return;
  const gap = b.s - v.s - (b.len + v.len) / 2;
  if (gap > 0 && gap < LEAD.gap) Object.assign(LEAD, { gap, lv: b.v, w: b });
}
function leader(v, least = 0) {
  const n = pathAhead(v, least);
  LEAD.gap = 1e9;
  LEAD.lv = 0;
  LEAD.w = null;
  for (const i of vehiclesNear(v.x, v.z, 90)) {
    const W = TR.veh[i];
    if (W === v || passesBy(v, W)) continue;
    leadCheck(v, W, n);
    if (v.isGhost && MAP.info.city) queueBeside(v, W);
  }
  for (const W of TR.peds) if (W.onRoad) leadCheck(v, W, n);
  if (TR.player && !v.isGhost) playerLead(v, TR.player, n);
  if (TR.bus && TR.bus.st === 'go') {
    leadCheck(v, TR.bus, n);
    letBusOut(v, TR.bus);
  }
  for (const W of TR.trams) leadCheck(v, W, n);
  if (TR.player?.jx && !v.isGhost) followIntoExit(v, TR.player);
  if (MAP.info.city && v.conn) {
    for (const i of vehiclesNear(v.x, v.z, 40)) sameMouth(v, TR.veh[i]);
    if (TR.player && !v.isGhost && TR.player.jx) sameMouth(v, TR.player);
  }
  return LEAD;
}

export const edgeS = (v) =>
  v.e.narrow ? v.e.poly.project(v.x, v.z).s : v.idx === 0 ? v.e.trimA + v.s : v.e.len - v.e.trimB - v.s;
export function railClosed() {
  const t = (TR.time + 30) % 95;
  return t > 73 ? t - 73 : -1;
}
const COMING_NEAR = 9;
export const carComing = (P, seconds) =>
  TR.veh.some((w) => {
    if (w.isGhost || w.v < 0.3) return false;
    const x = P.x - w.x;
    const z = P.z - w.z;
    const nearing = x * Math.cos(w.h) + z * Math.sin(w.h) > -COMING_NEAR / 2;
    return nearing && hyp(x, z) < COMING_NEAR + w.v * seconds;
  });
const canStopBefore = (w, room) => room > (w.v * w.v) / 5 + w.len / 2 + 1;
const turnsInAt = ({ s, conn: { poly, out: e, outIdx } }) =>
  outIdx === 0 ? e.trimA - poly.len + s : e.len - e.trimB + poly.len - s;
const WAITS_AT_NARROW = 10;
export function letsOthersThrough(v) {
  const { s0, s1, side, letThrough } = v.e.narrow;
  if (!letThrough || v.idx === (side < 0 ? 1 : 0)) return false;
  return canStopBefore(v, v.idx === 0 ? s0 - WAITS_AT_NARROW - edgeS(v) : edgeS(v) - s1 - WAITS_AT_NARROW);
}
function narrowGap(v, e) {
  const nw = e.narrow;
  const bi = nw.side < 0 ? 1 : 0;
  const es = edgeS(v);
  const a = nw.s0 - WAITS_AT_NARROW;
  const b = nw.s1 + WAITS_AT_NARROW;
  const inside = (q) => q > a && q < b;
  if (inside(es)) return 1e9;
  const dist = v.idx === 0 ? a - es : es - b;
  if (dist < 0 || dist > 45) return 1e9;
  let wait = letsOthersThrough(v);
  const chk = (W, widx, wes) => {
    if (widx === v.idx) return;
    if (inside(wes)) {
      if (W.isPlayer && waitsBeforeNarrow(W, e)) return;
      if (v.idx === bi || W.v > 0.5 || (wes > nw.s0 - 3 && wes < nw.s1 + 3)) wait = true;
      return;
    }
    if (v.idx !== bi) return;
    const wd = widx === 0 ? a - wes : wes - b;
    if (nw.letThrough && (W.v < 0.5 || (!W.isPlayer && canStopBefore(W, wd)))) return;
    const reach = Math.max(22, W.v * 5) + (MAP.info.city && v.isGhost ? v.v * 3 : 0);
    if (wd >= 0 && wd < reach && (W.v > 0.5 || wd < 8)) wait = true;
  };
  for (const W of TR.veh) {
    if (W === v || !(isMotor(W) || nw.live)) continue;
    if (!W.conn && W.e === e) chk(W, W.idx, edgeS(W));
    else if (v.isGhost && W.conn?.out === e) chk(W, W.conn.outIdx, turnsInAt(W));
  }
  const P = TR.player;
  if (P && !v.isGhost && P.e === e && !P.jx) chk(P, P.dir, P.es);
  return wait ? Math.max(0, dist - v.len / 2 - 2) : 1e9;
}
const inNarrow = (v, e) => !!e.narrow && (!e.narrow.live || hyp(v.x - STREET.van.car.x, v.z - STREET.van.car.z) < 14);
function narrowBusyFrom(e, idx) {
  const nw = e.narrow;
  const a = nw.s0 - 10;
  const b = nw.s1 + 10;
  const entry = idx === 0 ? e.trimA : e.len - e.trimB;
  if ((idx === 0 ? a - entry : entry - b) > 40) return false;
  const inside = (q) => q > a && q < b;
  for (const W of TR.veh) if (W.e === e && !W.conn && isMotor(W) && W.idx !== idx && inside(edgeS(W))) return true;
  const P = TR.player;
  return !!(P && P.e === e && !P.jx && P.dir !== idx && inside(P.es));
}
function turnCrossGap(v, e, ready = false) {
  let gap = 1e9;
  for (const p of TR.peds) {
    if (!p.turnCross || p.e !== e || p.state === 'leave') continue;
    if (ready && p.state !== 'kerb' && p.state !== 'cross') continue;
    const cs = v.idx === 0 ? p.cs - e.trimA : e.len - e.trimB - p.cs;
    const g = cs - 3 - v.s - v.len / 2;
    if (g > -1.5) gap = Math.min(gap, Math.max(g, 0));
  }
  return gap;
}
function turnCrossGapAhead(v) {
  const c = v.conn;
  const e = c.out;
  let gap = 1e9;
  for (const p of TR.peds) {
    if (!p.turnCross || p.e !== e || (p.state !== 'kerb' && p.state !== 'cross')) continue;
    const cs = c.outIdx === 0 ? p.cs - e.trimA : e.len - e.trimB - p.cs;
    const g = c.poly.len - v.s + cs - 3 - v.len / 2;
    if (g > -1.5) gap = Math.min(gap, Math.max(g, 0));
  }
  return gap;
}
export function zebraBusy(e) {
  for (const p of TR.peds) if (p.zebra && p.e === e && (p.state === 'wait' || p.state === 'cross')) return true;
  return false;
}

const taskSite = (x, z) =>
  (MAP.role.sites || []).some((q) => {
    const n = MAP.nodes[q.node];
    return hyp(x - n.x, z - n.z) < 38;
  });

const ROLL = { creeps: 1, slow: 2.5, push: 1, reacts: 1, brakes: 2, eases: 1.25, spare: 0.1, close: 2, beside: 1.2 };
function metresToStop({ v, acc }) {
  const calmly = v < ROLL.slow && acc < ROLL.push ? v * ROLL.reacts + (v * v) / (2 * ROLL.brakes) : Infinity;
  const asNow = acc < 0 ? (v * v) / (-2 * acc) : Infinity;
  return Math.min(v < ROLL.creeps ? v * 2 : calmly, asNow * ROLL.eases + v * ROLL.spare);
}
function staysBeside(body, poly) {
  for (let s = 0; s <= poly.len; s += 0.5) {
    const p = poly.at(s);
    if (boxGap(body, p.x, p.z) < ROLL.beside) return false;
  }
  return true;
}
const turnsLeftAtLight = ({ conn: c }) => c.turn === 'left' && c.node.type === 'light';
function learnerStopsShortOfPath(P, c, r) {
  const room = r[0] - P.s - P.len / 2;
  const gives = yieldsTo(P.conn, c);
  if (!gives && P.v < ROLL.creeps) return P.v * 2 < room;
  if (!gives && !turnsLeftAtLight(P)) return false;
  const metres = metresToStop(P);
  if (metres < room) return true;
  return gives && metres < room + P.len / 2 && staysBeside(learnerAfter(P, metres), c.poly);
}
export function waitsBeforeNarrow(P, e) {
  const { s0, s1, side } = e.narrow;
  if (P.dir !== (side < 0 ? 1 : 0)) return false;
  const room = (P.dir === 0 ? s0 - P.es : P.es - s1) - P.len / 2;
  const metres = metresToStop(P);
  return metres < Math.max(-1, room) + ROLL.close && staysBeside(learnerAfter(P, metres), e.lane[1 - P.dir]);
}
function waitsToTurn(W, c) {
  const r = c.node.cr[c.id + '|' + W.conn.id];
  if (!r || !yieldsTo(W.conn, c)) return false;
  if (!W.isPlayer) return !!W.inside;
  return (W.v < ROLL.creeps || turnsLeftAtLight(W)) && learnerStopsShortOfPath(W, c, r);
}

const ROOM_SLOW = 2.5;
const ROOM_PATIENCE = 25;
const SHORT_ROOM = 12;
const SURE_ROOM = 1.5;
const QUEUE_SPACE = 2;
const LAST_PATIENCE = 120;

function exitRoomFrom(c, W, ln, held) {
  if (W.type === 'bike' && !W.carLane) return 1e9;
  if (W.v >= ROOM_SLOW && !held) return 1e9;
  const half = (W.len || 4.3) / 2;
  if (W.isPlayer) {
    if (W.jx) {
      const pc = W.conn;
      if (!pc || pc.node !== c.node || pc.out !== c.out || pc.outIdx !== c.outIdx) return 1e9;
      if (waitsToTurn(W, c)) return 1e9;
      return W.s - pc.poly.len - half + W.v;
    }
    if (W.e !== c.out || W.dir !== c.outIdx || W.es == null) return 1e9;
    return laneS(c.out, c.outIdx, W.es) - half + W.v;
  }
  if (W.conn) {
    const wc = W.conn;
    if (turnsLeftOutOf(W, c)) return ln.len + W.s - half + W.v;
    if (wc.node !== c.node || wc.out !== c.out || wc.outIdx !== c.outIdx || waitsToTurn(W, c)) return 1e9;
    return W.s - wc.poly.len - half + W.v;
  }
  if (W.e !== c.out || W.idx !== c.outIdx) return 1e9;
  const s = W.poly === ln || W.poly === (W.next && (W.next.appr || W.next.lead)) ? W.s : ln.project(W.x, W.z).s;
  return s - half + W.v;
}

const PAIR_CLEAR = 3;
const pairHeld = (c) =>
  !!c.out.pairLink && sigState(endNode(c.out, c.outIdx), c.out.id, TR.time + PAIR_CLEAR, 'straight') !== 'g';

const SHORT_EXIT = 30;
function redBeyond(c) {
  const n = endNode(c.out, c.outIdx);
  if (n.type !== 'light' || c.out.lane[c.outIdx].len > SHORT_EXIT) return false;
  return sigState(n, c.out.id, TR.time + PAIR_CLEAR, 'straight') !== 'g';
}
const RESTS = { below: 6, brakes: -0.3 };
const comesToRest = (W, v) => MAP.info.city && !!v?.isGhost && W.v < RESTS.below && W.acc < RESTS.brakes;
const inOrInto = (U, e) =>
  U.conn ? U.conn.out === e && U.after?.e === e && [U.after.idx, U.after.c] : U.e === e && [U.idx, U.next];
function turnsLeftAtPair(W, c) {
  if (!c.out.pairLink) return false;
  const [idx, next] = inOrInto(W, c.out) || [];
  return idx === c.outIdx && next?.turn === 'left';
}
const turnsLeftOutOf = ({ conn }, { out, outIdx }) =>
  !!out.pairLink && conn?.in === out && conn.inIdx === outIdx && conn.turn === 'left';
function exitRoom(c, v, learner) {
  const ln = c.out.lane[c.outIdx];
  const held = pairHeld(c) || (MAP.info.city && !(v && v.isPlayer) && redBeyond(c));
  const mayStop = (W) => comesToRest(W, v) || (!v?.isPlayer && turnsLeftAtPair(W, c));
  const P = learner === v || v.isGhost ? null : learner;
  const others = TR.veh.filter((W) => W !== v && ((W.conn ? W.conn.out : W.e) === c.out || turnsLeftOutOf(W, c)));
  let room = P ? exitRoomFrom(c, P, ln, held) : 1e9;
  for (const W of others) room = Math.min(room, exitRoomFrom(c, W, ln, held || mayStop(W)));
  if (room > 1e8 || v.isPlayer) return room;
  if (P) others.push(P);
  const goFirst = others.filter((W) => exitRoomFrom(c, W, ln, true) < room - 0.1);
  return goFirst.reduce((left, W) => left - W.len - QUEUE_SPACE, room);
}

function standsOnZebra(c, room, len) {
  const o = c.out;
  if (o.zebra == null || room > 1e8) return false;
  const zs = laneS(o, c.outIdx, o.zebra);
  const front = room - 1;
  return front > zs - 2.5 && front - len < zs + 2.5;
}

export function exitFull(v, c, learner = TR.player) {
  if (!c || c.bike || !c.out || c.node.type === 'roundabout' || c.node.type === 'pass') return false;
  const len = v.len || 4.3;
  const room = exitRoom(c, v, learner);
  return room < len + (MAP.info.city ? 3.5 : 1.5) || standsOnZebra(c, room, len);
}

const learnerFillsExit = (v, c) => v.type !== 'bike' && exitFull(v, c) && !exitFull(v, c, null);

function learnerLeftAhead(c) {
  const P = TR.player;
  if (!P || !MAP.info.city) return false;
  if (P.conn) return P.conn.out === c.out && P.conn.outIdx !== c.outIdx;
  return P.e === c.out && P.dir !== c.outIdx && P.apNode === c.node && P.apConn?.turn === 'left';
}
function pairLeftAhead(c, isLearner) {
  if (!c.out.pairLink) return false;
  if (!isLearner && learnerLeftAhead(c)) return true;
  return TR.veh.some((U) => {
    const [idx, next] = inOrInto(U, c.out) || [];
    return !!next && idx !== c.outIdx && next.turn === 'left' && next.node === c.node;
  });
}
const PAIR_TURN = { green: 6, line: 4, starts: 4, idle: 10 };
function countAtPair(v, taken, dt) {
  v.pairIdle = taken || v.v > 0.3 ? 0 : (v.pairIdle || 0) + dt;
  if (taken) v.pairT = (v.pairT || 0) + dt;
  else if (v.pairIdle > PAIR_TURN.idle) v.pairT = 0;
}
const hasGreen = (n, o) => sigState(n, o.in.id, TR.time, o.sigTurn || o.turn) === 'g';
function longerAtPair(c, waited, isLearner) {
  const least = Math.max(PAIR_TURN.green, waited);
  const comes = ({ apConn: o }) => o?.out === c.out && o.outIdx !== c.outIdx && hasGreen(o.node, o);
  const first = (W) => W.pairT > least && !(W.pairIdle > PAIR_TURN.starts) && W.apDist < PAIR_TURN.line && comes(W);
  return TR.veh.some(first) || (!isLearner && !!TR.player && first(TR.player));
}
function waitedOnThisSide(c) {
  const beside = ({ apConn: o, apDist }) => o?.in === c.in && o.out === c.out && apDist < PAIR_TURN.line;
  return Math.max(TR.player?.pairT || 0, ...TR.veh.filter(beside).map((W) => W.pairT || 0));
}
function othersTurnAtPair(v, c, dt) {
  if (!c.out.pairLink || v.type === 'bike') return false;
  const taken = pairLeftAhead(c, v.isGhost);
  if (v.isGhost) return taken || longerAtPair(c, waitedOnThisSide(c), true);
  if (taken || !longerAtPair(c, v.pairT || 0, false)) countAtPair(v, taken, dt);
  return taken || longerAtPair(c, v.pairT || 0, false);
}
function learnerAtPair(P, dt) {
  const c = P.apConn;
  if (P.jn || !c?.out.pairLink) P.pairT = 0;
  else if (P.apDist < PAIR_TURN.line && hasGreen(c.node, c)) {
    const taken = pairLeftAhead(c, true);
    if (taken || !longerAtPair(c, P.pairT || 0, true)) countAtPair(P, taken, dt);
  }
}
function stillUnsure(v, dt) {
  v.unsureT = v.v < 0.5 ? Math.max(0, (v.unsureT || 0) - dt) : 0;
  return v.unsureT > 0;
}
function waitForRoom(v, c, dt) {
  if (othersTurnAtPair(v, c, dt)) return true;
  if (v.type === 'bike' || !exitFull(v, c)) {
    v.roomT = 0;
    return v.isGhost && stillUnsure(v, dt);
  }
  v.unsureT = MAP.info.city ? SURE_ROOM : 0;
  v.roomT = heldQueueOn(c) ? 0 : (v.roomT || 0) + (redQueueOn(c) ? 0 : dt);
  if (v.isGhost || !!c.out.pairLink || v.roomT < ROOM_PATIENCE) return true;
  return c.out.lane[c.outIdx].len < SHORT_ROOM && (takeOtherWay(v, c) || v.roomT < LAST_PATIENCE);
}
function takeOtherWay(v, c) {
  const from = (x) => x.lead || x.appr || null;
  const other = (c.node.connMap[c.in.id] || []).find(
    (x) =>
      x !== c &&
      !x.bike &&
      !x.closed &&
      !x.out.noAI &&
      !x.far &&
      from(x) === from(c) &&
      leadsOn(x.out, x.outIdx) &&
      !comesBack(x, v.lastConn) &&
      !exitFull(v, x),
  );
  if (!other) return false;
  v.next = other;
  v.roomT = 0;
  preChoose(v, other);
  return true;
}
const heldQueueOn = (c) => TR.veh.some((W) => W.jamHold && W.e === c.out && W.idx === c.outIdx);
const IN_QUEUE = 8;
function queuesAtRed(W) {
  for (let k = 0; k < IN_QUEUE && W.lead?.v < ROOM_SLOW && !W.lead.isPlayer; k++) W = W.lead;
  const { apNode: n, apConn: c } = W;
  return n?.type === 'light' && !!c && sigState(n, c.in.id, TR.time, c.sigTurn || c.turn) !== 'g';
}
const redQueueOn = (c) => TR.veh.some((W) => W.e === c.out && W.idx === c.outIdx && W.v < ROOM_SLOW && queuesAtRed(W));

const learnerConnAt = (W, n) => (W.jn === n ? W.conn : W.apNode === n ? W.apConn : null);
const zebraNearMouth = (c) =>
  c.out.zebra != null &&
  (c.outIdx === 0 ? c.out.zebra - c.out.trimA : c.out.len - c.out.trimB - c.out.zebra) < 25 &&
  zebraBusy(c.out);
const comesSoon = (W) => W.v > 1 && W.apDist < (W.type === 'bike' ? 25 : W.v * 5.5);
const stuckInside = (W) => MAP.info.city && W.v < 0.2 && (W.isPlayer ? TR.time - W.movedAt : W.stuckT || 0) > 4;
function roadUserHasWay(n, pc, v) {
  for (const W of TR.veh) {
    if (W === v) continue;
    if (W.jn === n && W.conn) {
      const r = n.cr[pc.id + '|' + W.conn.id];
      if (r && W.s - W.len / 2 < r[1] && !stuckInside(W) && !waitsToTurn(W, pc)) return true;
    } else if (W.apNode === n && W.apConn && comesSoon(W) && yieldsTo(pc, W.apConn)) return true;
  }
  return false;
}
function learnerHeldLegally(W, n, v) {
  const pc = learnerConnAt(W, n);
  if (!pc) return false;
  const held =
    (pc.turn !== 'straight' &&
      TR.peds.some((p) => p.turnCross && p.e === pc.out && (p.state === 'kerb' || p.state === 'cross'))) ||
    zebraNearMouth(pc) ||
    roadUserHasWay(n, pc, v);
  if (held) W.heldAt = TR.time;
  const since = TR.time - (W.heldAt ?? -99);
  return since >= 0 && since < 2.5;
}
const learnerStarting = (W) => W.v > 0.3 || W.acc > 0.2;
function yieldBackGap(v) {
  const P = TR.player;
  if (!v.wentFirst || !P || v.isGhost || !learnerStarting(P)) return 1e9;
  const c = v.conn || v.next;
  if (!c) return 1e9;
  const n = c.node;
  const pc = learnerConnAt(P, n);
  if (!pc || !yieldsTo(c, pc)) return 1e9;
  const r = n.cr[pc.id + '|' + c.id];
  if (!r) return 1e9;
  const rp = n.cr[c.id + '|' + pc.id];
  if (P.jn === n && rp && P.s - P.len / 2 > rp[1]) return 1e9;
  const pos = v.conn ? v.s : v.s - v.poly.len;
  const gap = r[0] - pos - v.len / 2 - 1;
  return gap > (v.v * v.v) / 9 ? gap : 1e9;
}

function learnerComesAcross(n, c) {
  const P = TR.player;
  const pc = P && learnerConnAt(P, n);
  if (!pc || pc.in === c.in) return false;
  const across = groupOf(n, pc.in.id) !== groupOf(n, c.in.id);
  return across && (P.jn === n || P.apDist < 120);
}
const INSIDE = { most: 7, before: 1 };
const waitingPoints = new WeakMap();
export function waitingPoint(c) {
  if (waitingPoints.has(c)) return waitingPoints.get(c);
  const n = c.node;
  let point = 0;
  if (MAP.info.city && n.type === 'light' && c.turn === 'left' && !c.bike && !c.in.pairLink && !c.out.pairLink) {
    const crossing = n.conns.filter((o) => o.in !== c.in && !!n.cr[o.id + '|' + c.id]);
    const oncoming = crossing.filter((o) => yieldsTo(c, o)).map((o) => o.in);
    const first = Math.min(...crossing.filter((o) => oncoming.includes(o.in)).map((o) => n.cr[o.id + '|' + c.id][0]));
    if (oncoming.length)
      point = clearOfTracks(tramways(MAP, cityFacts()), c.poly, clamp(first - INSIDE.before, 0, INSIDE.most));
  }
  waitingPoints.set(c, point);
  return point;
}
const ROLLS_IN_AFTER = 5;
function rollsIn(v, n, c) {
  if (!waitingPoint(c) || (!v.isGhost && (!isMotor(v) || v.waitT < ROLLS_IN_AFTER))) return false;
  const standsThere = (W) => {
    const o = (W.isPlayer ? W.jn === n : W !== v && W.inside) && learnerConnAt(W, n);
    return !!o && !!n.cr[c.id + '|' + o.id] && !yieldsTo(c, o);
  };
  return !TR.veh.some(standsThere) && (v.isGhost || !TR.player || !standsThere(TR.player));
}
function crossingComes(v, n, c) {
  const comes = (W) =>
    W.apNode === n &&
    !!W.apConn &&
    W.v > 1 &&
    W.apDist < W.v * 3.5 &&
    !!n.cr[c.id + '|' + W.apConn.id] &&
    sigState(n, W.apConn.in.id, TR.time, W.apConn.sigTurn || W.apConn.turn) === 'g';
  return TR.veh.some(comes) || (!v.isGhost && !!TR.player && comes(TR.player));
}
const OVER_LINE = { wheels: 0.8, brake: 6, yellow: 1.5 };
const shortStop = ({ v }) => (v * v) / (2 * OVER_LINE.brake);
const stillYellow = (n, c) => sigState(n, c.in.id, TR.time + OVER_LINE.yellow, c.sigTurn || c.turn) === 'y';
const mayClear = (v, n, c, front) =>
  !!v.conn || (front + OVER_LINE.wheels < shortStop(v) && (stillYellow(n, c) || front + v.len / 2 < shortStop(v)));
const leftTurnerClears = (v, n, c, front) =>
  v.inside && mayClear(v, n, c, front)
    ? sigState(n, c.in.id, TR.time, c.sigTurn || c.turn) !== 'g' && !crossingComes(v, n, c)
    : clearsFromLine(v, n, c, front);
const clearsFromLine = (v, n, c, front) =>
  c.turn === 'left' &&
  (v.waiting || !v.isGhost) &&
  v.waitT > 0 &&
  front < (v.isGhost ? 0 : 2.5) &&
  sigState(n, c.in.id, TR.time, c.sigTurn || c.turn) === 'y' &&
  sigState(n, c.in.id, TR.time + (v.isGhost || v.v < 0.3 ? 2 : 0.4), c.sigTurn || c.turn) === 'y' &&
  !learnerComesAcross(n, c);
const stopsAtLight = (W, n, apC, apD) =>
  sigState(n, apC.in.id, TR.time, apC.sigTurn || apC.turn) !== 'g' &&
  (W.isPlayer ? W.v < 0.3 : apD > (W.v * W.v) / 6 + 1);
const heldAtPair = (W, n, apC, apD) =>
  /^r/.test(sigState(n, apC.in.id, TR.time, apC.sigTurn || apC.turn)) && (W.v < 0.3 || apD > (W.v * W.v) / 6 + 1);
const TIGHT = 2.2;
function tightPair(a, b) {
  if (!MAP.info.city) return false;
  const memo = a.tight || (a.tight = new Map());
  if (memo.has(b)) return memo.get(b);
  let near = false;
  for (let i = 0; i <= a.poly.len && !near; i += 1) {
    const p = a.poly.at(i);
    near = b.poly.project(p.x, p.z).dist < TIGHT;
  }
  memo.set(b, near);
  return near;
}
function convergingLanes(c, other) {
  if (!MAP.info.city || c.in !== other.in || c.out === other.out || c.bike || other.bike) return false;
  const a = c.poly.at(0);
  const b = other.poly.at(0);
  return hyp(a.x - b.x, a.z - b.z) > TIGHT && tightPair(c, other);
}
const AT_LINE = 4;
const cameFirst = (W, v) => (W.commit === v.commit ? W.apDist < AT_LINE && (W.lineT || 0) > (v.lineT || 0) : W.commit);
const wayIsFree = (W, c, o) =>
  !exitFull(W, o) && !pairLeftAhead(o, true) && !TR.veh.some((U) => U.conn === c || U.conn === o);
const BESIDE = { far: 12, level: 1, patience: 5, letsIn: 3 };
function besideGoesFirst(v, c, front, W, dt) {
  const o = W.apConn;
  const zips = !!W.isPlayer && sameExit(c, o) && W.apDist < front + BESIDE.level;
  if (!zips && (W.apDist > front + BESIDE.far || !convergingLanes(c, o))) return false;
  const n = c.node;
  if (n.type === 'light' && stopsAtLight(W, n, o, W.apDist)) return false;
  if (W.isPlayer) {
    if (W.v >= 0.3) v.besideT = 0;
    else if (wayIsFree(W, c, o)) v.besideT = (v.besideT || 0) + dt;
    return (v.besideT || 0) < BESIDE.patience;
  }
  if (W.commit) return true;
  if (v.isGhost || (W.waiting && W.v < 0.3)) return false;
  const ahead = front - W.apDist;
  if (Math.abs(ahead) > 1) return ahead > 0;
  const bend = Math.abs(c.poly.turn(0, c.poly.len)) - Math.abs(o.poly.turn(0, o.poly.len));
  return Math.abs(bend) > 0.05 ? bend > 0 : W.id < v.id;
}
function pastConverging(c, W) {
  const o = W.conn;
  const memo = o.leaves || (o.leaves = new Map());
  if (!memo.has(c)) {
    let end = 0;
    for (let i = 0; i <= o.poly.len; i += 1) {
      const p = o.poly.at(i);
      if (c.poly.project(p.x, p.z).dist < TIGHT) end = i;
    }
    memo.set(c, end);
  }
  return W.s - W.len / 2 > memo.get(c);
}
const SPLIT = { step: 0.5, len: 4.5, wid: 2 };
const splitPair = (c, o) => !!MAP.info.city && (splitFlows(c, o) || splitFlows(o, c));
function carsAlong({ poly }) {
  const cars = [];
  for (let k = 0; k * SPLIT.step < poly.len + SPLIT.step; k++) {
    const s = Math.min(k * SPLIT.step, poly.len);
    cars.push({ ...poly.at(s), h: poly.heading(s), len: SPLIT.len, wid: SPLIT.wid });
  }
  return cars;
}
function lastTouch(o, c) {
  const memo = o.touches || (o.touches = new Map());
  if (!memo.has(c)) {
    const mine = carsAlong(c);
    const last = carsAlong(o).findLastIndex((car) => mine.some((other) => contactTime(car, other) < Infinity));
    memo.set(c, (last + 1) * SPLIT.step);
  }
  return memo.get(c);
}
const mouthYield = (c, o) =>
  MAP.info.city &&
  c.node.type === 'prio' &&
  o.out === c.in &&
  !c.node.prio.includes(c.in.id) &&
  c.node.prio.includes(o.in.id) &&
  tightPair(c, o);
const SHORT_WAIT = 15;
function laneNear(c, pc) {
  const memo = pc.laneNear || (pc.laneNear = new Map());
  if (memo.has(c)) return memo.get(c);
  const ln = c.out.lane[c.outIdx];
  let near = false;
  for (let i = 0; i <= ln.len && !near; i += 1) {
    const p = ln.at(i);
    near = pc.poly.project(p.x, p.z).dist < TIGHT;
  }
  memo.set(c, near);
  return near;
}
function learnerCrossesShortExit(c) {
  const P = TR.player;
  if (!P || c.bike || c.out.lane[c.outIdx].len > SHORT_WAIT) return false;
  const n = endNode(c.out, c.outIdx);
  const inside = P.jn === n && !!P.conn;
  const pc = inside ? P.conn : P.apNode === n && P.apDist < 30 ? P.apConn : null;
  if (!pc || pc.in === c.out) return false;
  if (inside && P.s - P.len / 2 > pc.poly.len * 0.7) return false;
  return laneNear(c, pc);
}
export const STOP_ROOM = 1.3;
export function boxGap(W, x, z, ext = 0) {
  const ch = Math.cos(W.h);
  const sh = Math.sin(W.h);
  const rx = x - W.x;
  const rz = z - W.z;
  const along = rx * ch + rz * sh;
  const a = Math.max(along - W.len / 2 - ext, -W.len / 2 - along);
  const b = Math.abs(rz * ch - rx * sh) - (W.wid || 1.8) / 2;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0);
}
const SWINGS_OUT = { near: 4, beyond: 5, step: 0.25, spare: 0.2, len: 4.5, wid: 2 };
const outlines = new WeakMap();
function outlineOf(c) {
  if (outlines.has(c)) return outlines.get(c);
  const { poly, out, outIdx } = c;
  const { beyond, step, len, wid } = SWINGS_OUT;
  const exit = (c.bike ? out.blane : out.lane)[outIdx] || counterLane(out);
  const most = step / (TIGHTEST_TURN * len);
  const cars = [];
  let h = poly.heading(0);
  for (let s = 0; s <= poly.len + beyond; s += step) {
    const q = s > poly.len ? exit.at(Math.min(s - poly.len, exit.len)) : poly.at(s);
    h += clamp(wrapPi(Math.atan2(q.dz, q.dx) - h), -most, most);
    cars.push({ ...q, h, len, wid });
  }
  outlines.set(c, cars);
  return cars;
}
function frontSwingsInto(c, { len, wid }, { x, z, h }) {
  const learner = { x, z, h, len: len + SWINGS_OUT.spare, wid: wid + SWINGS_OUT.spare };
  return outlineOf(c).some((car) => contactTime(car, learner) < Infinity);
}
function learnerOnLine(W) {
  const { apConn: c, len, wid } = W;
  const lane = c.appr || c.lead || c.in.lane[c.inIdx];
  const beside = lane.at(lane.project(W.x, W.z).s);
  const line = c.poly.at(0);
  return {
    x: line.x - (line.dx * len) / 2 + W.x - beside.x,
    z: line.z - (line.dz * len) / 2 + W.z - beside.z,
    h: Math.atan2(line.dz, line.dx),
    len,
    wid,
  };
}
const ROLLS_UP = 4;
function learnerAtLineOnPath(v, n, c, front) {
  const W = TR.player;
  if (!MAP.info.city || v.isGhost || !W || W.jn || W.apNode !== n || !W.apConn || W.apConn.in === c.in) return false;
  if (W.apDist > 8 || W.x == null) return false;
  const stands = TR.time - W.movedAt > ROLLS_UP;
  const rollsUpToLine = W.apDist > 0 && !stands && !cannotStop(v, front);
  const places = rollsUpToLine ? [W, learnerOnLine(W)] : [W];
  for (let s = 0; s <= c.poly.len; s += 0.5) {
    const p = c.poly.at(s);
    if (places.some((place) => boxGap(place, p.x, p.z) < STOP_ROOM)) return true;
  }
  if (v.type === 'bike') return false;
  const learner = rollsUpToLine ? learnerAtLine(W, v) : W.apDist < SWINGS_OUT.near && W;
  return !!learner && frontSwingsInto(c, W, learner);
}
const leftsCross = (c, o, v) =>
  v.isGhost &&
  c.node.type === 'light' &&
  c.turn === 'left' &&
  o.turn === 'left' &&
  c.in !== o.in &&
  !!c.node.cr[c.id + '|' + o.id];
const noRule = (c, o) =>
  (c.node.type === 'prio' || c.node.type === 'rvl') &&
  c.in !== o.in &&
  !!c.node.cr[c.id + '|' + o.id] &&
  !yieldsTo(o, c);
const STARTS = 1;
const takesTurn = (U, n) =>
  U.apNode === n && !U.conn && U.tookPrio && !U.waiting && (U.v > 0.3 || TR.time - U.waitedAt < STARTS);
function mayStartFirst(v, n) {
  if (!v.isGhost && takesTurn(v, n)) return true;
  if (TR.veh.some((U) => U !== v && takesTurn(U, n))) return false;
  const P = TR.player;
  return v.isGhost || !P || P.apNode !== n || P.jn || P.apDist > AT_LINE || !learnerStarting(P);
}
const LOOK_BACK = { sections: 3, metres: 140 };
export function wayTo(W, n) {
  if (!W.conn && !(MAP.info.city && W.v > 1 && W.apNode && W.apNode !== n)) return null;
  let c = W.conn || W.apConn;
  if (!c || c.node === n) return null;
  let d = W.conn ? c.poly.len - W.s - W.len / 2 : W.apDist + c.poly.len;
  const sections = MAP.info.city ? LOOK_BACK.sections : 1;
  for (let k = 0; k < sections && c && d < LOOK_BACK.metres; k++) {
    const { out: e, outIdx } = c;
    d += laneOf(W, e, outIdx).len;
    if (endNode(e, outIdx) === n) return { e, d };
    c = W.after?.e === e && W.after.idx === outIdx ? W.after.c : null;
    if (c) d += c.poly.len;
  }
  return null;
}
const QUEUE_GAP = 3;
const standsInQueue = (W) => W.v < 0.3 && !!W.lead && !W.lead.isPlayer && W.lead.v < 0.3 && W.leadGap < QUEUE_GAP;
const LETS_CLEAR = 2.5;
const learnerLetsClear = (W, n, pc) =>
  !learnerStarting(W) &&
  TR.time - W.movedAt > LETS_CLEAR &&
  sigState(n, pc.in.id, TR.time - LETS_CLEAR, pc.sigTurn || pc.turn) === 'g';
const LAST_STOP = { brake: 4, behind: 8 };
const SPEEDS_UP = { from: 0.5, seconds: 2 };
const CLEARS = { rolls: 2.5, spare: 1.5, late: 0.5 };
const speedSoon = (W) => (W.acc > SPEEDS_UP.from ? W.v + W.acc * SPEEDS_UP.seconds : W.v);
const cannotStop = (v, room) => room < Math.max(0, (v.v * v.v) / (2 * LAST_STOP.brake));
const comesRoundLater = (v, W, metres) => metres / Math.max(W.v, 2) > (v.v < 2.5 ? 5.5 : 3.8) + (v.isGhost ? 2 : 0);
const MOUTH = 12;
export const meetsInMouth = (c, other) => !!c.out.oneway && other.in === c.out;
const PULLS_AWAY = { from: 0.5, within: 25, acc: 1.8 };
const pullsAway = (W, d) => !!W.conn && W.v > PULLS_AWAY.from && d < PULLS_AWAY.within;
function secondsPullingAway(W, d, top = Infinity) {
  const gaining = Math.max(0, (top * top - W.v * W.v) / (2 * PULLS_AWAY.acc));
  if (d > gaining) return Math.max(0, top - W.v) / PULLS_AWAY.acc + (d - gaining) / top;
  return (Math.sqrt(W.v * W.v + 2 * PULLS_AWAY.acc * d) - W.v) / PULLS_AWAY.acc;
}
const SETS_OFF = 5;
const hasSetOff = (v) => !v.waiting && v.stillAt >= v.waitedAt && TR.time - v.waitedAt < SETS_OFF;
const rollsUp = (v) => v.v > CLEARS.rolls && !hasSetOff(v);
function secondsToClear(v, c, front, o) {
  if (!MAP.info.city || !isMotor(v) || v.isGhost) return 0;
  const end = c.node.cr[o.id + '|' + c.id]?.[1] ?? c.poly.len;
  if (rollsUp(v)) return front / v.v + (end + v.len) / Math.min(v.v, c.vmax);
  return secondsPullingAway(v, front + end + v.len, c.vmax);
}
export function mustWait(v, n, c, front, dt, room = true) {
  v.waitsForLearner = false;
  if (TR.hold && TR.hold.node === n && TR.hold.on && !v.isGhost && c.in !== TR.hold.free) return 1;
  const learnerHeld = !!TR.player && !v.isGhost && learnerHeldLegally(TR.player, n, v);
  const clearing = n.type === 'light' && leftTurnerClears(v, n, c, front);
  if (n.type === 'light' && !clearing) {
    const st = sigState(n, c.in.id, TR.time, c.sigTurn || c.turn);
    const late =
      MAP.info.city &&
      st === 'y' &&
      sigState(n, c.in.id, TR.time + Math.max(0, front) / Math.max(v.v, 1) + 0.6, c.sigTurn || c.turn) !== 'y';
    if (st !== 'g' && !(st === 'y' && (v.v > 1 || !MAP.info.city) && front < (v.v * v.v) / 6 && !late)) return 1;
  }
  if (n.stop.includes(c.in.id) && !v.stopped) {
    if (v.v < 0.2 && front < 2.5) {
      if (v.isGhost && front <= 0.95) v.v = 0;
      v.stopT += dt;
      if (v.stopT > 0.8) v.stopped = true;
    }
    return 1;
  }
  if (learnerAtLineOnPath(v, n, c, front) || learnerComesOut(v, c, front)) return 1;
  if (room && waitForRoom(v, c, dt)) {
    v.waitsForLearner = learnerFillsExit(v, c);
    return 1;
  }
  if (
    c.turn !== 'straight' &&
    TR.peds.some((p) => p.turnCross && p.e === c.out && (p.state === 'kerb' || p.state === 'cross'))
  )
    return 2;
  if (tramHasWay(v, c, front)) return 2;
  const check = (W) => {
    if (W === v) return false;
    if (W.jn === n) {
      if (!W.conn) return false;
      if (stuckInside(W) && v.v < 0.3) return false;
      if (waitsToTurn(W, c)) return false;
      if (convergingLanes(c, W.conn)) return W.isPlayer || v.isGhost || !pastConverging(c, W);
      if (W.isPlayer && sameExit(c, W.conn)) return roomBehind(v, c, W) < BESIDE.letsIn;
      if (W.isPlayer && !n.cr[c.id + '|' + W.conn.id] && W.conn.in === c.out && tightPair(c, W.conn))
        return W.s - W.len / 2 < W.conn.poly.len * 0.6;
      const r = n.cr[c.id + '|' + W.conn.id];
      if (!r || W.s - W.len / 2 > r[1])
        return (v.isGhost || W.isPlayer) && splitPair(c, W.conn) && W.s < lastTouch(W.conn, c);
      if (W.isPlayer && learnerStopsShortOfPath(W, c, r)) return false;
      if (n.type === 'roundabout' && comesRoundLater(v, W, r[0] - W.s)) return false;
      return true;
    }
    if (v.isGhost && n.type === 'roundabout' && W.apNode === n && cannotStop(W, W.apDist)) {
      const r = n.cr[c.id + '|' + W.apConn?.id];
      if (r) return !comesRoundLater(v, W, r[0] + W.apDist);
    }
    if (MAP.info.city && W.held === n && W.v < 0.3 && !W.isPlayer) return false;
    if (MAP.info.city && W.lead === v && W.v < 0.3 && v.v < 0.3) return false;
    if (W.runsRed && W.apNode === n && W.apDist < 45 && n.cr[c.id + '|' + W.apConn?.id]) return true;
    let apC = W.apNode === n ? W.apConn : null;
    if (apC && apC.in === c.in && apC !== c && besideGoesFirst(v, c, front, W, dt)) return true;
    if (apC && !W.isPlayer && !rolledUp(v) && sameExit(c, apC)) {
      if (v.isGhost && !W.commit && ((W.waitsForLearner && W.v < 0.3) || W.apDist > front + BESIDE.level)) return false;
      if (!v.isGhost && cameFirst(W, v)) return true;
      if (!v.isGhost && cameFirst(v, W)) return false;
    }
    if (apC && TR.hold && TR.hold.on && TR.hold.node === n && !W.isGhost && !W.isPlayer && apC.in !== TR.hold.free)
      return false;
    let apD = W.apDist;
    if (clearing && apC && stopsAtLight(W, n, apC, apD)) return false;
    if (n.paired && apC && heldAtPair(W, n, apC, apD)) return false;
    if (apC && meetsInMouth(c, apC) && apD > MOUTH) return false;
    const letsPairClear = !W.commit && !W.isPlayer && (!v.isGhost || W.waiting);
    if (n.paired && apC && c.in.pairLink && c.turn === 'left' && apC.out === c.in) {
      if (letsPairClear) return false;
      if (W.isPlayer && !v.isGhost && learnerLetsClear(W, n, apC)) {
        Object.assign(v, { tookPrio: true, wentFirst: true });
        return false;
      }
    }
    if (!apC) {
      const way = wayTo(W, n);
      if (way && standsInQueue(W)) return false;
      if (way) {
        apD = way.d;
        apC = (n.connMap[way.e.id] || []).find((x) => yieldsTo(c, x)) || null;
      }
    }
    const learnerFirst = !!apC && !!W.isPlayer && noRule(c, apC);
    const leftComes = !!apC && leftsCross(c, apC, v) && !stopsAtLight(W, n, apC, apD);
    const beside = !!apC && rolledUp(W) && turnsAcross(c, apC);
    if (!apC || !(yieldsTo(c, apC) || beside || leftComes || mouthYield(c, apC) || learnerFirst)) return false;
    const rolling = apD / Math.max(v.isGhost ? speedSoon(W) : W.v, 1);
    const tta = v.isGhost && pullsAway(W, apD) ? secondsPullingAway(W, apD) : rolling;
    const clears = secondsToClear(v, c, front, apC);
    const tooLate = clears && rollsUp(v) && cannotStop(v, front - WAITS_BEFORE - (c.back || 0));
    if (tooLate && apD / Math.max(speedSoon(W), 1) > clears + CLEARS.late) return false;
    const usual =
      (W.v > 15 ? 8.5 : 5.5) +
      (c.turn === 'left' ? 1.5 : 0) +
      (v.v < 2.5 ? 1.5 : 0) +
      (v.isGhost && v.waitT < 20 ? 2.5 : 0);
    const gone = clears && clears + CLEARS.spare;
    if (apD > 7 && tta > (gone && hasSetOff(v) ? gone : Math.max(usual, gone))) return false;
    if (apC.bike && apC.in === c.in && (apD - front) / Math.max(W.v, 1) > 5.5) return false;
    const learnerKeepsWay = W.isPlayer && W.v < 0.3 && (learnerHeld || learnerStarting(W));
    const heldByLearner = MAP.info.city && v.isGhost && W.lead === TR.player;
    const waitsToo = standsInQueue(W) || ((W.waiting || W.isPlayer) && W.waitT > 1.5);
    if (
      !learnerKeepsWay &&
      !ridesAgainstOneWay(W) &&
      W.v < 0.3 &&
      (heldByLearner || waitsToo) &&
      v.waitT > 2.5 + (v.id % 7) * 0.6 &&
      mayStartFirst(v, n)
    ) {
      v.tookPrio = true;
      if (W.isPlayer) v.wentFirst = true;
      return false;
    }
    if (v.aggr && W.isPlayer && tta > 3.2) {
      v.tookPrio = true;
      return false;
    }
    return true;
  };
  for (const W of TR.veh) if ((W.jn === n || W.apNode === n || wayTo(W, n)) && check(W)) return 2;
  v.waitsForLearner = !!TR.player && !v.isGhost && check(TR.player);
  return v.waitsForLearner ? 2 : 0;
}

function crossBlocked(v, front, c) {
  const L = leader(v, front + c.poly.len + 4);
  const W = L.w;
  if (!W || W.isPlayer || W.v > 0.5 || L.gap < front - 1 || L.gap > front + c.poly.len + 2) return false;
  return W.conn ? W.conn !== c && W.conn.out !== c.out : W.e !== c.out;
}
const JUNCTION_LOOK = 120;
const bendSpeeds = new WeakMap();
export function bendSpeed(c) {
  if (c.node.type !== 'pass' || c.bike) return Infinity;
  if (bendSpeeds.has(c)) return bendSpeeds.get(c);
  const lane = c.out.lane[c.outIdx];
  const turn = Math.abs(lane.turn(0, Math.min(7, lane.len)));
  const speed = turn > 0.85 ? Math.sqrt(10 / turn) : Infinity;
  bendSpeeds.set(c, speed);
  return speed;
}
function speedBeforeRedBeyond(v, last, toEnd) {
  let c = last;
  let far = toEnd;
  while (c) {
    const { out: e, outIdx: idx } = c;
    far += c.poly.len + e.lane[idx].len;
    if (far > JUNCTION_LOOK) return Infinity;
    const n = endNode(e, idx);
    const ways = (n.connMap[e.id] || []).filter((way) => !way.bike);
    if (n.type === 'light') {
      const green = ways.filter((way) => sigState(n, e.id, TR.time, way.sigTurn || way.turn) === 'g');
      const gap = far - v.v / 2 - clamp(e.lane[idx].len - v.len, 0, WAITS_BEFORE);
      if (green.length === ways.length) return Infinity;
      return green.length ? Math.sqrt(2 * FIRM_BRAKE * Math.max(0, gap)) : calmBefore(gap);
    }
    c = n.type === 'pass' && ways.length === 1 ? ways[0] : null;
  }
  return Infinity;
}
const GIVE_WAY = { atLine: 30, ease: 2.6, merging: 50 };
const slowsTo = (squared, metres, ease = 3) => Math.sqrt(squared + ease * Math.max(0, metres));
const givesWayAt = (n, e) =>
  n.type === 'rvl' || n.type === 'roundabout' || (n.type === 'prio' && !n.prio.includes(e.id));
function giveWayPace(n, e, metres) {
  if (!givesWayAt(n, e) || (metres >= GIVE_WAY.merging && fastMerge(n, e))) return Infinity;
  return slowsTo(GIVE_WAY.atLine, metres, GIVE_WAY.ease);
}
function redPace(v, n, c, metres) {
  if (!v.isGhost || n.type !== 'light' || sigState(n, c.in.id, TR.time, c.sigTurn || c.turn) === 'g') return Infinity;
  return calmBefore(metres - v.v / 2);
}
function onlyWay(n, e) {
  const ways = n.type === 'pass' ? (n.connMap[e.id] || []).filter((way) => !way.bike) : [];
  return ways.length === 1 ? ways[0] : null;
}
const SHORT_STREET = { brake: 4, spare: 0.4, least: 1 };
function paceIntoShortStreet(v, n, e, lane, metres) {
  if (!givesWayAt(n, e)) return Infinity;
  const room = Math.max(SHORT_STREET.least, lane.len - v.len / 2 - SHORT_STREET.spare);
  return slowsTo(2 * SHORT_STREET.brake * room, metres + v.len / 2);
}
function paceBeyondNext(v) {
  let c = v.conn || v.next;
  const look = Math.max(JUNCTION_LOOK, (v.v * v.v) / GIVE_WAY.ease);
  let metres = v.poly.len - v.s + (v.conn || !c ? 0 : c.poly.len) - v.len / 2;
  let pace = Infinity;
  for (let k = 0; c; k++) {
    const { out: e, outIdx: idx } = c;
    const n = endNode(e, idx);
    const lane = laneOf(v, e, idx);
    pace = Math.min(pace, paceBeforeBends(lane, 0, v.isGhost ? BEND.careful : BEND.car, metres));
    pace = Math.min(pace, paceIntoShortStreet(v, n, e, lane, metres));
    metres += lane.len;
    if (metres > look) break;
    pace = Math.min(pace, giveWayPace(n, e, metres));
    const next = (v.isGhost ? v.beyond?.[k] : k === 0 && v.after?.c) || onlyWay(n, e);
    c = next?.in === e && next.node === n ? next : null;
    if (!c) break;
    const turn = Math.min(c.vmax, bendSpeed(c));
    pace = Math.min(pace, slowsTo(turn * turn, metres), redPace(v, n, c, metres));
    metres += c.poly.len;
  }
  return pace;
}
function redAfterNext(v) {
  const c1 = v.conn || v.next;
  const c2 = v.after && v.after.c;
  if (v.isGhost || !c1 || !c2 || c2.in !== c1.out || c2.node !== endNode(c1.out, c1.outIdx)) return Infinity;
  const e2 = c1.out;
  const lane = laneOf(v, e2, c1.outIdx);
  const d = v.poly.len - v.s + (v.conn ? 0 : c1.poly.len) + lane.len - v.len / 2;
  if (d > JUNCTION_LOOK) return Infinity;
  const n2 = c2.node;
  const waits = n2.type === 'light' && sigState(n2, e2.id, TR.time, c2.sigTurn || c2.turn) !== 'g';
  const gap = d - v.v / 2 - clamp(lane.len - v.len, 0, WAITS_BEFORE + (c2.back || 0));
  return Math.min(waits ? calmBefore(gap) : Infinity, speedBeforeRedBeyond(v, c2, d));
}
const movesOver = (v) => v.cycleLo != null && !v.conn && v.lo - v.cycleLo > 0.1;
const roomToSlow = (v, W) =>
  Math.max(0, v.v * v.v - W.v * W.v) / (2 * (movesOver(v) ? RIDER.brakeLate : RIDER.brake)) + RIDER.room;
function besideFree(v, shift) {
  const c = Math.cos(v.h);
  const s = Math.sin(v.h);
  const blocks = (W) => {
    const dx = W.x - v.x;
    const dz = W.z - v.z;
    const along = dx * c + dz * s;
    const left = dx * s - dz * c;
    if (left < -0.5 || left > shift + (W.wid + v.wid) / 2 + RIDER.beside || W.h == null) return false;
    const lets = rolledUp(v) && W.v < v.v ? ROLL_UP.behind : RIDER.behind;
    const behind = W.v < 0.3 && v.v < 0.3 ? 0.5 : lets;
    const back = W.len / 2 + behind + Math.max(0, W.v - v.v) * RIDER.seconds;
    const ahead = roomToSlow(v, W) + (rolledUp(v) ? ROLL_UP.gap : 0);
    return along > -back && along < (W.len + v.len) / 2 + ahead;
  };
  for (const i of vehiclesNear(v.x, v.z, 40)) if (TR.veh[i] !== v && blocks(TR.veh[i])) return false;
  return !(TR.player && blocks(TR.player));
}
function backOnCycleLane(v) {
  const lane = v.e.blane[v.idx];
  Object.assign(v, { carLane: false, lo: 0, loH: 0, poly: lane, s: lane.project(v.x, v.z).s, after: null });
  chooseNext(v);
}
const sideLane = (c) => !!(c.far || c.appr || c.lead);
export const turnsAcross = (c, o) =>
  c.in === o.in &&
  c.turn === 'right' &&
  o.turn === 'straight' &&
  c.node.type !== 'roundabout' &&
  [c, o].every((q) => !q.bike && !sideLane(q));
export const goesFirst = (W, way, c) => yieldsTo(c, way) || (W.type === 'bike' && turnsAcross(c, way));
function staysRight(v) {
  const ways = waysOn(v.e, v.idx).filter((c) => c.turn !== 'left' && !sideLane(c) && leadsOn(c.out, c.outIdx));
  const next = ways.find((c) => c.turn === 'straight') || ways[0];
  if (next) Object.assign(v, { next, after: null });
  return !!next;
}
function mayRollUp({ e, idx, next, lead, leadGap, cycleLo }, n, left) {
  if (left > ROLL_UP.from || next?.turn !== 'straight' || n.type !== 'light' || e.narrow || e.bus) return false;
  if (cycleLo != null) return !cycleLaneGoesOn(e, idx);
  return (lead?.isPlayer || (lead && isMotor(lead))) && lead.v < ROLL_UP.stands && leadGap < ROLL_UP.queue;
}
function rollsPast(v, left) {
  if (v.conn || v.situation) return false;
  const { e, next, cycleLo } = v;
  const n = endNode(e, v.idx);
  if (v.rollUp?.n !== n && mayRollUp(v, n, left))
    v.rollUp =
      cycleLo == null
        ? { n, lo: besideQueue(v) ?? RIDER.lane, from: v.s + v.leadGap }
        : { n, lo: cycleLo, from: Infinity };
  if (v.rollUp?.n !== n || !rolledUp(v)) return false;
  return sigState(n, e.id, TR.time + left / ROLL_UP.pace, next.sigTurn || next.turn) !== 'g';
}
const paceBesideQueue = ({ rollUp, s }) =>
  rollUp?.on ? Math.sqrt(ROLL_UP.pace ** 2 + 2 * Math.max(0, rollUp.from - s)) : Infinity;
const tooFarRight = ({ conn: c, lo }) => !!c && lo < outermost({ e: c.out, idx: c.outIdx, poly: c.out.lane[c.outIdx] });
function riderDrift(v, dt) {
  v.loH = 0;
  const left = v.poly.len - v.s;
  const rolls = rollsPast(v, left);
  if (v.rollUp) v.rollUp.on = rolls;
  const onCycleLane = !v.conn && v.cycleLo != null && !v.situation;
  const goesOn = onCycleLane && cycleLaneGoesOn(v.e, v.idx);
  const want = rolls ? v.rollUp.lo : onCycleLane && (goesOn || left > RIDER.ease) ? v.cycleLo : RIDER.lane;
  const gap = want - v.lo;
  if (Math.abs(gap) < 0.05) {
    if (goesOn && left > RIDER.stop) backOnCycleLane(v);
    if (want === RIDER.lane && rolledUp(v)) v.rollUp = null;
    return 1e9;
  }
  if (gap > 0 && !besideFree(v, gap)) {
    if (rolledUp(v) && tooFarRight(v)) return Math.max(0.1, left - 1);
    if (v.next?.turn !== 'left') return 1e9;
    v.noGapT = left < RIDER.stop + 1 ? (v.noGapT || 0) + dt : 0;
    return v.noGapT > RIDER.patience && staysRight(v) ? 1e9 : Math.max(0.1, left - RIDER.stop);
  }
  v.noGapT = 0;
  const most = (rolls || (rolledUp(v) && tooFarRight(v)) ? ROLL_UP.rate : RIDER.rate) * v.v * dt;
  const d = clamp(gap, -most, most);
  v.lo += d;
  v.loH = -Math.atan2(d, Math.max(v.v * dt, 1e-3));
  return 1e9;
}
const leavesCycleLane = (v) =>
  v.cycleLo != null &&
  !v.conn &&
  !v.situation &&
  !v.rollUp?.on &&
  v.poly.len - v.s <= RIDER.ease &&
  !cycleLaneGoesOn(v.e, v.idx);
const inSameLane = (v, W) => !W.conn && !W.jx && W.e === v.e && (W.isPlayer ? W.dir : W.idx) === v.idx;
function brakeToMerge(v, v0) {
  const shift = RIDER.lane - v.lo;
  if (!leavesCycleLane(v) || shift < 0.05 || !besideFree(v, shift)) return Infinity;
  let acc = Infinity;
  for (const W of TR.player ? [TR.player, ...TR.veh] : TR.veh) {
    if (W === v || !inSameLane(v, W)) continue;
    const gap = (W.x - v.x) * Math.cos(v.h) + (W.z - v.z) * Math.sin(v.h) - (W.len + v.len) / 2;
    if (gap > 0) acc = Math.min(acc, idm(v.v, v0, gap, W.v, 2, v.T));
  }
  return Math.max(-RIDER.brake, acc);
}
function decidesHere(v, front, c) {
  if (!MAP.info.city || !v.isGhost || !cannotStop(v, front)) return false;
  return !v.lead || v.leadGap > front + c.poly.len + LAST_STOP.behind;
}
export function stepVeh(v, dt) {
  if (v.jamHold && holdQueueHead(v)) return;
  const e = v.e;
  const facing = v.h - v.loH;
  let stopGap = 1e9;
  let learnerGap = 1e9;
  if (v.pull || v.siren) {
    const r = specialVeh(v, dt);
    if (r === 'hold') {
      v.acc = 0;
      v.v = 0;
      v.brake = true;
      setPose(v);
      return;
    }
  }
  const limit = ms(
    v.conn ? Math.min(limitNow(v.conn.in, SIM.env), limitNow(v.conn.out, SIM.env)) : limitNow(e, SIM.env),
  );
  let v0 = v.type === 'bike' ? v.vb : v.siren ? Math.min(ms(e.limit > 60 ? 115 : 68), v.sirenCap) : limit * v.v0f;
  const calm = MAP.info.city && v.isGhost;
  if (!v.conn) v0 = Math.min(v0, calm ? calmPace(v.poly, v.s) : paceBeforeBends(v.poly, v.s, BEND.car));
  if (calm) v0 = Math.min(v0, paceBeyond(v));
  if (!v.conn && e.bumps && v.type !== 'bike') v0 = Math.min(v0, speedBeforeBump(e, edgeS(v), v.idx === 0));
  if (MAP.info.city && v.type !== 'bike') v0 = Math.min(v0, paceBeyondNext(v), redAfterNext(v));
  if (!v.conn) {
    const n = endNode(e, v.idx);
    const dEnd = v.poly.len - v.s;
    const front = dEnd - v.len / 2;
    if (!v.pull) v.ind = 0;
    if (v.next) {
      const c = v.next;
      if (MAP.info.city && n.type === 'pass' && isMotor(v)) {
        const speed = bendSpeed(c);
        if (Number.isFinite(speed)) {
          v0 = Math.min(v0, Math.sqrt(speed * speed + 3 * Math.max(0, front - 2)));
          const p = TR.player;
          if (!v.isGhost && p && p.apNode === n && p.e === c.out && p.apDist < 13 && p.v > 0.4 && front > 0)
            stopGap = Math.min(stopGap, Math.max(0, front - 1));
        }
      }
      if (isFinite(c.vmax)) v0 = Math.min(v0, Math.sqrt(c.vmax * c.vmax + 3 * Math.max(0, dEnd)));
      const vn = ms(limitNow(c.out, SIM.env)) * v.v0f;
      if (vn < v0) v0 = Math.min(v0, Math.sqrt(vn * vn + 2.4 * Math.max(0, dEnd - 8)));
      if (!v.pull && n.type !== 'roundabout' && n.type !== 'pass') {
        if (dEnd < 45) v.ind = signalSide(c);
        else if ((c.appr || c.lead) && v.poly === (c.appr || c.lead) && dEnd < 65 && dEnd > 20) v.ind = -1;
      }
      if (!v.commit && isMotor(v) && c.out.narrow && front < 40 && narrowBusyFrom(c.out, c.outIdx))
        stopGap = Math.min(stopGap, Math.max(front - 0.4, 0));
      if (
        !v.commit &&
        v.type !== 'bike' &&
        c.out.zebra != null &&
        front < 40 &&
        zebraBusy(c.out) &&
        (c.outIdx === 0 ? c.out.zebra - c.out.trimA : c.out.len - c.out.trimB - c.out.zebra) < 25
      )
        stopGap = Math.min(stopGap, Math.max(front - 0.4, 0));
      v0 = Math.min(v0, giveWayPace(n, e, front), MAP.info.city && front >= 50 ? redPace(v, n, c, front) : Infinity);
      if (front < 50 && n.type !== 'pass') {
        if (!v.commit || (MAP.info.city && v.isGhost && v.v < 1 && (n.type !== 'light' || front > -3))) {
          v.inside &&= front < 0;
          if (front < AT_LINE) v.lineT = (v.lineT || 0) + dt;
          const why =
            mustWait(v, n, c, front, dt, !v.inside) ||
            (MAP.info.city && v.isGhost && crossBlocked(v, front, c) ? 2 : 0);
          v.held = why === 1 ? n : null;
          if (why) {
            stopGap =
              front -
              (MAP.info.city && !v.isGhost && (n.type === 'light' || v.type !== 'bike')
                ? clamp(v.poly.len - v.len - TAIL_ROOM, 0.4, WAITS_BEFORE + (c.back || 0))
                : 0.4);
            if (v.inside || (why === 2 && rollsIn(v, n, c))) {
              v.inside = true;
              stopGap = why === 1 ? (v.v < 0.5 ? 0 : shortStop(v)) : front + waitingPoint(c);
            }
            v.waiting = true;
            v.waitedAt = TR.time;
            if (v.waitsForLearner) learnerGap = stopGap;
            if (why === 2 && v.v < 0.5) v.waitT += dt;
          } else {
            v.waiting = false;
            if (
              decidesHere(v, front, c) ||
              (front < (v.isGhost && n.type === 'light' ? -0.8 : 1) && !(v.tookPrio && v.v < 2.5))
            )
              v.commit = true;
          }
        }
      }
    }
    if (MAP.info.city && !v.isGhost && v.type !== 'bike' && v.next && !v.commit && front < 30) {
      if (learnerCrossesShortExit(v.next)) stopGap = Math.min(stopGap, Math.max(front - 0.4, 0));
    }
    if (e.zebra != null && v.type !== 'bike') {
      const zs = v.idx === 0 ? e.zebra - e.trimA : e.len - e.trimB - e.zebra;
      const city = MAP.info.city && v.isGhost;
      const g = zs - (city ? 5 : 3.5) - v.s - v.len / 2;
      const ahead = city ? zs - 2.5 - v.s - v.len / 2 > -0.5 : g > -1.5;
      if (ahead && zebraBusy(e)) stopGap = Math.min(stopGap, Math.max(g, 0));
    }
    if (v.type !== 'bike' && v.waiting) stopGap = Math.min(stopGap, turnCrossGap(v, e));
    else if (v.isGhost) {
      const g = turnCrossGap(v, e, true);
      if (g >= (v.v * v.v) / 7 - 0.5) stopGap = Math.min(stopGap, g);
    }
  } else {
    const o = v.conn.out;
    if (v.inside) {
      const front = -v.s - v.len / 2;
      if (mustWait(v, v.conn.node, v.conn, front, dt, false)) {
        stopGap = Math.max(0, front + waitingPoint(v.conn));
        v.waiting = true;
        if (v.v < 0.5) v.waitT += dt;
      } else Object.assign(v, { inside: false, waiting: false, commit: true });
    }
    if (v.isGhost && o && o.zebra != null && zebraBusy(o)) {
      const zs = v.conn.outIdx === 0 ? o.zebra - o.trimA : o.len - o.trimB - o.zebra;
      const g = v.conn.poly.len - v.s + zs - 5 - v.len / 2;
      if (g > -1.5) stopGap = Math.min(stopGap, Math.max(g, 0));
    }
    if (v.isGhost && v.conn.turn !== 'straight' && v.conn.out) {
      const g = turnCrossGapAhead(v);
      if (g >= (v.v * v.v) / 7 - 0.5) stopGap = Math.min(stopGap, g);
    }
    if (isFinite(v.conn.vmax)) v0 = Math.min(v0, v.conn.vmax);
    if (v.conn.node.type === 'roundabout') v.ind = v.conn.poly.len - v.s < 14 ? 1 : 0;
  }
  if (!v.conn && (isMotor(v) || e.narrow?.live) && (e.narrow || e.bus || e.rail != null)) {
    const es = edgeS(v);
    if (e.narrow) stopGap = Math.min(stopGap, narrowGap(v, e));
    if (e.bus && TR.bus?.e === e && TR.bus.haz)
      v0 = Math.min(v0, Math.sqrt(5.8 + 3.6 * Math.max(0, Math.abs(es - e.bus.s) - 11)));
    if (e.rail != null) {
      const rc = railClosed();
      const d = (v.idx === 0 ? e.rail - es : es - e.rail) - 6 - v.len / 2;
      if (rc >= 0 && d > -1 && !(rc < 1 && d < (v.v * v.v) / 6)) stopGap = Math.min(stopGap, Math.max(d, 0));
    }
  }
  v.looksPast = 0;
  if (TR.trams.length) {
    stopGap = Math.min(stopGap, tramGap(v, stopGap));
    const stop = tramStopRule(v);
    if (stop) {
      stopGap = Math.min(stopGap, stop.gap);
      v0 = Math.min(v0, stop.v0);
    }
  }
  if (v.wentFirst) stopGap = Math.min(stopGap, yieldBackGap(v));
  if (v.carLane && MAP.info.city) {
    stopGap = Math.min(stopGap, riderDrift(v, dt));
    v0 = Math.min(v0, paceBesideQueue(v));
  }
  if (v.sb > 0) {
    v.sb -= dt;
    v0 = Math.min(v0, 1.2);
  }
  v0 = overtakeStep(TR, v, v0, dt);
  v0 = makeRoom(v, TR.veh, v0, dt);
  const L = leader(v, v.looksPast);
  const toLearner = metresToLearner(v, TR.player);
  v.givesRoom = toLearner < Infinity;
  stopGap = Math.min(stopGap, toLearner);
  v.lead = toLearner < L.gap ? TR.player : L.w;
  v.leadGap = Math.min(toLearner, L.gap);
  if (v.lead) freeHeadLock(v, dt);
  let acc = calmBrake(v, idm(v.v, v0, L.gap, L.lv, 2, v.T));
  v.brakesFor = acc < 0 ? L.w : null;
  if (v.carLane && MAP.info.city) acc = Math.min(acc, brakeToMerge(v, v0));
  if (stopGap < 1e8) {
    const stopping = idm(v.v, v0, Math.max(stopGap, 0.01) + 0.5, 0, 0.5);
    const calm = MAP.info.city && !v.isGhost && (stopGap !== learnerGap || !!v.held);
    const atStop = calm ? Math.max(stopping, -enoughBrake(v.v, stopGap)) : stopping;
    if (atStop < acc) {
      acc = atStop;
      v.brakesFor = stopGap === learnerGap || stopGap === toLearner ? TR.player : null;
    }
  }
  if (v.sb > 0) {
    acc = Math.min(acc, -4.6);
    v.brakesFor = v.cutOff ? TR.player : null;
  }
  if (v.siren && v.v > v.sirenCap) acc = Math.min(acc, Math.max(-DROPS_BACK.brake, v.sirenCap - v.v));
  v.acc = acc;
  v.brake = acc < -0.7 || v.v < 0.1;
  const pastStop = MAP.info.city && v.waiting && !v.conn && stopGap <= 0;
  v.v = pastStop && (v.isGhost || v.v <= FULL_BRAKE * dt) ? 0 : Math.max(0, v.v + acc * dt);
  if (v.v < 0.3) v.stillAt = TR.time;
  v.s += v.v * dt;
  const wantsOn = v0 > 0 && !v.inside && (v.conn || (inNarrow(v, e) && stopGap > 1e8));
  v.stuckT = wantsOn && v.v < 0.2 ? (v.stuckT || 0) + dt : 0;
  while (v.s >= v.poly.len) {
    v.s -= v.poly.len;
    if (v.conn) {
      const c = v.conn;
      v.lastConn = c;
      if (!v.carLane && !v.over && !v.aside && v.type !== 'bus') v.lo = 0;
      v.loH = 0;
      v.commit = false;
      v.stopped = false;
      v.stopT = 0;
      v.waitT = 0;
      v.besideT = 0;
      v.tookPrio = false;
      v.wentFirst = false;
      v.waiting = false;
      v.inside = false;
      v.pairT = 0;
      v.lineT = 0;
      placeOnLane(v, c.out, c.outIdx, v.s);
    } else if (v.next) {
      v.conn = v.next;
      v.poly = v.conn.poly;
      v.next = null;
    } else {
      v.dead = true;
      return;
    }
  }
  setPose(v);
  turnWhileDriving(v, facing, v.v * dt);
}

function holdQueueHead(v) {
  if (TR.time >= v.jamHold.until) {
    v.jamHold = null;
    v.ind = 0;
    return false;
  }
  Object.assign(v, { ind: v.jamHold.ind, acc: 0, v: 0, brake: true, waiting: true });
  v.stillAt = TR.time;
  setPose(v);
  return true;
}

export function laneClear(e, idx, s, type, gap) {
  if (keptFree(e, idx)) return false;
  for (const w of TR.veh)
    if (w.e === e && w.idx === idx && !w.conn && (w.type === 'bike') === (type === 'bike') && Math.abs(w.s - s) < gap)
      return false;
  if (!TR.trams.length) return true;
  const p = e.lane[idx].at(s);
  return !tramAt(p.x, p.z, 9);
}
function spawnAtPortal(type) {
  const portals = MAP.nodeList.filter((n) => n.type === 'portal' && (type !== 'bike' || n.arms[0].e.blane));
  const n = pick(portals);
  const a = n.arms[0];
  const e = a.e;
  const idx = a.outIdx;
  if (!laneClear(e, idx, 2, type, 30)) return false;
  const P = TR.player;
  if (P && hyp(P.x - n.x, P.z - n.z) < 70) return false;
  const v = mkVeh(type);
  placeOnLane(v, e, idx, 2);
  v.v = type === 'bike' ? v.vb : ms(e.limit) * 0.8;
  TR.veh.push(v);
  return true;
}
const PARK_CLEAR = 2.8;
let kerbCheck = null;
export function setKerbCheck(fn) {
  kerbCheck = fn;
}
const CALM = { swerve: 2.4, sharp: 0.3, look: 24, brake: 1.5 };
function calmPace(poly, s, before = 0) {
  let cap = paceBeforeBends(poly, s, BEND.careful, before);
  for (let d = 0; d <= CALM.look && s + d < poly.len; d += 2) {
    const turn = Math.abs(poly.turn(s + d - 2, s + d + 2));
    if (turn > CALM.sharp) cap = Math.min(cap, Math.sqrt((CALM.swerve * 4) / turn + 2 * CALM.brake * (d + before)));
  }
  return cap;
}
function paceBeyond(v) {
  const c = v.conn || v.next;
  if (!c) return Infinity;
  const toExit = v.poly.len - v.s + (v.conn ? 0 : c.poly.len);
  return calmPace((v.aheadFor === c && v.ahead) || laneOf(v, c.out, c.outIdx), 0, toExit);
}
function onNeighbour(e, x, z) {
  for (const n of [e.na, e.nb])
    for (const a of n.arms)
      if (a.e !== e && hyp(x - n.x, z - n.z) < 60 && a.e.poly.project(x, z).dist < a.e.hw + 1.6) return true;
  return false;
}
const ROAD_NEAR = [];
function onOtherRoad(e, x, z) {
  const segs = mapGrids(MAP).segs;
  for (const i of gridNear(segs, x, z, 14, ROAD_NEAR)) {
    const o = segs.items[i].e;
    if (o === e) continue;
    const q = o.poly.project(x, z);
    if (q.dist < o.hw + 1.6 && !levelAt(o, q.s)) return true;
  }
  return false;
}
const PASSING_CAR = { half: 0.9, spare: 0.2 };
function reachesIntoLane(e, { x, z, h, len, wid }) {
  const c = Math.cos(h) / 2;
  const s = Math.sin(h) / 2;
  const free = PASSING_CAR.half + PASSING_CAR.spare;
  return [len, -len].some((a) =>
    [wid, -wid].some((b) =>
      e.lane.some((lane) => lane && lane.project(x + c * a - s * b, z + s * a + c * b).dist < free),
    ),
  );
}
function tightBend(e, q) {
  return Math.abs(e.poly.turn(q - 7, q + 7)) > 0.3;
}
export const RING = {
  near: 160,
  far: 450,
  drop: 540,
  gone: 900,
  ahead: 410,
  behind: 320,
  view: 0.5,
  mirror: 0.8,
  step: 15,
  cap: 44,
  every: 0.5,
};
export const BIG_RING = { ...RING, near: 300, far: 500, drop: 600, gone: 600 };
const SLOT_NEAR = [];
const ringOf = () => (MAP.info.big ? BIG_RING : RING);
const ringState = { edges: null, slots: [], t: 0 };
const nearMark = (e, idx, s, es) => es != null && Math.abs(laneS(e, idx, es) - s) < 15;
const SHORT_LANE = 24;
function ringSlots() {
  if (ringState.edges === MAP.edgeList) return ringState.slots;
  const slots = [];
  for (const e of MAP.edgeList) {
    const motorway = freeMotorway(e);
    const usual = motorway ? 6 : carsPerKm(e);
    if (!usual || (e.noAI && !motorway) || e.narrow) continue;
    for (const idx of [0, 1]) {
      if (!leadsOn(e, idx)) continue;
      const lane = e.lane[idx];
      if (lane && sharesRoad(e, idx)) continue;
      const perKm = MAP.info.city ? usual * throughput(e, idx) : usual;
      if (MAP.info.city && lane && lane.len >= SHORT_LANE && lane.len < 60) {
        const p = lane.at(lane.len / 2);
        const share = (perKm * lane.len) / ringOf().step;
        slots.push({ e, idx, s: lane.len / 2, x: p.x, z: p.z, perKm: share, draw: share * Math.sqrt(perKm) });
      }
      if (!lane || lane.len < 60) continue;
      for (let s = 30; s < lane.len - 25; s += ringOf().step) {
        if (nearMark(e, idx, s, e.zebra) || nearMark(e, idx, s, e.rail)) continue;
        const p = lane.at(s);
        slots.push({ e, idx, s, x: p.x, z: p.z, perKm, draw: MAP.info.city ? perKm ** 1.5 : perKm });
      }
    }
  }
  ringState.edges = MAP.edgeList;
  ringState.slots = slots;
  return slots;
}
const ringCar = (v) => v.type === 'car' && !v.isGhost;
const carBetween = (e, idx, s0, s1) =>
  TR.veh.some((w) => w.e === e && w.idx === idx && !w.conn && w.s > s0 && w.s < s1);
const ringKeeps = (v) => v.situation || v.siren || v.pull;
const slotOpen = (q) => (!q.e.noAI || freeMotorway(q.e)) && !keptFree(q.e, q.idx) && !(TR.hold && q.e === TR.hold.free);
export function sightRange(P, x, z) {
  const dx = x - P.x;
  const dz = z - P.z;
  const d = Math.max(hyp(dx, dz), 1e-6);
  const c = (dx * Math.cos(P.h) + dz * Math.sin(P.h)) / d;
  return c > ringOf().view ? ringOf().ahead : c < -ringOf().mirror ? ringOf().behind : ringOf().near;
}
const EYES = { ahead: 150, beside: 45, behind: 90 };
export function unseen(P, x, z) {
  const range = sightRange(P, x, z);
  const { ahead, behind } = ringOf();
  return hyp(x - P.x, z - P.z) > (range === ahead ? EYES.ahead : range === behind ? EYES.behind : EYES.beside);
}
const DOWN_THE_STREET = { side: 40, metres: 300 };
export function mayVanish(P, x, z) {
  const dx = x - P.x;
  const dz = z - P.z;
  const side = Math.abs(dz * Math.cos(P.h) - dx * Math.sin(P.h));
  return unseen(P, x, z) && (side > DOWN_THE_STREET.side || hyp(dx, dz) > DOWN_THE_STREET.metres);
}
export const outOfSight = (P, x, z) => hyp(x - P.x, z - P.z) >= sightRange(P, x, z);
export function ringTarget(x, z) {
  let km = 0;
  const slots = ringSlots();
  for (const i of listNear(listGrid(slots, 64), x, z, ringOf().far, SLOT_NEAR)) {
    const q = slots[i];
    if (slotOpen(q) && hyp(q.x - x, q.z - z) < ringOf().far) km += (q.perKm * ringOf().step) / 1000;
  }
  return Math.min(ringOf().cap, Math.round(km * TR.density));
}
export function ringCount(x, z) {
  let n = 0;
  for (const v of TR.veh) if (ringCar(v) && hyp(v.x - x, v.z - z) < ringOf().far) n++;
  return n;
}
const tramAt = (x, z, r) => TR.trams.some((m) => hyp(m.x - x, m.z - z) < r);
const slotTaken = (q) =>
  tramAt(q.x, q.z, 12) ||
  TR.veh.some((w) => hyp(w.x - q.x, w.z - q.z) < 30) ||
  TR.peds.some((p) => hyp(p.x - q.x, p.z - q.z) < 15) ||
  (!!TR.bus && hyp(TR.bus.x - q.x, TR.bus.z - q.z) < 30);
function ringPlace(P, near, hidden) {
  const pool = [];
  let tot = 0;
  const slots = ringSlots();
  for (const i of listNear(listGrid(slots, 64), P.x, P.z, ringOf().far, SLOT_NEAR)) {
    const q = slots[i];
    const d = hyp(q.x - P.x, q.z - P.z);
    if (d < near || d > ringOf().far || !slotOpen(q)) continue;
    if (hidden && d < sightRange(P, q.x, q.z)) continue;
    pool.push(q);
    tot += q.draw;
  }
  for (let k = 0; k < 12 && pool.length; k++) {
    let r = RNG() * tot;
    let i = 0;
    while (i < pool.length - 1 && r > pool[i].draw) r -= pool[i++].draw;
    const q = pool[i];
    if (slotTaken(q)) continue;
    const v = mkVeh('car');
    placeOnLane(v, q.e, q.idx, q.s);
    v.v = ms(q.e.limit) * (freeMotorway(q.e) ? 0.86 : 0.6);
    TR.veh.push(v);
    return true;
  }
  return false;
}
function ringFill(P) {
  ringState.t = ringOf().every;
  const want = ringTarget(P.x, P.z);
  for (let k = 0; k < want * 3 && ringCount(P.x, P.z) < want; k++) ringPlace(P, 45, false);
}
function staleSituation(v, P) {
  v.sitT ??= TR.time;
  return TR.time - v.sitT > 90 && outOfSight(P, v.x, v.z);
}
function ringDrops(v, P) {
  const d = hyp(v.x - P.x, v.z - P.z);
  return d > ringOf().gone || (d > ringOf().drop && sightRange(P, v.x, v.z) !== ringOf().ahead);
}
function ringStep(P, dt) {
  ringState.t -= dt;
  if (ringState.t > 0) return;
  ringState.t = ringOf().every;
  let ringCars = 0;
  for (const v of TR.veh) {
    if (v.situation && staleSituation(v, P)) v.dead = true;
    if (MAP.info.big && v.type === 'bike' && !ringKeeps(v) && hyp(v.x - P.x, v.z - P.z) > ringOf().gone) v.dead = true;
    if (v.type === 'bus' && ringDrops(v, P)) v.dead = true;
    if (!ringCar(v) || v.dead) continue;
    if (!ringKeeps(v) && ringDrops(v, P)) v.dead = true;
    else ringCars++;
  }
  const missing = Math.min(ringTarget(P.x, P.z) - ringCount(P.x, P.z), ringOf().cap + 4 - ringCars);
  for (let k = 0; k < Math.min(2, missing); k++) ringPlace(P, ringOf().near, true);
}
export const PARK_BUBBLE = { make: 400, drop: 700, every: 1 };
function parkSeed(e) {
  const key = (MAP.town || 'generated-' + MAP.seed) + ':' + e.id;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}
const busRoll = (e, asked) => mulberry32((parkSeed(e) ^ Math.imul(MAP.seed * 97 + asked, 2654435761)) >>> 0)();
const parksAlong = (e) => e.sw && !e.bike && !e.dead;
const hasFeatures = (e) => parksAlong(e) || !!e.narrow || !!(e.bay && (e.bay.gap || e.bay.boxes)) || !!e.bus;
function parkStep(P, dt) {
  const B = TR.parkBubble;
  B.t -= dt;
  if (B.t > 0) return;
  B.t = PARK_BUBBLE.every;
  const gone = new Set();
  for (const [e, cars] of B.edges)
    if (e.poly.project(P.x, P.z).dist > PARK_BUBBLE.drop) {
      for (const c of cars) gone.add(c);
      B.edges.delete(e);
      B.empty.delete(e);
    }
  if (gone.size) TR.parked = TR.parked.filter((c) => !gone.has(c));
  if (TR.bus && gone.has(TR.bus)) TR.bus = null;
  const segs = mapGrids(MAP).segs;
  for (const i of gridNear(segs, P.x, P.z, PARK_BUBBLE.make)) {
    const e = segs.items[i].e;
    if (B.edges.has(e) || !hasFeatures(e) || e.poly.project(P.x, P.z).dist > PARK_BUBBLE.make) continue;
    B.edges.set(e, edgeFeatures(e, mulberry32(parkSeed(e))));
  }
  serveStops(TR, P, B, busRoll);
}
export function parkAround(P) {
  if (!MAP.info || !MAP.info.big || !TR.parkBubble || TR.player !== P) return;
  TR.parkBubble.t = 0;
  parkStep(P, 0);
}
const BUBBLE_NEAR = [];
const BUBBLE_PICK = 40;
function spawnInBubble(type) {
  const P = TR.player;
  if (!P) return false;
  const segs = mapGrids(MAP).segs;
  for (let k = 0; k < 12; k++) {
    const a = RNG() * Math.PI * 2;
    const r = BIG_RING.near + (BIG_RING.far - BIG_RING.near) * RNG();
    const near = gridNear(segs, P.x + Math.cos(a) * r, P.z + Math.sin(a) * r, BUBBLE_PICK, BUBBLE_NEAR);
    if (!near.length) continue;
    const e = segs.items[near[Math.floor(RNG() * near.length)]].e;
    const idx = RNG() < 0.5 ? 0 : 1;
    const lane = type === 'bike' ? e.blane && e.blane[idx] : e.lane[idx];
    if (!lane || e.noAI || e.narrow || lane.len < 20 || !leadsOn(e, idx)) continue;
    const s = rand(5, lane.len - 10);
    const p = lane.at(s);
    const d = hyp(p.x - P.x, p.z - P.z);
    if (d < BIG_RING.near || d > BIG_RING.far || d < sightRange(P, p.x, p.z)) continue;
    if (!laneClear(e, idx, s, type, 30)) continue;
    const v = mkVeh(type);
    placeOnLane(v, e, idx, s);
    v.v = type === 'bike' ? v.vb : ms(e.limit) * 0.8;
    TR.veh.push(v);
    return true;
  }
  return false;
}
function spawnRider(P) {
  const free = (q) =>
    leadsOn(q.e, q.idx) &&
    hyp(q.x - P.x, q.z - P.z) >= BIG_RING.near &&
    outOfSight(P, q.x, q.z) &&
    laneClear(q.e, q.idx, q.s, 'bike', 30);
  const q = riderPlace(MAP.edgeList, P, free);
  if (!q) return false;
  const v = mkVeh('bike');
  Object.assign(v, { rider: true }, q.e.blane ? {} : { carLane: true, lo: RIDER.lane });
  placeOnLane(v, q.e, q.idx, q.s);
  v.v = v.vb;
  TR.veh.push(v);
  return true;
}
const spawnFar = (type) => (MAP.info.big ? spawnInBubble(type) : spawnAtPortal(type));
function parkAlong(e, R) {
  const out = [];
  const tracks = tramways(MAP, cityFacts());
  const within = (a, b) => a + (b - a) * R();
  for (const sd of [1, -1])
    for (let q = e.trimA + 10; q < e.len - e.trimB - 10; q += 5.7) {
      if (e.median && e.median.sd === sd) break;
      if (R() > (e.pk == null ? 0.42 : e.pk)) continue;
      if (tightBend(e, q)) continue;
      if (e.zebra != null && Math.abs(q - e.zebra) < 9) continue;
      if (MAP.info.city && e.bus && e.bus.side === sd && Math.abs(q - e.bus.s) < 14) continue;
      if (e.narrow && q > e.narrow.s0 - 18 && q < e.narrow.s1 + 18) continue;
      if (e.bay && e.bay.side === sd && q > e.bay.s0 - 7 && q < e.bay.s1 + 7) continue;
      if (e.rail != null && Math.abs(q - e.rail) < 14) continue;
      if (e.levels && levelAt(e, q)) continue;
      const p = e.poly.at(q);
      const d = sd * (e.hw + 1.0 + within(-0.05, 0.12));
      if (taskSite(p.x, p.z)) continue;
      if (onNeighbour(e, p.x - p.dz * d, p.z + p.dx * d)) continue;
      if (MAP.info.big && onOtherRoad(e, p.x - p.dz * d, p.z + p.dx * d)) continue;
      const c = {
        type: 'car',
        parked: true,
        onPavement: true,
        x: p.x - p.dz * d,
        z: p.z + p.dx * d,
        h: Math.atan2(p.dz, p.dx) + (sd < 0 && !e.oneway ? Math.PI : 0) + within(-0.04, 0.04),
        v: 0,
        len: 4.3,
        wid: 1.8,
        ind: 0,
        brake: false,
        color: CAR_COLORS[Math.floor(R() * CAR_COLORS.length)],
      };
      if (reachesIntoLane(e, c)) continue;
      if (keepsTramsMoving(tracks, c.x, c.z)) continue;
      if ((!kerbCheck || !kerbCheck(c)) && loweredFree(e, q, sd, PARK_CLEAR)) {
        TR.parked.push(c);
        out.push(c);
      }
    }
  return out;
}
function parkInBoxes(e, R) {
  const F = rowFrame(e);
  const { bay } = e;
  for (let k = 0; k < bay.boxes; k++) {
    if (k === BOX.free) continue;
    const q = rowPoint(F, boxAlong(bay, k, bay.depth / 2), bay.depth / 2);
    TR.parked.push({
      type: 'car',
      parked: true,
      bay: true,
      ...q,
      h: F.h + bay.angle + (bay.angle > 1.5 && R() < 0.4 ? Math.PI : 0),
      v: 0,
      len: 4.3,
      wid: 1.8,
      ind: 0,
      brake: false,
      color: CAR_COLORS[Math.floor(R() * CAR_COLORS.length)],
    });
  }
}
function edgeFeatures(e, R) {
  const from = TR.parked.length;
  if (e.narrow && e.narrow.site) {
    const nw = e.narrow;
    const sd = nw.side;
    const put = (q, d, o) => {
      const p = e.poly.at(q);
      TR.parked.push(
        Object.assign(
          {
            parked: true,
            x: p.x - p.dz * d,
            z: p.z + p.dx * d,
            h: Math.atan2(p.dz, p.dx),
            v: 0,
            ind: 0,
            brake: false,
            color: 0,
          },
          o,
        ),
      );
    };
    for (let q = nw.s0 + 1.2; q < nw.s1; q += 2.6) put(q, sd * (e.hw - 2.25), { type: 'barrier', len: 2.3, wid: 0.3 });
    for (const q of [nw.s0, nw.s1])
      for (const d of [0.6, 1.7]) put(q, sd * (e.hw - d), { type: 'barrier', len: 0.3, wid: 1.0, cross: true });
    put((nw.s0 + nw.s1) / 2 + 4, sd * (e.hw - 1.2), { type: 'digger', len: 4.6, wid: 1.9 });
    put(nw.s0 + 5, sd * (e.hw - 1.1), { type: 'heap', len: 3.4, wid: 1.8 });
  } else if (e.narrow && e.narrow.van) {
    const nw = e.narrow;
    const q = (nw.s0 + nw.s1) / 2;
    const p = e.poly.at(q);
    const d = nw.side * (e.hw - 1.15);
    TR.parked.push({
      type: 'car',
      van: true,
      sty: 3,
      parked: true,
      x: p.x - p.dz * d,
      z: p.z + p.dx * d,
      h: Math.atan2(p.dz, p.dx) + (nw.side < 0 ? Math.PI : 0),
      v: 0,
      len: 5.9,
      wid: 2.05,
      ind: 0,
      brake: false,
      haz: true,
      color: 0xf2f2ee,
    });
  } else if (e.narrow)
    for (let q = e.narrow.s0 + 2.5; q < e.narrow.s1; q += 5.6) {
      const p = e.poly.at(q);
      const d = e.narrow.side * (e.hw - 1.0);
      TR.parked.push({
        type: 'car',
        parked: true,
        x: p.x - p.dz * d,
        z: p.z + p.dx * d,
        h: Math.atan2(p.dz, p.dx) + (e.narrow.side < 0 ? Math.PI : 0),
        v: 0,
        len: 4.3,
        wid: 1.8,
        ind: 0,
        brake: false,
        color: CAR_COLORS[Math.floor(R() * CAR_COLORS.length)],
      });
    }
  if (parksAlong(e)) parkAlong(e, R);
  if (e.bay && e.bay.gap)
    for (const q of e.bay.gap.cars) {
      const p = e.poly.at(q);
      const d = e.bay.side * (e.hw + 1.2);
      TR.parked.push({
        type: 'car',
        parked: true,
        bay: true,
        x: p.x - p.dz * d,
        z: p.z + p.dx * d,
        h: Math.atan2(p.dz, p.dx) + (e.bay.side < 0 ? Math.PI : 0),
        v: 0,
        len: 4.3,
        wid: 1.8,
        ind: 0,
        brake: false,
        color: CAR_COLORS[Math.floor(R() * CAR_COLORS.length)],
      });
    }
  if (e.bay?.boxes) parkInBoxes(e, R);
  if (e.bus && !MAP.info.big) parkBus(TR, e);
  const parked = TR.parked.slice(from);
  if (MAP.info.city) for (const v of parked) v.heightEdge = e;
  return parked;
}
export function parkedOn(e) {
  const cars = TR.parked;
  TR.parked = [];
  const parked = hasFeatures(e) ? edgeFeatures(e, mulberry32(parkSeed(e))) : [];
  TR.parked = cars;
  return parked;
}
export function trafficInit(player) {
  streetReset();
  closuresOf(MAP);
  if (!MAP.world) findBlindLanes(MAP.edgeList);
  TR.nextId = 1;
  TR.abGapE = 150;
  TR.abGapW = 150;
  TR.bus = null;
  TR.veh = [];
  TR.ab = [];
  TR.peds = [];
  TR.events = [];
  TR.time = 0;
  TR.player = player;
  TR.spawnT = 0;
  TR.pedT = 6;
  TR.keepsFree = null;
  TR.learnersWay = [];
  const nCars = player ? 0 : Math.round(26 * TR.density);
  const nBikes = Math.round(5 * Math.min(1.4, TR.density));
  const edges = MAP.edgeList.filter((e) => !e.noAI && !e.narrow);
  let guard = 0;
  while (TR.veh.filter((v) => v.type === 'car').length < nCars && guard++ < 2000) {
    const e = pick(edges);
    const idx = RNG() < 0.5 ? 0 : 1;
    const lane = e.lane[idx];
    if (!lane || lane.len < 30) continue;
    const s = rand(8, lane.len - 20);
    const p = lane.at(s);
    if (player && hyp(p.x - player.x, p.z - player.z) < 45) continue;
    if (!laneClear(e, idx, s, 'car', 16)) continue;
    const v = mkVeh('car');
    placeOnLane(v, e, idx, s);
    v.v = ms(e.limit) * 0.5;
    TR.veh.push(v);
  }
  guard = 0;
  const be = edges.filter((e) => e.blane);
  while (be.length && TR.veh.filter((v) => v.type === 'bike').length < nBikes && guard++ < 500) {
    const e = pick(be);
    const idx = RNG() < 0.5 ? 0 : 1;
    const lane = e.blane[idx];
    const s = rand(5, lane.len - 15);
    if (!laneClear(e, idx, s, 'bike', 12)) continue;
    const v = mkVeh('bike');
    placeOnLane(v, e, idx, s);
    v.v = v.vb;
    TR.veh.push(v);
  }
  TR.siren = null;
  TR.learnerBacksUp = false;
  TR.keepClear = null;
  TR.parked = [];
  TR.train = { x: -9999, z: 0, on: false, len: 70 };
  for (const e of MAP.edgeList) {
    if (!MAP.info.big) edgeFeatures(e, RNG);
    if (e.rail != null) {
      const p = e.poly.at(e.rail);
      TR.train.z = p.z;
      TR.train.cx = p.x;
    }
  }
  addAll(TR.parked, closureProps(MAP));
  TR.parkBubble = { t: 0, edges: new Map(), empty: new Set(), asked: 0 };
  if (MAP.info.big && player) parkStep(player, 0);
  abInit();
  tramsInit(TR);
  if (!player) return;
  ringFill(player);
  const near = zebraAhead(player, ZEBRA_WALK.atStart, () => true);
  if (near) meetAtZebra(near);
}

const STUCK_AT_LAST = 180;
const blocksLearner = (v, P) => v.lead === P && P.v < 0.3 && v.leadGap < 10;
function waitsForItself(v) {
  let W = v.lead;
  for (let k = 0; k < 8 && W && W.v < 0.2; k++, W = W.lead) if (W === v) return true;
  return false;
}
const patienceInSight = (v, P) => (blocksLearner(v, P) || waitsForItself(v) ? STUCK_AT_LAST / 3 : STUCK_AT_LAST);
export function trafficStep(dt) {
  TR.time += dt;
  for (const v of TR.veh) navInfo(v);
  courtesyStep(dt, TR);
  for (const v of TR.veh) {
    stepVeh(v, dt);
    if (v.type === 'bus') busToItsLane(v, dt);
    navInfo(v);
    const lim = MAP.info.city && v.conn && v.lead && v.leadGap < 10 && v.lead.v < 1 ? 60 : 12;
    if (v.waitT > 60 || v.stuckT > lim) {
      const P = TR.player;
      if (!P || mayVanish(P, v.x, v.z) || v.stuckT > patienceInSight(v, P)) v.dead = true;
    }
  }
  if (TR.player && MAP.info.city) learnerAtPair(TR.player, dt);
  if (TR.player) ringStep(TR.player, dt);
  if (TR.player && MAP.info.big) parkStep(TR.player, dt);
  if (TR.veh.some((v) => v.dead)) TR.veh = TR.veh.filter((v) => !v.dead);
  TR.spawnT -= dt;
  if (TR.spawnT <= 0) {
    TR.spawnT = 1.5;
    const cars = TR.veh.filter((v) => v.type === 'car').length;
    const bikes = TR.veh.length - cars;
    if (!TR.player && cars < Math.round(26 * TR.density)) spawnFar('car');
    const usual = Math.round(5 * Math.min(1.4, TR.density));
    const riders = TR.veh.filter((v) => v.rider).length;
    if (bikes - riders < usual) spawnFar('bike');
    if (usual && MAP.info.big && TR.player && riders < moreRiders(MAP.edgeList, TR.player)) spawnRider(TR.player);
  }
  tramsStep(dt, TR);
  pedStep(dt);
  abStep(dt);
  if (TR.bus) busStep(dt);
  const rc = railClosed();
  const T = TR.train;
  if (T.cx == null) return;
  T.on = rc > 5 && rc < 19;
  T.x = T.cx - 420 + (rc - 5) * 60;
}

function busStep(dt) {
  const b = TR.bus;
  const e = b.e;
  const tc = (TR.time + 12 + (b.shift || 0)) % 64;
  const P = TR.player;
  const ln = e.lane[b.idx];
  busDoorStep(b, dt);
  if (b.st === 'stop') {
    b.haz = tc < 26;
    b.hazT = b.haz ? b.hazT + dt : 0;
    b.ind = 0;
    if (tc >= 26 && tc < 28 && canPullOut(b)) {
      b.st = 'out';
      b.t = 0;
    }
  } else if (b.st === 'out') {
    b.haz = false;
    b.hazT = 0;
    b.ind = -1;
    b.t += dt;
    if (b.t > 2.5 && wayOutFree(b, P ? [...TR.veh, P] : TR.veh)) b.st = 'go';
    else if (b.t > 12) b.st = 'stop';
  } else if (b.st === 'go') {
    let gap = 1e9;
    const ahead = (ws, len) => {
      const g = ws - b.s - (b.len + len) / 2;
      if (g > -2 && g < gap) gap = g;
    };
    for (const W of TR.veh) if (W.e === e && W.idx === b.idx && !W.conn) ahead(W.s, W.len);
    for (const W of TR.veh) if (W.conn && W.conn.in === e && W.conn.inIdx === b.idx) ahead(ln.len + W.s, W.len);
    if (P && P.e === e && !P.jx && P.dir === b.idx) ahead(laneS(e, b.idx, P.es), P.len);
    if (P && P.jx && P.jx.inEdge === e) ahead(ln.len + 1, P.len);
    const bend = speedBeforeBend(b, P ? [...TR.veh, P] : TR.veh);
    const pace = Math.min(8.5, bend, paceBeforeBends(ln, b.s, BEND.car), Math.max(0, (gap - 3) * 0.7));
    driveBus(b, dt, Math.max(b.v - FULL_BRAKE * dt, pace));
    const free = b.lo === b.lane && bendsForOne(b).every((bend) => b.s > bend.to + b.len);
    if (free || b.s > ln.len - 5) busDrivesOn(b);
  } else if (tc < 1.5) {
    const p = e.poly.at(e.bus.s);
    if (!P || mayVanish(P, p.x, p.z)) {
      b.st = 'stop';
      b.s = b.s0;
      b.lo = b.lo0;
      b.loH = 0;
      b.ind = 0;
      placeBus(b);
    }
  }
}

function staysAt(v, { x, z }) {
  const at = v.poly.project(x, z);
  Object.assign(v, { s: at.s, lo: -at.d });
  setPose(v);
}
function busDrivesOn(b) {
  const v = mkVeh('bus');
  Object.assign(v, { len: b.len, wid: b.wid, color: b.color, aggr: false, v0f: 0.9, v: b.v });
  placeOnLane(v, b.e, b.idx, b.s);
  staysAt(v, b);
  TR.veh.push(v);
  Object.assign(b, { st: 'away', v: 0, x: -9999 });
}
const TO_ITS_LANE = 0.12;
function busToItsLane(v, dt) {
  const P = TR.player;
  if (!v.lo || v.over || v.aside || (P && hyp(P.x - v.x, P.z - v.z) < v.len + 10)) return;
  const step = TO_ITS_LANE * v.v * dt;
  v.lo += clamp(-v.lo, -step, step);
}

export const laneS = (e, idx, es) => (idx === 0 ? es - e.trimA : e.len - e.trimB - es);
function pullConflict(v, P) {
  const e = v.e;
  const check = (W, ws) => {
    const behind = v.s - ws;
    if (behind > -6 && behind < Math.max(15, W.v * 2.2) && W.v > 2.5) return true;
    return false;
  };
  for (const W of TR.veh) if (W !== v && W.e === e && W.idx === v.idx && !W.conn && check(W, W.s)) return true;
  if (P && P.e === e && !P.jx && P.dir === v.idx && check(P, laneS(e, v.idx, P.es))) return true;
  return false;
}
function specialVeh(v, dt) {
  const P = TR.player;
  if (v.pull) {
    const S = v.pull;
    S.t += dt;
    v.ind = -1;
    if (S.t < S.wait) return 'hold';
    if (!S.go) {
      if (pullConflict(v, P)) return 'hold';
      S.go = true;
    }
    if (v.v > 0.4) {
      const d = clamp(-v.lo, 0, 0.55 * dt * Math.min(2.2, v.v));
      v.lo += d;
      v.loH = -Math.atan2(d, Math.max(v.v * dt, 1e-3));
    }
    if (v.lo > -0.05) {
      v.lo = 0;
      v.loH = 0;
      v.v0f = S.usual;
      v.pull = null;
      v.ind = 0;
      v.T = 1.3;
    }
    return null;
  }
  if (v.siren) sirenStep(v, P, dt);
  return null;
}
export function sirenAlongside(v, P) {
  const h = v.h - (v.loH || 0);
  const dx = P.x - v.x;
  const dz = P.z - v.z;
  const along = dx * Math.cos(h) + dz * Math.sin(h);
  const side = Math.abs(-dx * Math.sin(h) + dz * Math.cos(h));
  const half = (v.len + P.len) / 2;
  return side < 5.5 && along > -half - 2 && along < half + 3;
}
const DROPS_BACK = { slower: 3, steady: 1, sideways: 1.7, spare: 1, least: 0.5, room: 3, brake: 6 };
function dropsBackBy(v, P) {
  const behind = (P.x - v.x) * Math.cos(v.h) + (P.z - v.z) * Math.sin(v.h) - (v.len + P.len) / 2;
  const seconds = v.apDist / Math.max(v.v, 1) - v.lo / DROPS_BACK.sideways - DROPS_BACK.spare;
  const needed = (2 * Math.max(0, DROPS_BACK.room - behind)) / Math.max(DROPS_BACK.least, seconds);
  return Math.max(DROPS_BACK.slower, needed);
}
const OVERTAKES = { clear: 160, seconds: 6, spare: 140, firm: 4, gap: 3 };
function oncomingClear(v, e, seconds) {
  for (const W of TR.veh)
    if (W !== v && W.e === e && W.idx !== v.idx && !W.conn) {
      const ahead = e.len - e.trimB - e.trimA - W.s - v.s;
      const needed = Math.min(OVERTAKES.clear + OVERTAKES.seconds * v.v, OVERTAKES.spare + seconds * (v.v + W.v));
      if (ahead > -10 && ahead < needed) return false;
    }
  return true;
}
function sirenStep(v, P, dt) {
  const e = v.e;
  const out = v.lo > 0.5;
  let want = 0;
  let behind = false;
  let tooClose = false;
  v.sirenCap = Infinity;
  if (P && !v.conn && P.e === e && !P.jx && P.dir === v.idx) {
    const ds = laneS(e, v.idx, P.es) - v.s;
    const half = (v.len + P.len) / 2;
    const pullIn = half + 1.8 * P.v + 8;
    const faster = Math.max(0, v.v - P.v);
    v.outT = out ? (v.outT || 0) + dt : 0;
    behind = ds > half;
    tooClose = ds > 0 && ds - half < OVERTAKES.gap + (faster * faster) / (2 * OVERTAKES.firm);
    if (ds > -pullIn && ds < 45) {
      const canFinish = v.apDist > ds + pullIn + 30 && v.outT < 12;
      const seconds = out ? (ds + pullIn) / Math.max(1, faster) : Infinity;
      if (canFinish && (out || v.apDist > 150) && oncomingClear(v, e, seconds)) want = e.lw;
    }
  }
  if (want === 0 && out && P && (tooClose || sirenAlongside(v, P))) {
    want = v.conn ? v.lo : e.lw;
    v.sirenCap = Math.max(0, P.v - dropsBackBy(v, P));
  } else if (want === 0 && out && behind) v.sirenCap = Math.max(0, P.v - DROPS_BACK.steady);
  const rate = DROPS_BACK.sideways * clamp(v.v / 4, 0, 1) * dt;
  const d = clamp(want - (v.lo || 0), -rate, rate);
  v.lo = (v.lo || 0) + d;
  v.loH = Math.atan2(-d, Math.max(v.v * dt, 1e-3)) * 0.6;
  if (P && hyp(P.x - v.x, P.z - v.z) > 420) v.dead = true;
}
const SIREN_BACK = { metres: 125, room: 10 };
export function spawnSiren(P) {
  const e = P.e;
  if (!e || P.jx || e.oneway) return null;
  const ps = laneS(e, P.dir, P.es);
  if (ps < 140) return null;
  const from = ps - SIREN_BACK.metres;
  const between = (w) =>
    w.e === e && w.idx === P.dir && !w.conn && !w.isGhost && w.s > from - SIREN_BACK.room && w.s < ps;
  if (TR.veh.some(between)) return null;
  const v = mkVeh('car');
  Object.assign(v, { siren: true, sty: 5, aggr: false, len: 4.7, wid: 1.85, color: 0xffffff, v0f: 1, T: 0.9 });
  placeOnLane(v, e, P.dir, from);
  v.v = Math.min(ms(e.limit > 60 ? 105 : 60), P.v + 9);
  TR.veh.push(v);
  TR.siren = v;
  return v;
}
export function spawnPullOut(P) {
  const e = P.e;
  if (!e || P.jx || !e.sw) return null;
  const ch = Math.cos(P.h);
  const sh = Math.sin(P.h);
  const dLo = clamp(P.v * 3.0, 32, 46);
  const dHi = clamp(P.v * 4.5, 46, 66);
  let best = null;
  for (const c of TR.parked)
    if (c.type === 'car' && !c.bay && !c.van && hyp(c.x - P.x, c.z - P.z) < dHi + 8) {
      const dx = (c.x - P.x) * ch + (c.z - P.z) * sh;
      const dy = -(c.x - P.x) * sh + (c.z - P.z) * ch;
      if (dx > dLo && dx < dHi && dy > 2 && dy < 5 && Math.cos(c.h - P.h) > 0.95 && (!best || dx < best.dx))
        best = { c, dx };
    }
  if (!best) return null;
  const c = best.c;
  const ln = e.lane[P.dir];
  const pr = ln.project(c.x, c.z);
  if (pr.s < 5 || pr.s > ln.len - 30) return null;
  if (carBetween(e, P.dir, laneS(e, P.dir, P.es), pr.s + 15)) return null;
  TR.parked.splice(TR.parked.indexOf(c), 1);
  const { color, x, z } = c;
  const v = Object.assign(c, mkVeh('car'), { color, parked: false, onPavement: false, aggr: false, T: 1.0, ind: -1 });
  v.pull = { t: 0, wait: 2.4, go: false, usual: v.v0f };
  v.v0f = 0.75;
  placeOnLane(v, e, P.dir, pr.s);
  staysAt(v, { x, z });
  v.v = 0;
  TR.veh.push(v);
  return v;
}
const ROAD_BIKE = { from: 5, step: 5, end: 10, alone: 250 };
export function spawnRoadBike(P, e, idx) {
  if (TR.veh.some((w) => w.carLane && hyp(w.x - P.x, w.z - P.z) < ROAD_BIKE.alone)) return null;
  const lane = e.lane[idx];
  const from = P.e === e && P.dir === idx && !P.jx ? laneS(e, idx, P.es) : 0;
  const seen = (s) => {
    const { x, z, dx, dz } = lane.at(s);
    return !unseen(P, x + dz * RIDER.lane, z - dx * RIDER.lane);
  };
  let s = from + ROAD_BIKE.from;
  while (s < lane.len - ROAD_BIKE.end && seen(s)) s += ROAD_BIKE.step;
  if (s >= lane.len - ROAD_BIKE.end) return null;
  const v = mkVeh('bike');
  Object.assign(v, { carLane: true, vb: rand(4.6, 5.4), lo: RIDER.lane });
  placeOnLane(v, e, idx, s);
  v.v = v.vb;
  TR.veh.push(v);
  return v;
}

export function mkPed(x, z) {
  return {
    id: TR.nextId++,
    type: 'ped',
    x,
    z,
    h: 0,
    v: 0,
    len: 0.5,
    wid: 0.5,
    state: 'walk',
    onRoad: false,
    t: 0,
    waitT: 0,
    color: pick([0xc0392b, 0x2e6f95, 0x444444, 0xd4a017, 0x5b3a8c]),
  };
}
function besideZebra(e, side) {
  const c = e.poly.at(e.zebra);
  const rx = -c.dz * side;
  const rz = c.dx * side;
  const offset = e.hw + (MAP.info.city && e.sw ? Math.max(0.7, e.sw - 0.45) : 4.5);
  return { c, rx, rz, x: c.x + rx * offset, z: c.z + rz * offset };
}
export function spawnZebraPed(e) {
  const { c, rx, rz, x, z } = besideZebra(e, RNG() < 0.5 ? 1 : -1);
  const ped = mkPed(x, z);
  ped.zebra = true;
  ped.e = e;
  ped.hes = RNG() < 0.35 ? rand(2.2, 3.6) : 0.8;
  ped.dirX = -rx;
  ped.dirZ = -rz;
  ped.cx = c.x;
  ped.cz = c.z;
  ped.h = Math.atan2(-rz, -rx);
  TR.peds.push(ped);
  return ped;
}
const ZEBRA_WALK = { atStart: 70, far: 260, seconds: 6, metres: 14, patience: 45, odds: 0.5 };
function zebraAhead(P, far, mayStand) {
  const c = Math.cos(P.h);
  const s = Math.sin(P.h);
  let best = null;
  let least = far;
  for (const q of mapGrids(MAP).zebras) {
    const d = hyp(q.x - P.x, q.z - P.z);
    if (d >= least || (q.x - P.x) * c + (q.z - P.z) * s <= 0 || !mayStand(q)) continue;
    least = d;
    best = q.e;
  }
  return best;
}
const onZebra = () => TR.peds.some((p) => p.zebra);
export function meetAtZebra(e, wait = {}) {
  return Object.assign(spawnZebraPed(e), { expects: TR.time + ZEBRA_WALK.patience }, wait);
}
const unseenBeside = (P, e) =>
  [1, -1].every((side) => {
    const { x, z } = besideZebra(e, side);
    return unseen(P, x, z);
  });
export function zebraHidden(P, e) {
  const { x, z } = e.poly.at(e.zebra);
  return !onZebra() && hyp(x - P.x, z - P.z) < ZEBRA_WALK.far && unseenBeside(P, e);
}
function awaitsLearner(p) {
  const P = TR.player;
  if (!p.expects || !P || TR.time > p.expects) return false;
  return hyp(p.cx - P.x, p.cz - P.z) > (p.setsOff ?? P.v * ZEBRA_WALK.seconds + ZEBRA_WALK.metres);
}
function zebraCalls(dt) {
  TR.pedT -= dt;
  const P = TR.player;
  if (!P || TR.pedT > 0 || onZebra()) return;
  const e = zebraAhead(P, ZEBRA_WALK.far, (q) => unseenBeside(P, q.e));
  if (!e) return;
  TR.pedT = rand(16, 38) / Math.max(0.5, TR.density);
  if (RNG() < ZEBRA_WALK.odds) meetAtZebra(e);
  else spawnZebraPed(e);
}
const WALK_OFF = { speed: 1.35, room: 0.4, behindCars: 2.9, verge: 0.9, look: 45 };
const walkOffAt = (e) =>
  e.hw + (e.sw >= WALK_OFF.behindCars ? e.sw - 0.6 : e.sw ? Math.min(1.05, e.sw * 0.55) : WALK_OFF.verge);
function freeWalk(e, side, s, dir) {
  const lat = side * walkOffAt(e);
  let free = dir > 0 ? e.len - e.trimB - 1 - s : s - e.trimA - 1;
  const upTo = (a, b) => {
    const from = dir > 0 ? a - s : s - b;
    const to = dir > 0 ? b - s : s - a;
    if (to > 0) free = Math.min(free, from);
  };
  const here = e.poly.at(s);
  for (const c of TR.parked) {
    if (hyp(c.x - here.x, c.z - here.z) > WALK_OFF.look) continue;
    const q = e.poly.project(c.x, c.z);
    const half = c.len / 2 + WALK_OFF.room;
    if (Math.abs(q.d - lat) < c.wid / 2 + WALK_OFF.room) upTo(q.s - half, q.s + half);
  }
  for (const [sd, a, b] of walkBlocksOf(e)) if (sd === side) upTo(a, b);
  for (const [a, b] of roadsOnPavement(MAP, e, side)) upTo(a, b);
  return clamp(free, 0, WALK_OFF.look);
}
export function walkOff(p, e, crossedAt) {
  const s = p.besideLine ? e.poly.project(p.x, p.z).s : crossedAt;
  const q = e.poly.at(s);
  const side = Math.sign(p.dirZ * q.dx - p.dirX * q.dz) || 1;
  const ways = [1, -1].map((dir) => ({ dir, free: freeWalk(e, side, s, dir) }));
  const { dir, free } = ways[0].free >= ways[1].free ? ways[0] : ways[1];
  p.off = { e, side, s, dir, to: s + dir * free };
  p.onRoad = false;
}
function walkOffStep(p, dt) {
  const { e, side, dir, to } = p.off;
  const left = (to - p.off.s) * dir;
  p.v = left > 0 ? Math.min(WALK_OFF.speed, left / dt) : 0;
  p.off.s += dir * p.v * dt;
  p.distance = (p.distance ?? 0) + p.v * dt;
  const q = e.poly.at(p.off.s);
  const lat = side * walkOffAt(e);
  p.x = q.x - q.dz * lat;
  p.z = q.z + q.dx * lat;
  p.h += wrapPi(Math.atan2(q.dz * dir, q.dx * dir) - p.h) * Math.min(1, dt * 9);
  if (!TR.player || unseen(TR.player, p.x, p.z)) p.dead = true;
}
const STEP_AHEAD = { reach: 0.9, room: 0.25 };
function vehicleInWay(p, aside = 0) {
  const fromX = p.x - p.dirZ * aside;
  const fromZ = p.z + p.dirX * aside;
  const x = fromX + p.dirX * STEP_AHEAD.reach;
  const z = fromZ + p.dirZ * STEP_AHEAD.reach;
  const blocks = (W) => (W.lv || 0) === (p.lv || 0) && boxGap(W, x, z) < STEP_AHEAD.room && boxGap(W, fromX, fromZ) > 0;
  for (const i of vehiclesNear(p.x, p.z, 12)) if (blocks(TR.veh[i])) return TR.veh[i];
  return TR.player && TR.player.wid > 0 && blocks(TR.player) ? TR.player : null;
}
const WALK_ROUND = { after: 1.5, pace: 1.1, most: 6, step: 0.2 };
function shorterWayRound(p) {
  for (let aside = WALK_ROUND.step; aside <= WALK_ROUND.most; aside += WALK_ROUND.step)
    for (const way of [1, -1]) if (!vehicleInWay(p, way * aside)) return way;
  return 0;
}
function crossOn(p, pace, dt) {
  const W = vehicleInWay(p);
  if (!W) {
    if (p.wayRound) p.h = Math.atan2(p.dirZ, p.dirX);
    p.wayRound = 0;
    p.blockedT = 0;
    return pace;
  }
  p.blockedT = W.v < 0.3 ? (p.blockedT || 0) + dt : 0;
  if (p.blockedT < WALK_ROUND.after) return 0;
  p.wayRound ||= shorterWayRound(p);
  if (!p.wayRound) return 0;
  p.besideLine = true;
  const step = WALK_ROUND.pace * dt;
  const acrossX = -p.dirZ * p.wayRound;
  const acrossZ = p.dirX * p.wayRound;
  p.x += (acrossX - p.dirX) * step;
  p.z += (acrossZ - p.dirZ) * step;
  p.h = Math.atan2(acrossZ, acrossX);
  return WALK_ROUND.pace;
}
function childStep(p, dt) {
  const wait = p.delay || 0.3;
  p.v = p.t < wait ? 0 : crossOn(p, 3.2, dt);
  p.onRoad = p.t >= wait - 0.2;
  const { e, cx, cz, s } = p.path;
  if ((p.x - cx) * p.dirX + (p.z - cz) * p.dirZ >= walkOffAt(e)) walkOff(p, e, s);
}
function ballStep(p, dt) {
  const { e, cx, cz } = p.path;
  const past = (p.x - cx) * p.dirX + (p.z - cz) * p.dirZ;
  if (p.t > p.life && past > e.hw + 0.4) {
    p.v = 0;
    p.onRoad = false;
    if (!TR.player || unseen(TR.player, p.x, p.z)) p.dead = true;
    return;
  }
  p.v = Math.max(1.2, 3.0 - p.t * 0.35);
  p.onRoad = true;
  p.spin = (p.spin || 0) + (p.v * dt) / 0.11;
}
function pedStep(dt) {
  const P = TR.player;
  zebraCalls(dt);
  for (const p of TR.peds) {
    p.t += dt;
    if (p.off) {
      walkOffStep(p, dt);
      continue;
    }
    if (p.zebra) {
      const e = p.e;
      const dC = (p.x - p.cx) * -p.dirX + (p.z - p.cz) * -p.dirZ;
      if (p.state === 'walk') {
        p.v = awaitsLearner(p) ? 0 : 1.4;
        if (dC <= e.hw + 0.5) {
          p.state = 'wait';
          p.waitT = 0;
        }
      } else if (p.state === 'wait') {
        p.v = 0;
        p.waitT += dt;
        let safe = p.waitT > (p.hes || 0.8);
        const near = (W) => {
          const d = hyp(W.x - p.cx, W.z - p.cz);
          const tw = (W.x - p.cx) * Math.cos(W.h) + (W.z - p.cz) * Math.sin(W.h);
          const lat = Math.abs((W.x - p.cx) * p.dirX + (W.z - p.cz) * p.dirZ) < e.hw + 1;
          return lat && ((W.v > 1 && tw < 0 && d < Math.max(12, W.v * 3.2)) || Math.abs(tw) < (W.len || 4.5) / 2 + 1.5);
        };
        for (const W of TR.veh) if ((isMotor(W) || MAP.info.city) && near(W)) safe = false;
        if (P && near(P)) safe = false;
        if (safe) p.state = 'cross';
      } else if (p.state === 'cross') {
        p.v = crossOn(p, 1.4, dt);
        p.onRoad = dC > -e.hw - 0.3;
        if (dC < -e.hw - 0.6) {
          p.state = 'leave';
          p.onRoad = false;
        }
      } else if (dC < -walkOffAt(e)) {
        p.state = 'depart';
        p.zebra = false;
        walkOff(p, e, e.zebra);
      }
    } else if (p.act) {
      p.act(p, dt);
    } else if (p.turnCross) {
      crossingPedStep(p, dt);
    } else if (p.hurry) {
      hurryPersonStep(p, dt, TR, !!SIM.env?.wet);
    } else if (p.child) {
      childStep(p, dt);
    } else if (p.ball) {
      ballStep(p, dt);
    }
    if (MAP.info.city && p.type === 'ped') p.distance = (p.distance ?? 0) + p.v * dt;
    p.x += p.dirX * p.v * dt;
    p.z += p.dirZ * p.v * dt;
  }
  if (TR.peds.some((p) => p.dead)) TR.peds = TR.peds.filter((p) => !p.dead);
}
function walkAroundStandingCar(p, allStill, dt) {
  p.blockT = allStill ? (p.blockT || 0) + dt : 0;
  p.cs0 ??= p.cs;
  if (p.blockT < 2 || Math.abs(p.cs - p.cs0) > 9) return;
  const e = p.e;
  const away = p.cs0 < e.len / 2 ? 1 : -1;
  const a = e.poly.at(p.cs);
  const step = away * 1.2 * dt;
  p.cs += step;
  p.cx += a.dx * step;
  p.cz += a.dz * step;
  p.x += a.dx * step - p.dirX * 1.2 * dt;
  p.z += a.dz * step - p.dirZ * 1.2 * dt;
  p.v = 1.2;
  p.h = Math.atan2(a.dz * away, a.dx * away);
}
export function crossingPedStep(p, dt) {
  const e = p.e;
  const dC = (p.x - p.cx) * -p.dirX + (p.z - p.cz) * -p.dirZ;
  if (p.t < p.delay) {
    p.v = 0;
    return;
  }
  if (p.state === 'walk') {
    p.v = 1.35;
    if (dC <= e.hw + 0.4) {
      p.state = 'kerb';
      p.kerbT = p.t;
    }
  } else if (p.state === 'kerb') {
    p.v = 0;
    const coming = (W) => {
      const d = hyp(W.x - p.cx, W.z - p.cz);
      const along = (p.cx - W.x) * Math.cos(W.h) + (p.cz - W.z) * Math.sin(W.h);
      return (
        (d < Math.max(6, e.hw + 1.5) && Math.abs(along) < (W.len || 4.5) / 2 + 1.5) ||
        (W.v > 0.8 && along > 0 && d < W.v * 1.6 + 7 && !(p.trusts && W === TR.player))
      );
    };
    let blocked = 0;
    let allStill = true;
    const tally = (W) => {
      if (!coming(W)) return;
      blocked++;
      if (W.v >= 0.3) allStill = false;
    };
    for (const W of TR.veh) tally(W);
    if (TR.player) tally(TR.player);
    if (!blocked) {
      p.state = 'cross';
      p.h = Math.atan2(p.dirZ, p.dirX);
    } else walkAroundStandingCar(p, allStill, dt);
  } else if (p.state === 'cross') {
    p.v = crossOn(p, 1.35, dt);
    p.onRoad = dC > -e.hw - 0.3;
    if (dC < -e.hw - 0.6) {
      p.state = 'leave';
      p.onRoad = false;
    }
  } else {
    p.v = 1.35;
    if (dC < -walkOffAt(e)) walkOff(p, e, p.cs);
  }
}

const HIDEOUT = { beyond: 0.7, side: 1.2, gap: 0.5, far: 45 };
export function hideout(P, near, far) {
  const { e } = P;
  const way = P.dir === 0 ? 1 : -1;
  const behind = (c) => {
    const along = (e.poly.project(c.x, c.z).s - P.es) * way + c.len / 2 + HIDEOUT.beyond;
    const q = e.poly.at(P.es + along * way);
    const out = { x: -q.dz * way, z: q.dx * way };
    const x = q.x + out.x * (e.hw + HIDEOUT.side);
    const z = q.z + out.z * (e.hw + HIDEOUT.side);
    return { along, x, z, out, path: { e, s: P.es + along * way, cx: q.x, cz: q.z }, gap: boxGap(c, x, z) };
  };
  const free = ({ x, z }) => TR.parked.every((c) => c.type !== 'car' || boxGap(c, x, z) > HIDEOUT.gap);
  const places = TR.parked
    .filter((c) => c.type === 'car' && !c.bay && hyp(c.x - P.x, c.z - P.z) < HIDEOUT.far)
    .map(behind)
    .filter((q) => q.along > near && q.along < far && q.gap < 2 * HIDEOUT.beyond && free(q));
  return places.sort((a, b) => a.along - b.along)[0] || null;
}

function comesOut({ x, z, out, path }, kind) {
  const p = Object.assign(mkPed(x, z), { dirX: -out.x, dirZ: -out.z, h: Math.atan2(-out.z, -out.x), path }, kind);
  if (MAP.info.city) p.heightEdge = path.e;
  TR.peds.push(p);
  return p;
}
export const spawnChild = (place, delay = 0) =>
  comesOut(place, { child: true, len: 0.4, wid: 0.4, onRoad: !delay, delay });
export function spawnBall(place) {
  const { e } = place.path;
  const ball = comesOut(place, {
    type: 'ball',
    ball: true,
    len: 0.24,
    wid: 0.24,
    color: 0xd83a2a,
    life: (2 * e.hw + 2) / 2.2,
    onRoad: true,
  });
  spawnChild(place, 1.4);
  return ball;
}

function abPlace(c) {
  const W = c.old ? c.old.cw : CW;
  const dir = c.old ? c.old.dir : c.dir;
  c.lv = W.levelAt(c.s);
  const q = W.world(c.s, c.d);
  c.x = q.x;
  c.z = q.z;
  c.h = W.worldHeading(c.s, dir > 0 ? 0 : Math.PI);
}
function mkAb(dir, s, lane) {
  const r = RNG();
  const truck = r < 0.22;
  const fast = !truck && r > 0.75;
  const c = {
    id: TR.nextId++,
    type: truck ? 'truck' : 'car',
    ab: true,
    dir,
    s,
    x: s,
    ln: truck ? 0 : lane,
    v: 0,
    acc: 0,
    v0: ms(truck ? rand(80, 88) : fast ? rand(140, 165) : rand(105, 132)),
    len: truck ? 12 : 4.3,
    wid: truck ? 2.5 : 1.8,
    h: dir > 0 ? 0 : Math.PI,
    ind: 0,
    brake: false,
    polite: RNG() < 0.55,
    lcT: rand(0, 2),
    lcIntent: null,
    old: null,
    dead: false,
    lv: 0,
    d: 0,
    color: truck ? pick([0xe8e8e8, 0x2c4a7c, 0x8c2f2f, 0x3f6b3f]) : pick(CAR_COLORS),
  };
  if ((fast || laneEnding(s)) && dir > 0) c.ln = Math.max(c.ln, 1, CW.dropN || 0);
  c.d = (dir > 0 ? CW.laneE : CW.laneW)[c.ln];
  abPlace(c);
  c.v = c.v0 * 0.95;
  return c;
}
export function abSwitch(name) {
  const cw = { ...CW };
  if (!useAutobahn(MAP, name)) return false;
  for (const c of TR.ab)
    if (!c.old) {
      c.old = { cw, dir: c.dir };
      c.dir = 0;
    }
  abInit(TR.player);
  return true;
}
function abInit(P = null) {
  if (!CW.on) return;
  const seen = (s) => {
    if (!P) return false;
    const q = CW.world(s, CW.laneE[0]);
    return !outOfSight(P, q.x, q.z);
  };
  for (let s = CW.s0 + 60; s < CW.s1 - 100; s += rand(110, 260) / TR.density) {
    const lane = RNG() < 0.3 ? 1 : 0;
    if (!seen(s)) TR.ab.push(mkAb(1, s, lane));
  }
  if (CW.laneW.length)
    for (let s = CW.s0 + 60; s < CW.s1 - 100; s += rand(120, 280) / TR.density)
      TR.ab.push(mkAb(-1, s, RNG() < 0.3 ? 1 : 0));
}
function abPlayer() {
  const P = TR.player;
  if (!P || !CW.on) return null;
  const F = CW.local(P.x, P.z);
  if (F.s < CW.s0 || F.s > CW.s1 || F.d < CW.dMedE - 1.5 || F.d > CW.dOuterE + 2) return null;
  if (CW.chain && P.e && !P.jx && F.s > CW.decel[0] && !CW.chain.includes(P.e.id)) return null;
  return { P, s: F.s, d: F.d, v: P.v, len: P.len, isPlayer: true, h: CW.localHeading(F.s, P.h) };
}
const CALM_FOLLOWING = 2;
const brakesCalmlyBehind = (c, { s, v, len }) => idm(c.v, c.v, s - c.s - (len + c.len) / 2, v, 2.5) > -CALM_FOLLOWING;
function abLaneFree(c, L, P) {
  const lz = CW.laneE[L];
  const blocked = (o) => {
    if (Math.abs(o.d - lz) > 2.6) return false;
    const dx = o.s - c.s;
    if (o.isPlayer && dx > 0 && !brakesCalmlyBehind(c, o)) return true;
    const back = o.isPlayer
      ? kmh(o.v) * 0.5 + 18 + Math.max(0, o.v - c.v) * 3.5
      : 14 + o.v + Math.max(0, o.v - c.v) * 3.5;
    return dx > -back && dx < 12 + Math.max(0, c.v - o.v) * 2.5;
  };
  for (const o of TR.ab) if (o !== c && o.dir > 0 && blocked(o)) return false;
  return !(P && blocked(P));
}
const LANE_END_BRAKING = 160;
const beforeGain = (s) => CW.gain != null && s < CW.gain + 60;
function abStep(dt) {
  if (!CW.on) return;
  const P = abPlayer();
  const pAux = P && !!CW.accel && P.d > CW.dEdgeE && P.s > CW.accel[0] - 20 && P.s < CW.accel[1] + CW.taper;
  const joinsAhead = (c) => pAux && P.s - c.s > -20 && P.s - c.s < 90 + Math.max(0, c.v - P.v) * 3.5;
  let minE = 1e9;
  let maxW = -1e9;
  for (const c of TR.ab) {
    if (c.old) {
      c.s += c.v * c.old.dir * dt;
      abPlace(c);
      if (c.s > c.old.cw.s1 || c.s < c.old.cw.s0) c.dead = true;
      continue;
    }
    if (c.dir > 0 && c.ln < (CW.dropN || 0) && laneEnding(c.s) && abLaneFree(c, CW.dropN, P)) c.ln = CW.dropN;
    if (c.dir > 0 && c.ln === 0 && beforeGain(c.s)) c.ln = 1;
    const tz = (c.dir > 0 ? CW.laneE : CW.laneW)[c.ln];
    let gap = 1e9;
    let lv = 0;
    let lead = null;
    const see = (o) => {
      if (Math.abs(o.d - c.d) > 2.5) return;
      const dx = (o.s - c.s) * c.dir;
      if (dx <= 0) return;
      const g = dx - (o.len + c.len) / 2;
      if (g < gap) {
        gap = g;
        lv = o.ab ? o.v : o.v * Math.max(0, Math.cos(o.h));
        lead = o;
      }
    };
    for (const o of TR.ab) if (o !== c && o.dir === c.dir) see(o);
    if (P && c.dir > 0) see(P);
    const toLaneEnd = c.dir > 0 && c.ln < (CW.dropN || 0) ? CW.drop[1] - c.s - c.len / 2 : Infinity;
    if (toLaneEnd < Math.min(LANE_END_BRAKING, gap)) {
      gap = toLaneEnd;
      lv = 0;
      lead = null;
    }
    const acc = idm(c.v, c.v0, Math.max(gap, 0.05), lv, 2.5);
    if (lead && lead.isPlayer && acc < -3.2 && c.v > 8 && gap < Math.max(c.v * 0.6, (c.v - lv) * 3))
      TR.events.push({ type: 'forcedBrake', veh: c, acc });
    c.acc = acc;
    c.brake = acc < -0.8;
    c.v = Math.max(0, c.v + acc * dt);
    c.s += c.v * c.dir * dt;
    c.lcT -= dt;
    if (c.lcIntent) {
      c.lcIntent.t -= dt;
      if (c.lcIntent.t <= 0) {
        const want = c.lcIntent.ln;
        c.lcIntent = null;
        if (abLaneFree(c, want, P) && !(want === 0 && joinsAhead(c))) {
          c.ln = want;
          c.lcT = want === 1 ? 5 : 4;
        }
      }
    } else if (c.dir > 0 && c.lcT <= 0) {
      c.lcT = 0.5;
      const settled = Math.abs(c.d - tz) < 0.2;
      if (c.ln === 0 && settled && c.type === 'car') {
        const slow = lead && gap < Math.max(35, c.v * 2.2) && lv < c.v0 - 2;
        const letIn = pAux && c.polite && P.s - c.s > -8 && P.s - c.s < 70;
        if ((slow || letIn) && abLaneFree(c, 1, P)) c.lcIntent = { ln: 1, t: 1.1 };
      } else if (c.ln === 1 && settled) {
        let rg = 1e9;
        let rv = 99;
        for (const o of TR.ab)
          if (o.dir > 0 && Math.abs(o.d - CW.laneE[0]) < 2.5 && o.s > c.s && o.s - c.s < rg) {
            rg = o.s - c.s;
            rv = o.v;
          }
        if (P && Math.abs(P.d - CW.laneE[0]) < 2.6 && P.s > c.s && P.s - c.s < rg) {
          rg = P.s - c.s;
          rv = P.v;
        }
        const mayMove = (rg > 110 || rv >= c.v0 - 2) && !joinsAhead(c) && !laneEnding(c.s) && !beforeGain(c.s);
        if (mayMove && abLaneFree(c, 0, P)) c.lcIntent = { ln: 0, t: 1.1 };
      }
    }
    const dz = tz - c.d;
    const stp = 1.2 * dt;
    c.ind = c.lcIntent ? (c.lcIntent.ln > c.ln ? -1 : 1) : Math.abs(dz) > 0.25 ? (dz * c.dir < 0 ? -1 : 1) : 0;
    c.d += clamp(dz, -stp, stp);
    abPlace(c);
    if (c.dir > 0) {
      if (c.s > CW.s1) c.dead = true;
      minE = Math.min(minE, c.s);
    } else {
      if (c.s < CW.s0) c.dead = true;
      maxW = Math.max(maxW, c.s);
    }
  }
  if (TR.ab.some((c) => c.dead)) TR.ab = TR.ab.filter((c) => !c.dead);
  if (minE > CW.s0 + TR.abGapE) {
    TR.ab.push(mkAb(1, CW.s0, RNG() < 0.3 ? 1 : 0));
    TR.abGapE = rand(110, 260) / TR.density;
  }
  if (CW.laneW.length && maxW < CW.s1 - TR.abGapW) {
    TR.ab.push(mkAb(-1, CW.s1, RNG() < 0.3 ? 1 : 0));
    TR.abGapW = rand(120, 280) / TR.density;
  }
}

export function laneIndex(e, idx, lat, prev) {
  const lanes = e.lanes && e.lanes[idx];
  if (!lanes || lanes.length < 2) return 0;
  const wide = Math.max(...e.nl);
  const outer = e.oneway ? (e.lw * (wide - 1)) / 2 : e.cs / 2 + e.band - e.lw / 2;
  const k = (outer - lat) / e.lw;
  const slots = e.carSlots?.[idx];
  if (slots) {
    const best = slots.reduce((a, b) => (Math.abs(b - k) < Math.abs(a - k) ? b : a));
    if (prev != null && slots[prev] != null && Math.abs(k - slots[prev]) < Math.abs(k - best) + 0.4) return prev;
    return slots.indexOf(best);
  }
  const near = Math.round(k);
  if (Math.abs(k - near) > 0.3 && prev != null) return prev;
  return clamp(near, 0, lanes.length - 1);
}

const REENTER = 1.5;
function headsAlong(P, { out, outIdx }, s) {
  const { dx, dz } = out.poly.at(s);
  const along = Math.cos(P.h) * dx + Math.sin(P.h) * dz;
  return outIdx === 0 ? along > 0 : along < 0;
}
function followConn(P, loc) {
  const c = MAP.info.city && P.jx && P.jx.conn;
  if (!c || !loc || loc.e === c.out) return loc;
  const pr = c.out.poly.project(P.x, P.z);
  if (pr.dist > c.out.hw + CONN_KEEP.out || !headsAlong(P, c, pr.s)) return loc;
  return { e: c.out, s: pr.s, d: pr.d, dist: pr.dist };
}
const CONN_KEEP = { end: 2, near: 4, out: 1.5, planned: 1 };
function stillOnConn(P, e) {
  const c = P.jx.conn;
  if (!MAP.info.city || !c || e === c.out || P.jx.s >= c.poly.len - CONN_KEEP.end) return false;
  return c.poly.project(P.x, P.z).dist < CONN_KEEP.near;
}
function backAtExit(P, n, loc) {
  const L = P.leftJx;
  if (!MAP.info.city || !L || L.node !== n || L.edge !== loc.e || P.jx) return false;
  const e = loc.e;
  if (P.sv > 0.2 && Math.cos(P.h) * (n.x - P.x) + Math.sin(P.h) * (n.z - P.z) > 0) return false;
  const depth = n === e.na ? e.trimA - loc.s : loc.s - (e.len - e.trimB);
  return depth < REENTER;
}
const startsAt = new WeakMap();
function sideAtLine(c) {
  if (!startsAt.has(c)) {
    const p = c.poly.at(0);
    startsAt.set(c, c.in.poly.project(p.x, p.z).d);
  }
  return startsAt.get(c);
}
function fromOwnLane(c, P) {
  if (!c || !MAP.info.city) return c;
  let best = c;
  for (const o of c.node.connMap[c.in.id])
    if (o !== c && o.out === c.out && o.turn === c.turn && !o.bike && !o.closed)
      if (Math.abs(sideAtLine(o) - P.loc.d) < Math.abs(sideAtLine(best) - P.loc.d) - 0.3) best = o;
  return best;
}
const signalsLater = ({ ind, asked }, n) => !!ind && ind === asked?.side && asked.straightOn.includes(n);
export function updatePlayerNav(P) {
  const loc = followConn(P, locate(P.x, P.z, P.level || 0, P.e, MAP.info.city ? P.h : null));
  P.loc = loc;
  if (P.v > 0.2 || P.movedAt == null) P.movedAt = TR.time;
  P.level = loc ? levelAt(loc.e, loc.s) : 0;
  P.lv = P.level;
  P.navEv = P.navEv || [];
  P.apNode = null;
  P.apConn = null;
  P.apDist = 1e9;
  P.conn = null;
  P.inTL = false;
  let zoneNode = null;
  let onEdge = null;
  if (loc) {
    const e = loc.e;
    const d = e.poly.at(loc.s);
    const fwd = Math.cos(P.h) * d.dx + Math.sin(P.h) * d.dz;
    const prevE = P.e;
    P.e = e;
    P.dir = e.oneway ? 0 : fwd >= 0 ? 0 : 1;
    P.lat = P.dir === 0 ? loc.d : -loc.d;
    P.ln = laneIndex(e, P.dir, P.lat, prevE === e ? P.ln : 0);
    P.es = loc.s;
    P.fwd = fwd;
    if (loc.dist < e.hw + 6) {
      if (loc.s < e.trimA && e.na.conns.length) zoneNode = e.na;
      else if (loc.s > e.len - e.trimB && e.nb.conns.length) zoneNode = e.nb;
      else onEdge = e;
    }
  } else P.e = null;
  if (P.jx) {
    if (onEdge && stillOnConn(P, onEdge)) onEdge = null;
    if (onEdge) {
      P.navEv.push({ type: 'exit', node: P.jx.node, inEdge: P.jx.inEdge, outEdge: onEdge, jx: P.jx });
      if (MAP.info.city) P.leftJx = { node: P.jx.node, edge: onEdge };
      P.jx = null;
      P.lastEdge = onEdge;
    } else if (zoneNode && zoneNode !== P.jx.node) {
      P.navEv.push({ type: 'exit', node: P.jx.node, inEdge: P.jx.inEdge, outEdge: loc.e, jx: P.jx });
      P.jx = null;
      P.lastEdge = loc.e;
    }
  }
  if (zoneNode && backAtExit(P, zoneNode, loc)) zoneNode = null;
  if (!P.jx) {
    if (zoneNode) {
      const inEdge = P.lastEdge && zoneNode.armOf[P.lastEdge.id] ? P.lastEdge : loc.e;
      P.jx = { node: zoneNode, inEdge, t0: TR.time, v0: P.v };
      P.navEv.push({ type: 'enter', node: zoneNode, inEdge, jx: P.jx });
    } else if (onEdge) {
      if (P.lastEdge && P.lastEdge !== onEdge) {
        const n = [onEdge.na, onEdge.nb].find((m) => m.armOf[P.lastEdge.id]);
        if (n && n.conns.length) {
          const jx = { node: n, inEdge: P.lastEdge, t0: TR.time, v0: P.v };
          P.navEv.push({ type: 'enter', node: n, inEdge: P.lastEdge, jx });
          P.navEv.push({ type: 'exit', node: n, inEdge: P.lastEdge, outEdge: onEdge, jx });
        }
      }
      P.lastEdge = onEdge;
      const n = endNode(onEdge, P.dir);
      if (n.conns.length && n.connMap[onEdge.id]) {
        P.apNode = n;
        P.apDist = (P.dir === 0 ? onEdge.len - loc.s - onEdge.trimB : loc.s - onEdge.trimA) - P.len / 2;
        const ind = signalsLater(P, n) ? 0 : P.ind;
        P.apConn = guessConn(n, onEdge, ind);
        const tl = onEdge.tl[P.dir];
        P.inTL =
          !!tl &&
          P.apDist < tl.len + 2 &&
          P.lat < onEdge.cs / 2 + 0.2 + (onEdge.mid ? (P.dir === 0 ? onEdge.mid : -onEdge.mid) : 0);
        if (tl)
          P.apConn =
            (n.connMap[onEdge.id] || []).find(
              (c) => leftish(c) === P.inTL && (P.inTL || c.turn === (ind > 0 ? 'right' : 'straight')),
            ) || P.apConn;
        P.apConn = fromOwnLane(P.apConn, P);
      }
    }
  }
  P.jn = P.jx ? P.jx.node : null;
  if (P.jx) {
    const later = signalsLater(P, P.jx.node);
    const list = P.jx.node.connMap[P.jx.inEdge.id];
    const alt = [];
    let best = null;
    let bs = 1e9;
    if (list)
      for (const c of list) {
        const pr = c.poly.project(P.x, P.z);
        const q = c.poly.at(pr.s);
        const dh = Math.abs(wrapPi(P.h - Math.atan2(q.dz, q.dx)));
        const want = P.ind < 0 ? 'left' : P.ind > 0 ? 'right' : 'straight';
        const planned = MAP.info.city && P.wantOut === P.jx.node.id + '>' + c.out.id ? CONN_KEEP.planned : 0;
        const sc = pr.dist + 3 * dh + (later || c.turn === want ? 0 : 1.5) - planned;
        if (P.jx.node.type === 'roundabout') {
          if (pr.dist < 3) alt.push({ c, rem: c.poly.len - pr.s, s: pr.s });
        } else if (sc < bs) {
          bs = sc;
          best = c;
          P.s = pr.s;
        }
      }
    if (alt.length) {
      alt.sort((a, b) => a.rem - b.rem);
      const k = alt[Math.min(alt.length - 1, P.ind > 0 ? 0 : 1)];
      best = k.c;
      P.s = k.s;
    }
    P.conn = best;
    if (MAP.info.city) Object.assign(P.jx, { conn: best, s: P.s });
  }
}
