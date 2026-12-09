import { Poly, hyp } from './util.js';
import { polyFrame, useCarriageway } from './carriageway.js';
import { levelAt } from './levels.js';

export const A3 = {
  from: '52',
  to: '53',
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

function chainOf(M, p52, p53) {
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
    if (along(e.na) > L + A3.margin) break;
  }
  return along(chain[chain.length - 1].nb) > L ? chain : null;
}

export function realAutobahn(M, T) {
  const p52 = T.exits && T.exits[A3.from];
  const p53 = T.exits && T.exits[A3.to];
  if (!p52 || !p53) return null;
  const chain = chainOf(M, p52, p53);
  if (!chain) return null;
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
  const s52 = poly.project(p52[0], p52[1]).s;
  const s53 = poly.project(p53[0], p53[1]).s;
  const rampIn = (n) => n.arms.find((a) => a.e.kind === 'ramp' && a.e.nb === n);
  const rampOut = (n) => n.arms.find((a) => a.e.kind === 'ramp' && a.e.na === n);
  const entryEdge = chain.find((e) => at.get(e.na) >= s52 - A3.entryBack && rampIn(e.na));
  const exitEdge = chain
    .filter((e) => at.get(e.nb) < s53 + A3.exitAhead && rampOut(e.nb))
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
  if (before && lanes(entryEdge) === lanes(before) + 1) {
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
  const spec = {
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
    exits: { [A3.from]: sIn, [A3.to]: sOut },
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
  useCarriageway(spec, polyFrame(poly, 0));
  return {
    abEntry: entry.id,
    abEntryRamp: rampIn(entry).e.id,
    abExit: exit.id,
    exitRamp: rampOut(exit).e.id,
  };
}
