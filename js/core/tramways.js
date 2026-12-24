import { gridAdd, gridAddSegment, gridNear, makeGrid, mapGrids } from './grid.js';
import { leftArrow, realTown, sigState } from './map.js';
import { levelAt } from './levels.js';
import { Poly, boundsOf, clamp, hyp, ms } from './util.js';

export const TRAM = { wid: 2.4, module: 6.2, joint: 1.3, gauge: 1.435 };
const HALF = TRAM.wid / 2;
const CAR_HALF = 0.95;
export const SWEPT = HALF + CAR_HALF + 0.15;

const FIT = { step: 4, room: 0.1, beside: 0.12, most: 1.6, rounds: 60, keep: 0.6 };
const PAIR = { least: 2.75, from: 2.3, to: 6 };
const PARTNER = { near: 1.8, far: 6.5, step: 20, against: -0.9 };
const LINK_COS = 0.77;
const AGAINST_CARS = 12;
const SHORT_WAY_AGAINST = 26;
const REACH = 16;
const STOP_REACH = { track: 14, group: 30 };
const MARK_REACH = 14;
export const STREET_STOP_ROOM = 2;

const keyOf = (x, z) => Math.round(x * 10) + ',' + Math.round(z * 10);
const NEAR = [];

const PIECES = new WeakMap();
function piecesOf(path) {
  let grid = PIECES.get(path);
  if (!grid) {
    grid = makeGrid(16);
    for (let i = 1; i < path.p.length; i++) gridAddSegment(grid, i - 1, path.p[i - 1], path.p[i]);
    PIECES.set(path, grid);
  }
  return grid;
}
const PIECES_NEAR = [];
export function projectNear(path, x, z, reach) {
  let best = reach * reach;
  let found = null;
  for (const i of gridNear(piecesOf(path), x, z, reach, PIECES_NEAR)) {
    const a = path.p[i];
    const b = path.p[i + 1];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const L2 = ex * ex + ez * ez;
    const t = clamp(((x - a.x) * ex + (z - a.z) * ez) / L2, 0, 1);
    const px = a.x + ex * t;
    const pz = a.z + ez * t;
    const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d2 >= best) continue;
    best = d2;
    const L = Math.sqrt(L2);
    found = { s: path.cum[i] + t * L, d: ((x - a.x) * -ez + (z - a.z) * ex) / L, dist: Math.sqrt(d2) };
  }
  return found;
}

function pointsOf(flat) {
  const points = [];
  for (let i = 0; i + 1 < flat.length; i += 2) points.push({ x: flat[i], z: flat[i + 1] });
  return points;
}

export function splitAtSwitches(lists) {
  const ends = new Set(lists.flatMap((l) => [l[0], l.at(-1)]).map((p) => keyOf(p.x, p.z)));
  return lists.flatMap((list) => {
    const parts = [];
    let run = [list[0]];
    for (let i = 1; i < list.length; i++) {
      run.push(list[i]);
      if (i < list.length - 1 && !ends.has(keyOf(list[i].x, list[i].z))) continue;
      parts.push(run);
      run = [list[i]];
    }
    return parts;
  });
}

function partnerSide(line, others) {
  let side = 0;
  for (let s = Math.min(5, line.len / 2); s < line.len; s += PARTNER.step) {
    const p = line.at(s);
    const seen = new Set(gridNear(others, p.x, p.z, PARTNER.far, NEAR).map((i) => others.items[i]));
    for (const other of seen) {
      if (other === line) continue;
      const q = other.project(p.x, p.z);
      if (q.dist < PARTNER.near || q.dist > PARTNER.far || q.s < 0.1 || q.s > other.len - 0.1) continue;
      const a = other.at(q.s);
      if (Math.abs(a.dx * p.dx + a.dz * p.dz) < -PARTNER.against) continue;
      side += Math.sign((a.z - p.z) * p.dx - (a.x - p.x) * p.dz);
    }
  }
  return side;
}

export function inTravelDirection(lists) {
  const lines = lists.map((l) => new Poly(l));
  const grid = makeGrid();
  for (const line of lines)
    for (let i = 1; i < line.p.length; i++) gridAddSegment(grid, line, line.p[i - 1], line.p[i]);
  return lists.map((list, k) => (partnerSide(lines[k], grid) > 0 ? list.slice().reverse() : list));
}

function streetsNear(M, x, z, r) {
  const { segs } = mapGrids(M);
  const found = new Set();
  for (const i of gridNear(segs, x, z, r, NEAR)) if (!segs.items[i].e.lot) found.add(segs.items[i].e);
  return found;
}

const betweenJunctions = (e, s) => s > e.trimA && s < e.len - e.trimB;

function placeOnStreet(e, q, p) {
  const a = e.poly.at(q.s);
  const cos = a.dx * p.dx + a.dz * p.dz;
  return { cos, right: q.d * Math.sign(cos) };
}

const nearestGoal = (goals, right) =>
  goals.reduce((best, goal) => (Math.abs(goal - right) < Math.abs(best) ? goal - right : best), Infinity);
const dividerOf = (e) => (e.nl && !e.oneway ? ((e.nl[1] - e.nl[0]) * e.lw) / 2 : 0);
export function shiftWanted(e, right, way = 1) {
  const outside = e.hw + HALF + FIT.beside;
  const inside = e.hw - HALF - FIT.room;
  const least = e.oneway ? -inside : dividerOf(e) * way + HALF + 0.05;
  const goals = [-outside, outside];
  if (e.oneway && way < 0) return nearestGoal(goals, right);
  if (inside >= least) goals.push(clamp(right, least, inside));
  else if (inside > 0) goals.push(inside);
  return nearestGoal(goals, right);
}

function wantedMove(M, p) {
  let x = 0;
  let z = 0;
  let n = 0;
  for (const e of streetsNear(M, p.x, p.z, REACH)) {
    const q = e.poly.project(p.x, p.z);
    if (!betweenJunctions(e, q.s) || Math.abs(q.d) > e.hw + HALF + FIT.beside || levelAt(e, q.s)) continue;
    const { cos, right } = placeOnStreet(e, q, p);
    if (Math.abs(cos) < 0.9) continue;
    const move = shiftWanted(e, right, Math.sign(cos));
    if (Math.abs(move) > FIT.most) continue;
    x -= p.dz * move;
    z += p.dx * move;
    n++;
  }
  return n ? { x: x / n, z: z / n } : null;
}

function findPairs(nodes) {
  const grid = makeGrid();
  for (const node of nodes) gridAdd(grid, node, node.x, node.z);
  const pairs = [];
  for (const a of nodes) {
    let best = null;
    for (const i of gridNear(grid, a.x, a.z, PAIR.to + FIT.step, NEAR)) {
      const b = grid.items[i];
      if (a.dx * b.dx + a.dz * b.dz > PARTNER.against) continue;
      const x = b.x - a.x;
      const z = b.z - a.z;
      const left = x * a.dz - z * a.dx;
      const along = Math.abs(x * a.dx + z * a.dz);
      if (left < PAIR.from || left > PAIR.to || along > FIT.step) continue;
      if (!best || along < best.along) best = { a, b, along };
    }
    if (best) pairs.push(best);
  }
  return pairs;
}

function keepApart({ a, b }) {
  const left = (b.x + b.mx - a.x - a.mx) * a.dz - (b.z + b.mz - a.z - a.mz) * a.dx;
  const push = (PAIR.least - left) / 2;
  if (push <= 0) return;
  a.mx -= a.dz * push;
  a.mz += a.dx * push;
  b.mx += a.dz * push;
  b.mz -= a.dx * push;
}

function fitToStreets(M, lists) {
  const nodes = new Map();
  const nodeAt = (p, wanted) => {
    const key = keyOf(p.x, p.z);
    if (!nodes.has(key))
      nodes.set(key, { x: p.x, z: p.z, dx: p.dx, dz: p.dz, wanted: null, mx: 0, mz: 0, beside: [], partner: null });
    const node = nodes.get(key);
    node.wanted ||= wanted;
    return node;
  };
  const chains = lists.map((list) => {
    const line = new Poly(list);
    const n = Math.max(1, Math.round(line.len / FIT.step));
    const chain = [];
    for (let i = 0; i <= n; i++) {
      const p = line.at((line.len * i) / n);
      const node = nodeAt(i === 0 ? { ...p, ...list[0] } : i === n ? { ...p, ...list.at(-1) } : p, wantedMove(M, p));
      if (chain.length) {
        chain.at(-1).beside.push(node);
        node.beside.push(chain.at(-1));
      }
      chain.push(node);
    }
    return chain;
  });
  if (![...nodes.values()].some((n) => n.wanted)) return lists;
  const pairs = findPairs([...nodes.values()]);
  for (let k = 0; k < FIT.rounds; k++) {
    for (const node of nodes.values()) {
      let x = 0;
      let z = 0;
      for (const b of node.beside) {
        x += b.mx;
        z += b.mz;
      }
      x /= node.beside.length;
      z /= node.beside.length;
      const w = node.wanted;
      node.mx = w ? w.x * FIT.keep + x * (1 - FIT.keep) : x;
      node.mz = w ? w.z * FIT.keep + z * (1 - FIT.keep) : z;
    }
    for (const pair of pairs) keepApart(pair);
  }
  return chains.map((chain) => chain.map((n) => ({ x: n.x + n.mx, z: n.z + n.mz })));
}

function linkLines(lines) {
  const starts = new Map();
  for (const line of lines) {
    const p = line.poly.p[0];
    const key = keyOf(p.x, p.z);
    if (!starts.has(key)) starts.set(key, []);
    starts.get(key).push(line);
  }
  for (const line of lines) {
    const end = line.poly.p.at(-1);
    const a = line.poly.at(line.poly.len);
    line.next = (starts.get(keyOf(end.x, end.z)) || []).filter((next) => {
      const b = next.poly.at(0);
      return a.dx * b.dx + a.dz * b.dz > LINK_COS;
    });
    for (const next of line.next) next.before.push(line);
  }
}

export function streetAlong(M, line, s) {
  const p = line.poly.at(s);
  for (const e of streetsNear(M, p.x, p.z, REACH)) {
    const q = e.poly.project(p.x, p.z);
    if (!betweenJunctions(e, q.s) || Math.abs(q.d) > e.hw) continue;
    const { cos, right } = placeOnStreet(e, q, p);
    if (Math.abs(cos) > 0.9) return { e, room: e.hw - right - HALF, right };
  }
  return null;
}

export function placeStops(M, lines, stops, points = []) {
  for (const stop of stops) {
    const kind = points.find(([k, x, z]) => /^(platform|street)$/.test(k) && hyp(x - stop.x, z - stop.z) < 30)?.[0];
    const near = lines
      .map((line) => ({ line, q: line.poly.project(stop.x, stop.z) }))
      .filter(({ line, q }) => q.dist < STOP_REACH.group && q.s > 1 && q.s < line.poly.len - 1);
    const beside = near.filter(({ q }) => q.dist < STOP_REACH.track);
    for (const { line, q } of beside.length ? beside : near) {
      if (line.stops.some((other) => Math.abs(other.s - q.s) < 60)) continue;
      const street = streetAlong(M, line, q.s);
      const roomy = !!street && street.room > STREET_STOP_ROOM;
      const inStreet = kind ? kind === 'street' && !!street : roomy;
      line.stops.push({ s: q.s, name: stop.name, inStreet, e: street?.e || null, room: street?.room || 0 });
    }
  }
  for (const line of lines) line.stops.sort((a, b) => a.s - b.s);
}

const PACE = { step: 4, bend: 6, lateral: 0.65, most: ms(50), slowest: 2.8, streetEvery: 3 };
export function paceOn(M, line) {
  if (line.pace) return line.pace;
  const { poly } = line;
  const pace = [];
  const levels = [];
  let limit = PACE.most;
  for (let k = 0; k * PACE.step <= poly.len + PACE.step; k++) {
    const s = Math.min(k * PACE.step, poly.len);
    const from = Math.max(0, s - PACE.bend);
    const to = Math.min(poly.len, s + PACE.bend);
    const turn = Math.abs(poly.turn(from, to));
    if (k % PACE.streetEvery === 0) {
      const street = streetAlong(M, line, s);
      limit = street ? Math.min(PACE.most, ms(street.e.limit)) : PACE.most;
    }
    const bend = turn > 0.02 ? Math.sqrt((PACE.lateral * (to - from)) / turn) : PACE.most;
    pace.push(Math.max(PACE.slowest, Math.min(limit, bend)));
    levels.push(k % PACE.streetEvery === 0 ? levelOfTrack(M, poly.at(s)) : levels.at(-1));
  }
  line.pace = { v: pace, level: levels, step: PACE.step };
  return line.pace;
}

export function buildTramways(M, flats, points = []) {
  const split = splitAtSwitches(flats.map(pointsOf).filter((l) => l.length > 1));
  const lists = fitToStreets(M, inTravelDirection(split));
  const lines = lists.map((list, id) => ({ id, poly: new Poly(list), next: [], before: [], stops: [], zones: null }));
  for (const line of lines) line.bb = boundsOf(line.poly.p);
  linkLines(lines);
  return { lines, marks: points.filter(([kind]) => kind === 'cross').map(([, x, z]) => ({ x, z })) };
}

const BUILT = new WeakMap();
const NONE = { lines: [], marks: [] };
export function tramways(M, facts) {
  if (M.world) return M.world.trams || NONE;
  const town = M.info?.city ? realTown() : null;
  if (!town?.tram?.length) return NONE;
  if (!BUILT.has(M.edgeList)) BUILT.set(M.edgeList, { ...buildTramways(M, town.tram, town.tramPoints), placed: 0 });
  const net = BUILT.get(M.edgeList);
  const known = facts?.stops.length || 0;
  if (known !== net.placed) {
    net.placed = known;
    for (const line of net.lines) line.stops = [];
    placeStops(
      M,
      net.lines,
      facts.stops.filter((stop) => stop.tram),
      town.tramPoints,
    );
  }
  return net;
}
export const hasTracks = (M, net) => net.lines.length > 0 || !!M.world?.manifest?.trams;

const TRACK_NEAR = [];
export function* layTracks(net) {
  net.grid = makeGrid();
  let n = 0;
  for (const { poly } of net.lines)
    for (let i = 1; i < poly.p.length; i++) {
      const [a, b] = [poly.p[i - 1], poly.p[i]];
      const length = hyp(b.x - a.x, b.z - a.z);
      if (length < 0.01) continue;
      gridAddSegment(net.grid, { a, length, dx: (b.x - a.x) / length, dz: (b.z - a.z) / length }, a, b);
      if (++n % 64 === 0) yield;
    }
}
export function piecesNear(net, x, z, reach) {
  if (!net.grid) for (const job = layTracks(net); !job.next().done;);
  return gridNear(net.grid, x, z, reach, TRACK_NEAR);
}
export function nearTrack(net, x, z, reach) {
  if (!net.lines.length) return false;
  return piecesNear(net, x, z, reach).some((i) => {
    const { a, length, dx, dz } = net.grid.items[i];
    const s = clamp((x - a.x) * dx + (z - a.z) * dz, 0, length);
    return hyp(x - a.x - dx * s, z - a.z - dz * s) < reach;
  });
}
const SHORT_OF_TRACK = 1;
export function clearOfTracks(net, path, to) {
  for (let s = 0; s <= to + SHORT_OF_TRACK; s += 0.5) {
    const p = path.at(s);
    if (nearTrack(net, p.x, p.z, SWEPT)) return Math.max(0, s - SHORT_OF_TRACK);
  }
  return to;
}
const STOP_KEEPS_CLEAR = 24;
const PARKED_HALF = 0.9;
export function keepsTramsMoving(net, x, z) {
  if (nearTrack(net, x, z, HALF + PARKED_HALF + 0.35)) return true;
  return net.lines.some((line) =>
    line.stops.some((stop) => {
      if (!stop.inStreet) return false;
      const p = line.poly.at(stop.s);
      return hyp(p.x - x, p.z - z) < STOP_KEEPS_CLEAR;
    }),
  );
}

export const trackLines = (net) => net.lines.map((line) => (line.flat ??= line.poly.p.flatMap((p) => [p.x, p.z])));

const SLANT = { grows: 2, most: 0.6 };
const reachAt = (cos) => SWEPT + Math.min(SLANT.most, SLANT.grows * Math.sqrt(Math.max(0, 1 - cos * cos)));
function meeting(line, path, level) {
  const runs = [];
  let run = null;
  for (let p = 0; p <= path.len; p += 1) {
    const a = path.at(p);
    const q = projectNear(line, a.x, a.z, SWEPT + SLANT.most);
    const b = q && line.at(q.s);
    const cos = q ? a.dx * b.dx + a.dz * b.dz : 0;
    const inside = q && q.dist < reachAt(cos) && q.s > 0 && q.s < line.len && level(a, q.s);
    if (!inside) {
      run = null;
      continue;
    }
    if (!run) runs.push((run = { p0: p, p1: p, s0: q.s, s1: q.s, first: cos, least: 1, most: -1 }));
    run.p1 = p;
    run.s0 = Math.min(run.s0, q.s);
    run.s1 = Math.max(run.s1, q.s);
    run.last = cos;
    run.least = Math.min(run.least, cos);
    run.most = Math.max(run.most, cos);
  }
  return runs;
}

const SIDE_BY_SIDE = 0.85;
const FOLLOWS = (m) => m.least > SIDE_BY_SIDE;
const COMES_FROM_TRACK = (m) => m.p0 === 0 && m.first > 0.75;
const MERGE = { from: 2, length: 10 };
const JOINS = (m) => FOLLOWS(m) && m.p0 > 0 && m.s0 > MERGE.from;
const mergeOnly = (m) => ({
  ...m,
  p1: Math.min(m.p1, m.p0 + MERGE.length),
  s1: Math.min(m.s1, m.s0 + MERGE.length),
});
const RUNS_AGAINST = (m) => m.most < -SIDE_BY_SIDE;

const lineHeading = (line, s) => {
  const p = line.at(clamp(s, 0, line.len));
  return { x: p.dx, z: p.dz };
};

function followsPriority(line, m, n) {
  if (n.type !== 'prio') return false;
  const here = lineHeading(line, (m.s0 + m.s1) / 2);
  return n.arms.some(({ e }) => {
    if (!n.prio.includes(e.id)) return false;
    const s = e.na === n ? Math.min(e.len, e.trimA + 3) : Math.max(0, e.len - e.trimB - 3);
    const p = e.poly.at(s);
    const q = line.project(p.x, p.z);
    return Math.abs(p.dx * here.x + p.dz * here.z) > 0.8 && q.dist < e.hw + 8;
  });
}

const ownArrow = (n, c) =>
  !!n.arrows && ((c.turn === 'left' && leftArrow(n, c.in.id)) || (c.turn === 'right' && !!n.rarr?.includes(c.in.id)));

function turnsAcross(line, m, c) {
  if (c.turn === 'straight' || c.node.type === 'roundabout') return false;
  const start = c.poly.at(0);
  const here = lineHeading(line, m.s0 - 6);
  const after = lineHeading(line, m.s1 + 6);
  const tramGoesOn = here.x * after.x + here.z * after.z > 0.8;
  return tramGoesOn && Math.abs(start.dx * here.x + start.dz * here.z) > 0.8;
}

function ruleFor(line, m, c, crossMark) {
  if (crossMark) return 'cross';
  if (!c) return null;
  const n = c.node;
  if (turnsAcross(line, m, c) && !(n.type === 'light' && ownArrow(n, c))) return 'turn';
  if (n.type === 'prio' && !n.prio.includes(c.in.id) && followsPriority(line, m, n)) return 'prio';
  return null;
}

const LIGHT_REACH = { behind: 15, before: 10 };
function signalsOf({ p0, p1, conn, e, idx }) {
  if (conn) return conn.node.type === 'light' ? [conn] : [];
  const [from, to] = idx === 0 ? [e.na, e.nb] : [e.nb, e.na];
  if (p0 < LIGHT_REACH.behind && from.type === 'light')
    return from.conns.filter((c) => !c.bike && !c.closed && c.out === e && c.outIdx === idx);
  if (p1 > e.lane[idx].len - LIGHT_REACH.before && to.type === 'light')
    return to.connMap[e.id].filter((c) => !c.bike && !c.closed && c.inIdx === idx);
  return [];
}

const byStart = (a, b) => a.s0 - b.s0;

const HOLD = { room: 0.2, back: 24 };
function holdBefore(line, { own, s0 }) {
  let s = s0;
  while (s > Math.max(0, s0 - HOLD.back)) {
    const p = line.at(s);
    const q = own.project(p.x, p.z);
    const a = own.at(q.s);
    if (q.dist > reachAt(a.dx * p.dx + a.dz * p.dz) + HOLD.room) break;
    s -= 0.5;
  }
  return Math.max(0, s);
}
const sOn = (path, own, p) => {
  const a = own.at(p);
  return path.project(a.x, a.z).s;
};
const spanOn = (path, own, { p0, p1 }) => (path === own ? {} : { p0: sOn(path, own, p0), p1: sOn(path, own, p1) });
const widest = (a, b) =>
  a
    ? {
        ...a,
        p0: Math.min(a.p0, b.p0),
        p1: Math.max(a.p1, b.p1),
        s0: Math.min(a.s0, b.s0),
        s1: Math.max(a.s1, b.s1),
        rule: a.rule || b.rule,
        ways: new Set([...a.ways, ...b.ways]),
        signals: [...new Set([...a.signals, ...b.signals])],
      }
    : b;
function letTurnersYield({ meets }) {
  const yields = new Map(meets.filter((m) => m.conn && m.rule).map((m) => [m.conn, m.rule]));
  for (const m of meets) {
    if (m.conn || m.rule || !m.signals.length) continue;
    const others = m.signals.filter((c) => !yields.has(c));
    if (!others.length) m.rule = yields.get(m.signals[0]);
    m.signals = others;
  }
}
function zonesFrom(line, meets, joinWithin) {
  const zones = [];
  for (const m of meets.sort(byStart)) {
    const last = zones.at(-1);
    if (last && m.s0 < last.s1 + joinWithin) {
      last.s1 = Math.max(last.s1, m.s1);
      last.meets.push(m);
    } else zones.push({ s0: m.s0, s1: m.s1, meets: [m] });
  }
  for (const zone of zones) {
    letTurnersYield(zone);
    zone.hold = Math.min(...zone.meets.map((m) => holdBefore(line, m)));
    zone.byPath = new Map();
    for (const m of zone.meets) zone.byPath.set(m.path, widest(zone.byPath.get(m.path), m));
    zone.meets = [...zone.byPath.values()];
  }
  return zones;
}

const JOIN = 4;
const nearOr = (path, { x, z }, reach) => projectNear(path, x, z, reach) || path.project(x, z);
export function deckUnder(M, p) {
  let deck = null;
  for (const e of streetsNear(M, p.x, p.z, REACH)) {
    if (!e.levels) continue;
    const q = projectNear(e.poly, p.x, p.z, e.hw + 6);
    if (!q) continue;
    const a = e.poly.at(q.s);
    if (Math.abs(a.dx * p.dx + a.dz * p.dz) < 0.9) continue;
    const level = levelAt(e, q.s);
    if (level > (deck?.level || 0)) deck = { e, s: q.s, level };
  }
  return deck;
}
export const levelOfTrack = (M, p) => deckUnder(M, p)?.level || 0;

function waysAlong(e, idx) {
  const { conns = [] } = idx === 0 ? e.nb : e.na;
  const turning = conns.filter((c) => c.in === e && c.inIdx === idx).map((c) => c.appr || c.lead);
  return new Set([e.lane[idx], ...(e.lanes?.[idx] || []), ...turning].filter(Boolean));
}
export function* findZones(M, net, line) {
  if (line.zones) return;
  const { poly } = line;
  const nodes = new Set();
  const streets = new Set();
  for (let s = 0; s <= poly.len; s += 6) {
    const p = poly.at(s);
    for (const e of streetsNear(M, p.x, p.z, REACH)) {
      streets.add(e);
      for (const n of [e.na, e.nb]) if (hyp(n.x - p.x, n.z - p.z) < 45) nodes.add(n);
    }
    if (s % 60 === 0) yield;
  }
  const meets = [];
  let against = 0;
  const add = (path, found, conn, e, idx, own = path) => {
    for (const run of found) {
      const m = JOINS(run) ? mergeOnly(run) : run;
      const headOn = RUNS_AGAINST(m);
      if (headOn && (conn || m.p1 - m.p0 > SHORT_WAY_AGAINST)) {
        against += conn ? 0 : m.p1 - m.p0;
        continue;
      }
      if ((FOLLOWS(run) && !JOINS(run)) || COMES_FROM_TRACK(m)) continue;
      const middle = poly.at((m.s0 + m.s1) / 2);
      const mark = net.marks.find((q) => hyp(q.x - middle.x, q.z - middle.z) < MARK_REACH);
      const at = {
        ...m,
        ...spanOn(path, own, m),
        path,
        own,
        ways: new Set([own]),
        conn,
        e,
        idx,
        node: conn?.node || null,
        mark,
      };
      meets.push({ ...at, rule: ruleFor(poly, m, conn, mark), signals: headOn ? [] : signalsOf(at) });
    }
  };
  for (const e of streets) {
    if (e.noAI) continue;
    for (const idx of [0, 1]) {
      const main = e.lane[idx];
      if (!main) continue;
      for (const lane of waysAlong(e, idx)) {
        const raised = e.levels
          ? (a, s) => levelAt(e, nearOr(e.poly, a, e.hw + 6).s) === levelOfTrack(M, poly.at(s))
          : () => true;
        add(main, meeting(poly, lane, raised), null, e, idx, lane);
      }
      yield;
    }
  }
  for (const n of nodes) {
    for (const c of n.conns || [])
      if (!c.bike && !c.closed && !c.out.noAI)
        add(
          c.poly,
          meeting(poly, c.poly, () => true),
          c,
          null,
        );
    yield;
  }
  if (line.zones) return;
  line.closed = against > AGAINST_CARS;
  line.zones = zonesFrom(poly, meets, JOIN);
  yield;
  paceOn(M, line);
}
export function zonesOn(M, net, line) {
  if (!line.zones) for (const job = findZones(M, net, line); !job.next().done;);
  return line.zones;
}

const CROSS = { before: [2.5, 4, 5.5, 7, 9, 12], beside: [0.8, 1.4, 2.2], room: 0.3 };
const offTheRoad = (M, net, { x, z }) =>
  !nearTrack(net, x, z, HALF + CROSS.room) &&
  [...streetsNear(M, x, z, REACH)].every((e) => e.poly.project(x, z).dist > e.hw + CROSS.room);
function crossBeside(M, net, { e, idx, s }) {
  const spots = CROSS.before.flatMap((before) =>
    CROSS.beside.map((beside) => {
      const p = e.lane[idx].at(Math.max(0, s - before));
      const q = e.poly.project(p.x, p.z);
      const aside = e.hw + beside - (idx === 0 ? q.d : -q.d);
      return { x: p.x - p.dz * aside, z: p.z + p.dx * aside, h: Math.atan2(p.dz, p.dx) };
    }),
  );
  return spots.find((spot) => offTheRoad(M, net, spot)) || null;
}
export function crossPlaces(M, net) {
  if (net.crosses) return net.crosses;
  const first = new Map();
  for (const line of net.marks.length ? net.lines : [])
    for (const zone of zonesOn(M, net, line))
      for (const m of zone.meets.filter((q) => q.rule === 'cross')) {
        const e = m.conn ? m.conn.in : m.e;
        const idx = m.conn ? m.conn.inIdx : m.idx;
        const s = m.conn ? e.lane[idx].len : m.p0;
        const known = first.get(`${e.id}|${idx}`);
        if (!known || s < known.s) first.set(`${e.id}|${idx}`, { e, idx, s });
      }
  return [...first.values()].map((place) => crossBeside(M, net, place)).filter(Boolean);
}

export const pathOf = (v) => (v.conn ? v.conn.poly : v.e?.lane[v.idx]);

const RED = /^r/;
export const hasLight = (m) => m.signals.length > 0;
export function redFor(m, from, seconds) {
  if (!hasLight(m)) return false;
  for (let t = 0; t <= seconds; t += 1)
    if (!m.signals.every((c) => RED.test(sigState(c.node, c.in.id, from + t, c.sigTurn || c.turn)))) return false;
  return true;
}
