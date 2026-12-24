import { BEND, secondsOver } from '../core/bends.js';
import { closuresOf } from '../core/closures.js';
import { MAP, START } from '../core/map.js';
import { ms, mulberry32 } from '../core/util.js';
import { JAM } from './jam.js';
import { SITUATIONS, castOf, givesWay, situationOf, startPlaces } from './situations.js';
import { unseen } from './traffic.js';

export const RUN = {
  mode: 'free',
  plan: [],
  wish: null,
  now: null,
  draws: new Map(),
  restT: 0,
  lookT: 0,
  steady: 0,
  share: 1,
  done: [],
};

export const isPlanned = (step) => RUN.plan.some((q) => q.step === step);
export const onSituation = (e) =>
  RUN.plan.some(({ step, from }) => step.out === e.id || from === e.id) ||
  [RUN.now?.conn.in, RUN.now?.conn.out].includes(e);
export function somethingWithin(P, route, metres) {
  let left = metres - (P.jx ? 0 : P.apDist);
  for (const step of route) {
    if (left < 0) return false;
    if (step.task || step === JAM.step || isPlanned(step)) return true;
    left -= MAP.edges[step.out]?.len ?? 0;
  }
  return false;
}

export function streetsBefore(P, route, metres, wanted) {
  const streets = [P.jx ? P.conn?.out : P.e];
  let left = metres - (P.jx ? 0 : P.apDist);
  for (const step of route) {
    if (left < 0 || !streets.at(-1)) break;
    if (wanted(step, streets.at(-1))) return streets;
    streets.push(MAP.edges[step.out]);
    left -= streets.at(-1)?.len;
  }
  return [];
}

const CALM_START = 450;
const AWAY = 1000;
export const LOOK = { near: 60, far: 300, inOurLane: 400, step: 10 };
export const looksFrom = (sit) => (sit.inOurLane ? LOOK.inOurLane : LOOK.far);
const LEARNER = { pace: 0.7, gives: 1.5, light: 10 };
const APART = { any: 200, same: 600, rest: 100 };
const KEEP = {
  task: { before: 150, after: 50 },
  jam: { before: 150, after: 60 },
  sign: { before: 80, after: 40 },
  siren: { after: 40 },
};
const MIX = { rvl: [4, 2], left: [5, 2], side: [3], turn: [2], rider: [3], meet: [3] };
const MOST = 6;
const COMES = { rider: 0.6, meet: 0.5 };
const TRIES = 200;

export function stretches(M, route) {
  let e = M.edges[START.edge];
  let at = 0;
  return route.map((st) => {
    const ways = !st.ab && !st.uturn && !st.back && M.nodes[st.node]?.connMap[e.id];
    const c = (ways && ways.find((q) => !q.bike && !q.far && q.out.id === st.out)) || null;
    const lane = c && (c.appr || c.lead || e.lane[c.inIdx]);
    const line = at + (c ? lane.len : AWAY);
    at = line + (c ? c.poly.len : 0);
    e = M.edges[st.out] || e;
    return { st, c, lane, line };
  });
}

const poseAt = (poly, s) => {
  const { x, z, dx, dz } = poly.at(s);
  return { x, z, h: Math.atan2(dz, dx) };
};
export function poseBefore(list, i, metres) {
  for (let k = i; list[k]?.c; k--) {
    const { lane } = list[k];
    if (metres <= lane.len) return poseAt(lane, lane.len - metres);
    metres -= lane.len;
    const way = list[k - 1]?.c?.poly;
    if (!way) return null;
    if (metres <= way.len) return poseAt(way, way.len - metres);
    metres -= way.len;
  }
  return null;
}

const lostAt = (c) => (c.node.type === 'light' ? LEARNER.light : givesWay(c) ? LEARNER.gives : 0);
function secondsBefore(list, i, metres) {
  let seconds = 0;
  for (let k = i; metres > 0; k--) {
    const { c, lane } = list[k];
    seconds += secondsOver(lane, ms(c.in.limit) * LEARNER.pace, BEND.careful, Math.max(0, lane.len - metres));
    metres -= lane.len;
    if (metres <= 0) break;
    seconds += lostAt(list[k - 1].c);
    metres -= list[k - 1].c.poly.len;
  }
  return seconds;
}

function lastChance(sit, list, i) {
  const cast = castOf(sit, list[i].c);
  if (!cast) return null;
  for (let metres = LOOK.near; metres < looksFrom(sit); metres += LOOK.step) {
    const pose = poseBefore(list, i, metres);
    if (!pose) return null;
    if (startPlaces(cast, (q) => unseen(pose, q.x, q.z), secondsBefore(list, i, metres))) return metres;
  }
  return null;
}

function keptFree(M, list) {
  const { traps } = closuresOf(M);
  const zones = [];
  const keep = (line, { before, after }) => zones.push([line - before, line + after]);
  for (const { st, c, lane, line } of list) {
    const { before, after } = KEEP.task;
    if (st.task) keep(line, { before, after: after + (c?.poly.len || 0) + M.edges[st.out].len });
    if (st === JAM.step) keep(line, KEEP.jam);
    if (c && traps[st.node + '|' + c.in.id]) keep(line, KEEP.sign);
    if (c && c.in.id === M.role.siren) keep(line, { before: lane.len, after: KEEP.siren.after });
  }
  return (at) => zones.some(([from, to]) => at > from && at < to);
}

export function fairPlaces(M, route) {
  const list = stretches(M, route);
  const kept = keptFree(M, list);
  return list.flatMap(({ st, c, line }, i) => {
    if (!c || kept(line)) return [];
    const chances = SITUATIONS.map(({ id, kind }) => ({ id, kind, last: lastChance(situationOf(id), list, i) }));
    return chances
      .filter(({ last }) => last && line - last > CALM_START)
      .map((place) => ({ ...place, at: line, step: st, from: c.in.id }));
  });
}

function tooClose(a, b) {
  const [first, next] = a.at < b.at ? [a, b] : [b, a];
  return next.at - first.at < Math.max(a.id === b.id ? APART.same : APART.any, next.last + APART.rest);
}

function drawn(places, share, need, rng) {
  const had = {};
  const set = [];
  let worth = 0;
  for (const { p } of places.map((p) => ({ p, k: rng() })).sort((a, b) => a.k - b.k)) {
    const n = (had[p.kind] ??= 0);
    const value = MIX[p.kind][Math.floor(n / share)];
    if (!value || set.length >= MOST * share || set.some((q) => tooClose(p, q))) continue;
    had[p.kind]++;
    worth += value * need(p.id);
    set.push(p);
  }
  return { set, worth };
}

export function planRoute(M, route, share = 1, need = () => 1) {
  const rng = mulberry32((M.seed * 7927 + 11) | 0);
  const rides = share > 1 || rng() < COMES.rider;
  const meets = share > 1 || mulberry32((M.seed * 7927 + 12) | 0)() < COMES.meet;
  const places = fairPlaces(M, route).filter(({ kind }) => ({ rider: rides, meet: meets })[kind] ?? true);
  let best = { set: [], worth: 0 };
  for (let k = 0; k < TRIES; k++) {
    const next = drawn(places, share, need, rng);
    if (next.worth > best.worth) best = next;
  }
  return best.set.sort((a, b) => a.at - b.at);
}
