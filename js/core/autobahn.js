import { Poly, hyp } from './util.js';
import { polyFrame, useCarriageway } from './carriageway.js';
import { levelAt } from './levels.js';
import { barrierAt } from './motorway.js';

export const LANES = {
  lw: 3.75,
  margin: 1000,
  taper: 40,
  decel: 200,
  decelMin: 120,
  call: 1000,
  back: 400,
  indicate: 90,
  shoulder: 30,
  gore: 80,
  aux: 2.9,
  auxOuter: 4.2,
  median: 2,
  entryBack: 200,
  exitAhead: 300,
  dropMin: 300,
  dropAhead: 300,
  dropMark: 300,
};

const dirOf = (e) => ({ x: e.nb.x - e.na.x, z: e.nb.z - e.na.z });
const ahead = (e, d) => {
  const v = dirOf(e);
  return (v.x * d.x + v.z * d.z) / (hyp(v.x, v.z) || 1);
};

function nextMotorway(e) {
  let best = null;
  let bd = 0.5;
  for (const a of e.nb.arms) {
    const o = a.e;
    if (o === e || o.kind !== 'motorway' || o.na !== e.nb) continue;
    const d = ahead(o, { x: dirOf(e).x / (e.len || 1), z: dirOf(e).z / (e.len || 1) });
    if (d > bd) {
      bd = d;
      best = o;
    }
  }
  return best;
}

function prevMotorway(e) {
  let best = null;
  let bd = 0.5;
  for (const a of e.na.arms) {
    const o = a.e;
    if (o === e || o.kind !== 'motorway' || o.nb !== e.na) continue;
    const d = ahead(o, { x: dirOf(e).x / (e.len || 1), z: dirOf(e).z / (e.len || 1) });
    if (d > bd) {
      bd = d;
      best = o;
    }
  }
  return best;
}

function chainOf(M, pFrom, pTo, toEnd = false) {
  const way = { x: pTo[0] - pFrom[0], z: pTo[1] - pFrom[1] };
  const L = hyp(way.x, way.z);
  const unit = { x: way.x / L, z: way.z / L };
  const along = (p) => (p.x - pFrom[0]) * unit.x + (p.z - pFrom[1]) * unit.z;
  const first = M.edgeList
    .filter((e) => e.kind === 'motorway' && ahead(e, unit) > 0.5)
    .map((e) => [e.poly.project(pFrom[0], pFrom[1]).dist, e])
    .sort((a, b) => a[0] - b[0])[0];
  if (!first) return null;
  const chain = [first[1]];
  for (let e = prevMotorway(first[1]); e && !chain.includes(e) && along(e.nb) > -LANES.margin; e = prevMotorway(e))
    chain.unshift(e);
  for (let e = nextMotorway(first[1]); e && !chain.includes(e); e = nextMotorway(e)) {
    chain.push(e);
    if (!toEnd && along(e.na) > L + LANES.margin) break;
  }
  return along(chain[chain.length - 1].nb) > L ? chain : null;
}

const lanes = (e) => (e.nl ? e.nl[0] : 1);

function middleOfLeftLanes(chain, n) {
  const pts = [];
  const at = new Map();
  const startOf = new Map();
  let s = 0;
  for (const e of chain) {
    startOf.set(e, s);
    at.set(e.na, s);
    const line = e.poly.offset(e.leftEdge ? ((n - lanes(e)) * LANES.lw) / 2 : 0);
    for (const q of pts.length ? line.p.slice(1) : line.p) {
      const last = pts[pts.length - 1];
      if (last) s += hyp(q.x - last.x, q.z - last.z);
      pts.push(q);
    }
    at.set(e.nb, s);
  }
  return { poly: new Poly(pts), at, startOf };
}

function specOf(chain, pIn, pOut, names, canEnter = (e) => !!e) {
  let { poly, at, startOf } = middleOfLeftLanes(chain, lanes(chain[0]));
  const sFrom = poly.project(pIn[0], pIn[1]).s;
  const sTo = poly.project(pOut[0], pOut[1]).s;
  const rampIn = (n) => n.arms.find((a) => a.e.kind === 'ramp' && a.e.nb === n && canEnter(a.e));
  const rampOut = (n) => n.arms.find((a) => a.e.kind === 'ramp' && a.e.na === n);
  const entryEdge = chain.find((e) => at.get(e.na) >= sFrom - LANES.entryBack && rampIn(e.na));
  const exitEdge = chain
    .filter((e) => at.get(e.nb) > sFrom && at.get(e.nb) < sTo + LANES.exitAhead && rampOut(e.nb))
    .sort((a, b) => Math.abs(at.get(a.nb) - sTo) - Math.abs(at.get(b.nb) - sTo))[0];
  if (!entryEdge || !exitEdge) return null;
  const entry = entryEdge.na;
  const exit = exitEdge.nb;
  const before = chain[chain.indexOf(entryEdge) - 1];
  let n = lanes(entryEdge);
  const joins = !!before && lanes(entryEdge) > lanes(before);
  const ends = joins && chain.slice(chain.indexOf(entryEdge)).find((e) => lanes(e) <= lanes(before));
  const merges = ends && startOf.get(ends) - at.get(entry) < 800;
  if (merges) n = lanes(before);
  ({ poly, at, startOf } = middleOfLeftLanes(chain, n));
  const sIn = at.get(entry);
  const sOut = at.get(exit);
  const accel = merges ? [sIn, startOf.get(ends)] : null;
  const gain = joins && !merges ? sIn : null;
  const lw = LANES.lw;
  const exitLane = lanes(exitEdge) > n ? startOf.get(exitEdge) : sOut - LANES.decel;
  const decel = [Math.min(exitLane, sOut - LANES.decelMin), sOut];
  const laneE = Array.from({ length: n }, (_, k) => ((n - 1) / 2) * lw - k * lw);
  const dEdgeE = (n * lw) / 2;
  const edgeAt = (q) => {
    for (const e of chain) if (q <= startOf.get(e) + e.len) return e;
    return chain[chain.length - 1];
  };
  const after = chain.find((e) => startOf.get(e) >= sOut - 1 && lanes(e) < n && e.len >= LANES.dropMin);
  const dropN = after ? n - lanes(after) : 0;
  const drop = after ? [startOf.get(after) - LANES.dropAhead, startOf.get(after)] : null;
  const spec = {
    drop,
    dropN,
    s0: 0,
    s1: poly.len,
    dMed: -dEdgeE - LANES.median,
    laneE,
    laneW: [],
    dAux: dEdgeE + lw / 2,
    dAuxOuter: dEdgeE + LANES.auxOuter,
    dEdgeE,
    dLaneSep: laneE[0] - lw / 2,
    dMedE: -dEdgeE,
    dOuterE: dEdgeE + LANES.aux,
    lw,
    accel,
    gain,
    decel,
    taper: LANES.taper,
    joins: [
      [sIn - 60, sIn + 15],
      [sOut - 15, sOut + 60],
    ],
    gore: [sOut, sOut + LANES.gore],
    exitCall: decel[0] - LANES.call,
    backTo: Math.max(sIn + 100, decel[0] - LANES.back),
    indicateExit: decel[0] - LANES.indicate,
    shoulderCheckExit: decel[0] - LANES.shoulder,
    exits: { [names[0]]: sIn, [names[1]]: sOut },
    limitAt: (q) => {
      const e = edgeAt(q);
      return e.noLimit ? Infinity : e.limit;
    },
    levelAt: (q) => {
      const e = edgeAt(q);
      return levelAt(e, q - startOf.get(e));
    },
    barrierAt: (q) => {
      const e = edgeAt(q);
      return barrierAt(e, q - startOf.get(e)).room;
    },
    edgeAt,
    chain: chain.map((e) => e.id),
  };
  const roles = {
    abEntry: entry.id,
    abEntryRamp: rampIn(entry).e.id,
    abExit: exit.id,
    exitRamp: rampOut(exit).e.id,
  };
  return { spec, frame: polyFrame(poly, 0), roles };
}

function reachable(M, ramp) {
  const seen = new Set([ramp]);
  const done = new Set([ramp.id + 0]);
  const q = [[ramp, 0]];
  while (q.length) {
    const [e, idx] = q.pop();
    const n = idx === 0 ? e.nb : e.na;
    for (const c of n.connMap[e.id] || [])
      if (c.out.kind !== 'motorway' && !done.has(c.out.id + c.outIdx)) {
        done.add(c.out.id + c.outIdx);
        seen.add(c.out);
        q.push([c.out, c.outIdx]);
      }
  }
  return seen;
}

function carriageway(M, chain, from, to, next, after, canEnter) {
  const T = M.ab.T;
  const made = chain && T.exits[from] && T.exits[to] && specOf(chain, T.exits[from], T.exits[to], [from, to], canEnter);
  if (!made) return null;
  return Object.assign(made, { next, after, from, to });
}

function markLaneEnd(M, C) {
  const { drop, dropN, chain } = C.spec;
  if (!drop) return;
  const from = drop[1] - LANES.dropMark;
  let s = 0;
  for (const id of chain) {
    const e = M.edges[id];
    if (s + e.len > from && s < drop[1] && e.nl)
      e.laneEnd = { k: C.spec.laneE.length - dropN, s0: Math.max(0, from - s), s1: Math.min(e.len, drop[1] - s) };
    s += e.len;
  }
}

export function useAutobahn(M, name) {
  const C = M.ab && M.ab.list[name];
  if (!C) return false;
  useCarriageway({ ...C.spec, name }, C.frame);
  Object.assign(M.role, C.roles);
  return true;
}

function motorwayRef(T, chain) {
  const on = new Set(chain.map((e) => parseInt(e.id.slice(1), 10)));
  const way = (T.ways || []).find((w) => w.c === 'motorway' && w.ref && w.on?.some((i) => on.has(i)));
  return way ? way.ref.split(';')[0].trim() : '';
}

export function loadMotorway(M, T, motorway) {
  M.ab = { T, list: {}, ref: motorway.ref };
  for (const { name, chain, exits, roles, next, after } of motorway.roads) {
    const road = carriageway(
      M,
      chain.map((id) => M.edges[id]),
      exits[0],
      exits[1],
      next,
      after,
      (e) => e.id === roles.abEntryRamp,
    );
    if (!road || road.roles.exitRamp !== roles.exitRamp) throw new Error('Incomplete test motorway');
    M.ab.list[name] = road;
  }
  if (!useAutobahn(M, 'main')) throw new Error('Missing test motorway');
}

export function realAutobahn(M, T) {
  const ex = T.exits || {};
  const [from, to, turn] = Object.keys(ex).sort((a, b) => (ex[a][2] ?? 0) - (ex[b][2] ?? 0));
  if (!to) return null;
  const east = chainOf(M, ex[from], ex[to]);
  M.ab = { T, list: {}, ref: motorwayRef(T, east || []) || 'Autobahn' };
  const main = carriageway(M, east, from, to, turn ? 'detour' : null, null);
  if (!main) return null;
  M.ab.list.main = main;
  if (turn) {
    const far = chainOf(M, ex[from], ex[turn], true);
    const detour = carriageway(M, far, from, turn, null, 'back');
    const west = chainOf(M, ex[turn], ex[to], true);
    const out = detour ? reachable(M, M.edges[detour.roles.exitRamp]) : new Set();
    const enter = (e) => out.has(e);
    const back = carriageway(M, west, turn, to, 'back2', null, enter);
    const back2 = carriageway(M, west, turn, from, null, null, enter);
    if (detour && back && back2 && far[0] === east[0]) Object.assign(M.ab.list, { detour, back, back2 });
    else main.next = null;
  }
  for (const C of Object.values(M.ab.list)) markLaneEnd(M, C);
  useAutobahn(M, 'main');
  return main.roles;
}
