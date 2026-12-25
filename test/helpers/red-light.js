import { MAP, sigState } from '../../js/core/map.js';
import { DT } from '../../js/core/state.js';
import { clamp, mulberry32, setRng } from '../../js/core/util.js';
import { EX, exLook, exStep } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { RIDER, TR, boxGap, endNode, mkVeh, placeOnLane, trafficStep, updatePlayerNav } from '../../js/sim/traffic.js';
import { moveTo, putCar } from './district.js';

const STEP = 0.25;
const LONGEST = 120;

function unitOf(n) {
  if (!n.paired) return [n];
  return [n, ...n.arms.filter(({ e }) => e.pairLink).map(({ e }) => (e.na === n ? e.nb : e.na))];
}

export const lightFor = (c, later = 0) => sigState(c.node, c.in.id, TR.time + later, c.sigTurn || c.turn);

export function turnsRed(c, least = 15) {
  const unit = unitOf(c.node);
  const kept = unit.map((n) => n.sigOff);
  const justRed = () => lightFor(c, -STEP) !== 'r' && lightFor(c) === 'r' && lightFor(c, least) === 'r';
  for (let k = 0; k * STEP < LONGEST && !justRed(); k++) for (const n of unit) n.sigOff = (n.sigOff || 0) + STEP;
  return { found: justRed(), restore: () => unit.forEach((n, k) => (n.sigOff = kept[k])) };
}

const forCars = (c) => !c.bike && !c.far && !c.closed;
export const laneTo = (c) => c.appr || c.lead || c.in.lane[c.inIdx];
const atLights = () => MAP.nodeList.filter(({ type }) => type === 'light').flatMap(({ conns }) => conns);
export const waysAtLights = () => atLights().filter((c) => forCars(c) && !c.in.noAI && !c.in.narrow && !c.in.bus);
export const straightOn = ({ node, in: e, inIdx }) =>
  node.connMap[e.id].find((c) => forCars(c) && c.turn === 'straight' && c.inIdx === inIdx);
export const leftLanesWithSameExit = () =>
  atLights().filter((c) => {
    if (!c.far || c.bike || c.closed || c.turn !== 'straight') return false;
    const beside = straightOn(c);
    return beside?.out === c.out && beside.outIdx === c.outIdx && laneTo(beside) !== laneTo(c);
  });
export const toTheEdge = ({ e, idx }, { x, z }) => e.hw - e.core.project(x, z).d * (idx ? -1 : 1);

const corners = ({ x, z, h, len, wid }) =>
  [-0.5, 0, 0.5].flatMap((along) =>
    [-0.5, 0.5].map((side) => [
      x + Math.cos(h) * along * len - Math.sin(h) * side * wid,
      z + Math.sin(h) * along * len + Math.cos(h) * side * wid,
    ]),
  );
export const gapBetween = (a, b) =>
  Math.min(...corners(a).map(([x, z]) => boxGap(b, x, z)), ...corners(b).map(([x, z]) => boxGap(a, x, z)));

const AT_LINE = 2;
export function putAtLight(type, c, behind, options = {}) {
  const v = Object.assign(mkVeh(type), { aggr: false, v0f: 0.95, vb: 4.8 }, options);
  const lane = type === 'bike' && !v.carLane ? c.in.blane[c.inIdx] : laneTo(c);
  placeOnLane(v, c.in, c.inIdx, lane.len - AT_LINE - behind - v.len / 2);
  if (lane === laneTo(c)) Object.assign(v, { next: c, after: null, poly: lane });
  TR.veh.push(v);
  return v;
}
export function cyclistBehind(c, metres, onCycleLane = false) {
  const comes = onCycleLane ? { v: 4.8 } : { v: 4.8, carLane: true, lo: RIDER.lane };
  return putAtLight('bike', onCycleLane ? c : straightOn(c), metres, comes);
}
export const cycleLaneEndsAt = ({ node, in: e, inIdx }) => !!e.blane?.[inIdx] && !node.bconnMap?.[e.id];

const mistakes = () => EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev);
function putLearner(c, metres) {
  setRng(mulberry32(1));
  putCar(c.in, c.inIdx, metres);
  Object.assign(TR, { density: 0, trams: [], ab: [] });
  EX.plan = [{ node: c.node.id, out: c.out.id, said: true, said2: true }];
}

const LEARNER = { gas: 2, brake: 4, most: 6, way: 150, after: 3 };
function wayThrough(c) {
  const lines = [laneTo(c)];
  let left = LEARNER.way;
  for (let way = c; way && left > 0;) {
    const { poly, out, outIdx } = way;
    const lane = out.lane[outIdx];
    lines.push(poly, lane);
    left -= poly.len + lane.len;
    const next = endNode(out, outIdx).connMap?.[out.id]?.filter(forCars) ?? [];
    way = next.find(({ turn }) => turn === 'straight') ?? next[0];
  }
  return (from, v) => {
    let s = from;
    let k = 0;
    while (k < lines.length - 1 && s > lines[k].len) s -= lines[k++].len;
    moveTo(lines[k], Math.min(s, lines[k].len), v);
  };
}

export function isBeside(bike) {
  const [x, z] = [bike.x - P.x, bike.z - P.z];
  const along = x * Math.cos(P.h) + z * Math.sin(P.h);
  return Math.abs(along) < (P.len + bike.len) / 2 && z * Math.cos(P.h) - x * Math.sin(P.h) > 0;
}

const RIDES = 0.5;
export function watchCyclist(c, others) {
  const seen = { beside: 0, gap: Infinity, edge: Infinity, brake: 0, first: null };
  return {
    seen,
    step(bike) {
      if (others().includes(P) && lightFor(c) !== 'g' && bike.v < 0.3 && isBeside(bike)) seen.beside += DT;
      for (const car of others()) seen.gap = Math.min(seen.gap, gapBetween(car, bike));
      if (!bike.conn && !bike.dead) seen.edge = Math.min(seen.edge, toTheEdge(bike, bike));
      if (bike.v > RIDES) seen.brake = Math.min(seen.brake, bike.acc);
      const car = others().find((v) => (v === P ? EX.lastExit?.node : v.lastConn?.node) === c.node);
      seen.first ??= bike.lastConn?.node === c.node ? 'cyclist' : car ? 'car' : null;
    },
  };
}

const through = () => !!EX.lastExit && EX.t - EX.lastExit.t > LEARNER.after;
export function waitWithCyclist(
  c,
  { metres = 28, onCycleLane = false, red = 15, goes = () => true, most = LEARNER.most } = {},
) {
  putLearner(c, AT_LINE);
  const drive = wayThrough(c);
  const light = turnsRed(c, red);
  const bike = cyclistBehind(c, metres, onCycleLane);
  const { seen, step } = watchCyclist(c, () => [P]);
  let green = null;
  let v = 0;
  let s = laneTo(c).len - AT_LINE - P.len / 2;
  for (let t = 0; light.found && t < LONGEST && !through() && !EX.crash; t += DT) {
    if (lightFor(c) === 'g') green ??= t;
    const mayGo = !!P.jx || !!EX.lastExit || lightFor(c) === 'g';
    v = clamp(v + (mayGo && goes(bike, t - green) ? LEARNER.gas : -LEARNER.brake) * DT, 0, most);
    s += v * DT;
    P.ind = c.turn === 'right' && !EX.lastExit ? 1 : 0;
    if (Math.round(t / DT) % 20 === 0) for (const look of ['mirror', 'shR']) exLook(look);
    drive(s, v);
    trafficStep(DT);
    updatePlayerNav(P);
    exStep(DT);
    step(bike);
  }
  light.restore();
  return { ...seen, found: light.found, faults: mistakes() };
}

const COMES = { from: 60, speed: 8, brake: 1.3, seconds: 20 };
export function brakeForRed(c, { stop, behind }) {
  putLearner(c, COMES.from + stop);
  const light = turnsRed(c, COMES.seconds);
  const bike = cyclistBehind(c, COMES.from + stop + behind, true);
  const { seen, step } = watchCyclist(c, () => [P]);
  const lane = laneTo(c);
  const rest = lane.len - stop - P.len / 2;
  let s = lane.len - COMES.from - stop;
  let v = COMES.speed;
  for (let t = 0; light.found && t < COMES.seconds; t += DT) {
    const room = Math.max(rest - s, 0.01);
    const need = (v * v) / (2 * room);
    if (need > COMES.brake) v = Math.max(0, v - need * DT);
    s += v * DT;
    moveTo(lane, s, v);
    trafficStep(DT);
    updatePlayerNav(P);
    exStep(DT);
    step(bike);
  }
  light.restore();
  return { ...seen, found: light.found, faults: mistakes() };
}
