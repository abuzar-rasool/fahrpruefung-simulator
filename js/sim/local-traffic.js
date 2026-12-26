import { RNG, clamp, hyp, ms } from '../core/util.js';
import { ordersHazards } from '../core/activities.js';
import { gridAdd, gridNear, makeGrid } from '../core/grid.js';
import { sigState } from '../core/map.js';

export const BUS_SERVICE = { near: 120, fresh: 200, jump: 60, runway: 40, ridesPerBus: 8, least: 0.25, most: 0.7 };
export const RIDERS = { perKm: 4, most: 5, reach: 500 };
export const CARS_PER_KM = { main: 10, town: 7, zone: 2.5, land: 3 };
const DAY_CARS_PER_KM = 1400;

export function carsPerKm(e) {
  const usual = CARS_PER_KM[e.kind];
  if (!usual || !e.perDay) return usual;
  return clamp(e.perDay / DAY_CARS_PER_KM, CARS_PER_KM.zone, 16);
}

const TRICKLE = { room: 12, inStep: 0.3, share: 0.3, watch: 96 };
const trickles = new WeakMap();
function passesOneByOne(e, idx) {
  const n = idx === 0 ? e.nb : e.na;
  const ahead = n.type === 'light' && (n.connMap[e.id] || []).find((c) => c.turn === 'straight' && !c.bike);
  if (!ahead || ahead.out.lane[ahead.outIdx].len > TRICKLE.room) return false;
  const next = ahead.outIdx === 0 ? ahead.out.nb : ahead.out.na;
  if (next.type !== 'light') return false;
  let green = 0;
  let both = 0;
  for (let t = 0; t < TRICKLE.watch; t += 0.5) {
    if (sigState(n, e.id, t, 'straight') !== 'g') continue;
    green++;
    if (sigState(next, ahead.out.id, t + 3, 'straight') === 'g') both++;
  }
  return both < green * TRICKLE.inStep;
}
export function throughput(e, idx) {
  if (e.throughput) return e.throughput[idx];
  if (!trickles.has(e)) trickles.set(e, [passesOneByOne(e, 0), passesOneByOne(e, 1)]);
  return trickles.get(e)[idx] ? TRICKLE.share : 1;
}

export const roadPull = ({ in: from, out: to, outIdx }) =>
  clamp(Math.sqrt((carsPerKm(to) || 3) / (carsPerKm(from) || 3)), 0.5, 1.4) * throughput(to, outIdx);

const BUS_FROM_KERB = 1.55;
const nearestLaneTo = (e, lo) => Math.max(0, Math.floor((lo - BUS_FROM_KERB - e.lw / 2) / e.lw + 0.05)) * e.lw;

export function parkBus(TR, e) {
  const { s, side } = e.bus;
  const p = e.poly.at(s);
  const d = side * (e.hw + BUS_FROM_KERB);
  const x = p.x - p.dz * d;
  const z = p.z + p.dx * d;
  const idx = side > 0 ? 0 : 1;
  const beside = e.lane[idx].project(x, z);
  const bus = {
    type: 'bus',
    parked: true,
    x,
    z,
    h: 0,
    v: 0,
    len: 11.5,
    wid: 2.5,
    ind: 0,
    brake: false,
    hazardStop: ordersHazards(e),
    haz: false,
    boardT: 0,
    color: 0xe8c832,
    e,
    idx,
    st: 'stop',
    t: 0,
    s0: beside.s,
    s: beside.s,
    lo0: beside.d,
    lo: beside.d,
    loH: 0,
    lane: nearestLaneTo(e, beside.d),
  };
  placeBus(bus);
  TR.bus = bus;
  TR.parked.push(bus);
  return bus;
}

export const isBoarding = (bus) => bus.boardT > 0;
export const paceBeside = (bus) => ms(bus.haz ? 8 : 30);
export const stillPullingOut = (bus) => bus.lo - bus.lane > 0.6;
export const canPullOut = (bus) => bus.e.lane[bus.idx].len - bus.s0 >= BUS_SERVICE.runway;

const BUS_OUT = { speedUp: 1.1, turn: 0.16, steer: 0.03, shift: 1.25, axle: 3.2, curve: 8, inLane: 0.3 };
const BUS_NEEDS = { moving: 0.8, room: 1, standing: 0.3, behind: 16, seconds: 2.5 };
export function placeBus(bus) {
  const lane = bus.e.lane[bus.idx];
  const rear = lane.at(Math.max(0, bus.s - BUS_OUT.axle));
  const front = lane.at(Math.min(lane.len, bus.s + BUS_OUT.axle));
  const h = Math.atan2(front.z - rear.z, front.x - rear.x);
  bus.x = (rear.x + front.x) / 2 - Math.sin(h) * bus.lo;
  bus.z = (rear.z + front.z) / 2 + Math.cos(h) * bus.lo;
  bus.h = h - (bus.loH || 0);
}
export function driveBus(bus, dt, fastest) {
  bus.v = Math.min(bus.v + BUS_OUT.speedUp * dt, fastest);
  const metres = bus.v * dt;
  const left = bus.lo - bus.lane;
  bus.s += metres;
  bus.loH = Math.min(BUS_OUT.turn, (bus.loH || 0) + BUS_OUT.steer * metres, (2 * left) / bus.len);
  bus.lo = left < 0.02 ? bus.lane : bus.lo - BUS_OUT.shift * bus.loH * metres;
  if (left < BUS_OUT.inLane) bus.ind = 0;
  placeBus(bus);
}
function seenFromBus(bus, W) {
  const turn = W.isPlayer && !W.jx ? null : W.conn;
  if ((turn ? turn.out : !W.jx && W.e) !== bus.e) return null;
  const rest = turn ? turn.poly.len - W.s : 0;
  const { x, z } = turn ? turn.poly.at(turn.poly.len) : W;
  const same = (turn ? turn.outIdx : W.isPlayer ? W.dir : W.idx) === bus.idx;
  const { s, d } = bus.e.lane[bus.idx].project(x, z);
  return { same, along: s - bus.s + (same ? -rest : rest), side: d };
}
function inTheWay(bus, W, metres, seconds) {
  const at = seenFromBus(bus, W);
  if (!at) return false;
  const moves = W.v > BUS_NEEDS.moving;
  const long = (bus.len + W.len) / 2;
  const wide = (bus.wid + W.wid) / 2;
  if (at.side < bus.lane - wide - (moves ? BUS_NEEDS.room : BUS_NEEDS.standing)) return false;
  if (!at.same) return at.along > -long && at.along < long + metres + W.v * seconds;
  const behind = moves ? BUS_NEEDS.behind + W.v * BUS_NEEDS.seconds : long;
  return at.side < bus.lo + wide && at.along > -behind && at.along < long;
}
export function wayOutFree(bus, others) {
  const metres = (bus.lo - bus.lane) / (BUS_OUT.shift * BUS_OUT.turn) + BUS_OUT.curve;
  const seconds = Math.sqrt((2 * metres) / BUS_OUT.speedUp);
  return !others.some((W) => inTheWay(bus, W, metres, seconds));
}

const BEND = {
  step: 0.5,
  halfCar: 0.9,
  spare: 0.15,
  brake: 1.5,
  hardest: 4,
  fastest: 8.5,
  before: 1,
  seconds: 1.5,
  moving: 0.5,
};
const wideBends = new WeakMap();
function leavesRoom(bus, s, oncoming) {
  const at = { ...bus, s, lo: bus.lane, loH: 0 };
  placeBus(at);
  const [ahead, right] = [
    { x: (Math.cos(at.h) * at.len) / 2, z: (Math.sin(at.h) * at.len) / 2 },
    { x: (-Math.sin(at.h) * at.wid) / 2, z: (Math.cos(at.h) * at.wid) / 2 },
  ];
  return [-1, 1].every((end) =>
    [-1, 1].every((side) => {
      const x = at.x + end * ahead.x + side * right.x;
      const z = at.z + end * ahead.z + side * right.z;
      const q = oncoming.project(x, z);
      return q.s < 0.1 || q.s > oncoming.len - 0.1 || q.dist > BEND.halfCar + BEND.spare;
    }),
  );
}
export function bendsForOne(bus) {
  const lane = bus.e.lane[bus.idx];
  if (wideBends.has(lane)) return wideBends.get(lane);
  const bends = [];
  const oncoming = bus.e.lane[1 - bus.idx];
  for (let s = bus.s0; oncoming && s < lane.len; s += BEND.step) {
    if (leavesRoom(bus, s, oncoming)) continue;
    const last = bends.at(-1);
    if (last && s - last.to < bus.len) last.to = s + BEND.step;
    else bends.push({ from: s - BEND.step, to: s + BEND.step });
  }
  wideBends.set(lane, bends);
  return bends;
}
function meetsIn(bus, bend, W) {
  const at = seenFromBus(bus, W);
  if (!at || at.same) return false;
  const long = (bus.len + W.len) / 2;
  const place = bus.s + at.along;
  if (place < bend.from - long) return false;
  const metres = bend.to + long - bus.s;
  const rolling = (Math.sqrt(bus.v * bus.v + 2 * BUS_OUT.speedUp * metres) - bus.v) / BUS_OUT.speedUp;
  const seconds = Math.max(rolling, metres / BEND.fastest) + BEND.seconds;
  return place - bend.to - long < (W.v > BEND.moving ? W.v * seconds : 0);
}
export function speedBeforeBend(bus, others) {
  const bend = bendsForOne(bus).find((q) => q.from - (bus.v * bus.v) / (2 * BEND.hardest) > bus.s);
  if (!bend || !others.some((W) => meetsIn(bus, bend, W))) return Infinity;
  return Math.sqrt(2 * BEND.brake * Math.max(0, bend.from - BEND.before - bus.s));
}

function stopSeenFrom(P, e) {
  const q = e.poly.at(e.bus.s);
  const dx = q.x - P.x;
  const dz = q.z - P.z;
  return { distance: hyp(dx, dz), ahead: dx * Math.cos(P.h) + dz * Math.sin(P.h) > -1 };
}

const busChance = ({ perHour }) =>
  perHour ? clamp(perHour / BUS_SERVICE.ridesPerBus, BUS_SERVICE.least, BUS_SERVICE.most) : 1;

export function serveStops(TR, P, bubble, arrived, roll) {
  const { edges: streets, empty, from } = bubble;
  const jumped = !from || hyp(P.x - from.x, P.z - from.z) > BUS_SERVICE.jump;
  bubble.from = { x: P.x, z: P.z };
  const held = TR.bus && stopSeenFrom(P, TR.bus.e);
  if (held && (held.ahead || held.distance < BUS_SERVICE.near)) return;
  let next = null;
  for (const e of streets.keys()) {
    if (!e.bus || e === TR.bus?.e || empty.has(e)) continue;
    const at = stopSeenFrom(P, e);
    if (!at.ahead || (!jumped && !arrived.includes(e) && at.distance < BUS_SERVICE.fresh)) continue;
    if (!next || at.distance < next.distance) next = { e, distance: at.distance };
  }
  if (!next) return;
  if (roll(next.e, bubble.asked++) >= busChance(next.e.bus)) {
    empty.add(next.e);
    return;
  }
  if (TR.bus) {
    const old = TR.bus;
    TR.parked = TR.parked.filter((c) => c !== old);
    const beside = streets.get(old.e);
    if (beside)
      streets.set(
        old.e,
        beside.filter((c) => c !== old),
      );
  }
  const bus = parkBus(TR, next.e);
  bus.heightEdge = next.e;
  streets.get(next.e).push(bus);
}

const riderState = { edges: null, grid: null };

export function forgetRiderPlaces() {
  riderState.edges = null;
}

function riderPlaces(edges) {
  if (riderState.edges === edges) return riderState.grid;
  const grid = makeGrid();
  for (const e of edges) {
    if (!e.riders || e.noAI || e.narrow) continue;
    for (const [idx, lane] of e.lane.entries()) {
      if (!lane || lane.len < 30) continue;
      const n = Math.max(1, Math.round(lane.len / 40));
      for (let k = 0; k < n; k++) {
        const s = ((k + 0.5) * lane.len) / n;
        const p = lane.at(s);
        gridAdd(grid, { e, idx, s, x: p.x, z: p.z, km: (e.riders * lane.len) / n / 1000 }, p.x, p.z);
      }
    }
  }
  Object.assign(riderState, { edges, grid });
  return grid;
}

function ridersNear(edges, P) {
  const grid = riderPlaces(edges);
  return gridNear(grid, P.x, P.z, RIDERS.reach)
    .map((i) => grid.items[i])
    .filter((q) => hyp(q.x - P.x, q.z - P.z) < RIDERS.reach);
}

export function moreRiders(edges, P) {
  const km = ridersNear(edges, P).reduce((sum, q) => sum + q.km, 0);
  return Math.min(RIDERS.most, Math.round(km * RIDERS.perKm));
}

export function riderPlace(edges, P, free) {
  const pool = ridersNear(edges, P).filter(free);
  const total = pool.reduce((sum, q) => sum + q.km, 0);
  let r = RNG() * total;
  return pool.find((q) => (r -= q.km) < 0) || null;
}
