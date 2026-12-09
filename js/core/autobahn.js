import { Poly, hyp } from './util.js';
import { polyFrame, useCarriageway, closing } from './carriageway.js';
import { levelAt } from './levels.js';

export const A3 = {
  from: '52',
  to: '53',
  detour: '54',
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

function chainOf(M, p52, p53, toEnd = false) {
  const way = { x: p53[0] - p52[0], z: p53[1] - p52[1] };
  const L = hyp(way.x, way.z);
  const unit = { x: way.x / L, z: way.z / L };
  const along = (p) => (p.x - p52[0]) * unit.x + (p.z - p52[1]) * unit.z;
  const first = M.edgeList
    .filter((e) => e.kind === 'motorway' && ahead(e, unit) > 0.5)
    .map((e) => [e.poly.project(p52[0], p52[1]).dist, e])
    .sort((a, b) => a[0] - b[0])[0];
  if (!first) return null;
  const chain = [first[1]];
  for (let e = prevMotorway(first[1]); e && !chain.includes(e) && along(e.nb) > -A3.margin; e = prevMotorway(e))
    chain.unshift(e);
  for (let e = nextMotorway(first[1]); e && !chain.includes(e); e = nextMotorway(e)) {
    chain.push(e);
    if (!toEnd && along(e.na) > L + A3.margin) break;
  }
  return along(chain[chain.length - 1].nb) > L ? chain : null;
}

function specOf(chain, pIn, pOut, names, canEnter = (e) => !!e) {
  const pts = [];
  const at = new Map();
  const startOf = new Map();
  let s = 0;
  for (const e of chain) {
    startOf.set(e, s);
    at.set(e.na, s);
    for (const q of e.poly.p)
      if (!pts.length || hyp(q.x - pts[pts.length - 1].x, q.z - pts[pts.length - 1].z) > 1e-3)
        pts.push({ x: q.x, z: q.z });
    s += e.len;
    at.set(e.nb, s);
  }
  const poly = new Poly(pts);
  const s52 = poly.project(pIn[0], pIn[1]).s;
  const s53 = poly.project(pOut[0], pOut[1]).s;
  const rampIn = (n) => n.arms.find((a) => a.e.kind === 'ramp' && a.e.nb === n && canEnter(a.e));
  const rampOut = (n) => n.arms.find((a) => a.e.kind === 'ramp' && a.e.na === n);
  const entryEdge = chain.find((e) => at.get(e.na) >= s52 - A3.entryBack && rampIn(e.na));
  const exitEdge = chain
    .filter((e) => at.get(e.nb) > s52 && at.get(e.nb) < s53 + A3.exitAhead && rampOut(e.nb))
    .sort((a, b) => Math.abs(at.get(a.nb) - s53) - Math.abs(at.get(b.nb) - s53))[0];
  if (!entryEdge || !exitEdge) return null;
  const entry = entryEdge.na;
  const exit = exitEdge.nb;
  const sIn = at.get(entry);
  const sOut = at.get(exit);
  const lanes = (e) => (e.nl ? e.nl[0] : 1);
  const before = chain[chain.indexOf(entryEdge) - 1];
  let n = lanes(entryEdge);
  let accel = null;
  let gain = null;
  if (before && lanes(entryEdge) > lanes(before)) {
    gain = sIn;
    const drop = chain.slice(chain.indexOf(entryEdge)).find((e) => lanes(e) <= lanes(before));
    if (drop && startOf.get(drop) - sIn < 800) {
      n = lanes(before);
      accel = [sIn, startOf.get(drop)];
      gain = null;
    }
  }
  const lw = A3.lw;
  const exitLane = lanes(exitEdge) > n ? startOf.get(exitEdge) : sOut - A3.decel;
  const decel = [Math.min(exitLane, sOut - A3.decelMin), sOut];
  const laneE = Array.from({ length: n }, (_, k) => ((n - 1) / 2) * lw - k * lw);
  const dEdgeE = (n * lw) / 2;
  const edgeAt = (q) => {
    for (const e of chain) if (q <= startOf.get(e) + e.len) return e;
    return chain[chain.length - 1];
  };
  const after = chain.find((e) => startOf.get(e) >= sOut - 1 && lanes(e) < n && e.len >= A3.dropMin);
  const dropN = after ? n - lanes(after) : 0;
  const drop = after ? [startOf.get(after) - A3.dropAhead, startOf.get(after)] : null;
  const spec = {
    drop,
    dropN,
    s0: 0,
    s1: poly.len,
    dMed: -dEdgeE - A3.median,
    laneE,
    laneW: [],
    dAux: dEdgeE + lw / 2,
    dAuxOuter: dEdgeE + A3.auxOuter,
    dEdgeE,
    dLaneSep: laneE[0] - lw / 2,
    dMedE: -dEdgeE,
    dOuterE: dEdgeE + A3.aux,
    lw,
    accel,
    gain,
    decel,
    taper: A3.taper,
    joins: [
      [sIn - 60, sIn + 15],
      [sOut - 15, sOut + 60],
    ],
    gore: [sOut, sOut + A3.gore],
    exitCall: decel[0] - A3.call,
    backTo: Math.max(sIn + 100, decel[0] - A3.back),
    indicateExit: decel[0] - A3.indicate,
    shoulderCheckExit: decel[0] - A3.shoulder,
    exits: { [names[0]]: sIn, [names[1]]: sOut },
    limitAt: (q) => {
      const e = edgeAt(q);
      return e.noLimit ? Infinity : e.limit;
    },
    levelAt: (q) => {
      const e = edgeAt(q);
      return levelAt(e, q - startOf.get(e));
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
  const frame = polyFrame(poly, 0, (q) => (drop ? (dropN * lw * closing(drop, q)) / 2 : 0));
  return { spec, frame, roles };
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
  return Object.assign(made, { next, after });
}

function markLaneEnd(M, C) {
  const { drop, dropN, chain } = C.spec;
  if (!drop) return;
  const from = drop[1] - A3.dropMark;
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

export function realAutobahn(M, T) {
  const ex = T.exits || {};
  if (!ex[A3.from] || !ex[A3.to]) return null;
  M.ab = { T, list: {} };
  const east = chainOf(M, ex[A3.from], ex[A3.to]);
  const main = carriageway(M, east, A3.from, A3.to, ex[A3.detour] ? 'detour' : null, null);
  if (!main) return null;
  M.ab.list.main = main;
  if (ex[A3.detour]) {
    const far = chainOf(M, ex[A3.from], ex[A3.detour], true);
    const detour = carriageway(M, far, A3.from, A3.detour, null, 'back');
    const west = chainOf(M, ex[A3.detour], ex[A3.to], true);
    const out = detour ? reachable(M, M.edges[detour.roles.exitRamp]) : new Set();
    const enter = (e) => out.has(e);
    const back = carriageway(M, west, A3.detour, A3.to, 'back2', null, enter);
    const back2 = carriageway(M, west, A3.detour, A3.from, null, null, enter);
    if (detour && back && back2 && far[0] === east[0]) Object.assign(M.ab.list, { detour, back, back2 });
    else main.next = null;
  }
  for (const C of Object.values(M.ab.list)) markLaneEnd(M, C);
  useAutobahn(M, 'main');
  return main.roles;
}
