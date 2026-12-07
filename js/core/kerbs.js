import { Poly, bezQ, lineX } from './util.js';

export const KERB = { high: 0.13, drive: 0.04, ped: 0.03, zebra: 0.03, bike: 0, ramp: 0.5 };
export const DRIVE = { w: 3.2, depth: 8 };
const CROSS_HALF = { ped: 1.5, zebra: 2, bike: 2 };
const EXERCISE_CLEAR = 15;

function addLowered(e, s0, s1, side, kind) {
  e.lowered.push({ s0, s1, side, kind, h: KERB[kind] });
}

function exerciseZones(M, sites) {
  const zones = new Map();
  const keep = (e, n) => {
    if (!e) return;
    const list = zones.get(e) || [];
    if (e.na === n) list.push([0, e.trimA + EXERCISE_CLEAR]);
    if (e.nb === n) list.push([e.len - e.trimB - EXERCISE_CLEAR, e.len]);
    zones.set(e, list);
  };
  for (const q of sites) {
    const n = M.nodes[q.node];
    for (const id of [q.B, q.S]) keep(M.edges[id], n);
  }
  return zones;
}

const inZones = (zones, e, s0, s1) => (zones.get(e) || []).some(([a, b]) => s1 > a && s0 < b);

function crossingRamps(M, zones) {
  for (const e of M.edgeList) {
    if (!e.sw || e.zebra == null || inZones(zones, e, e.zebra - 2, e.zebra + 2)) continue;
    for (const side of [1, -1]) addLowered(e, e.zebra - CROSS_HALF.zebra, e.zebra + CROSS_HALF.zebra, side, 'zebra');
  }
  for (const n of M.nodeList) {
    if (n.arms.length < 3 || n.type === 'portal' || n.type === 'deadend' || n.type === 'rampend') continue;
    for (const a of n.arms) {
      const e = a.e;
      if (!e.sw || e.kind === 'land' || e.kind === 'ramp') continue;
      const s = a.end === 0 ? e.trimA + 4 : e.len - e.trimB - 4;
      const kind = e.bike || e.bikeStreet ? 'bike' : 'ped';
      const half = CROSS_HALF[kind];
      if (s - half < e.trimA || s + half > e.len - e.trimB || inZones(zones, e, s - half, s + half)) continue;
      for (const side of [1, -1]) addLowered(e, s - half, s + half, side, kind);
    }
  }
}

function driveFree(M, e, s, side) {
  const half = DRIVE.w / 2;
  const K = M.kerbPlan;
  if (!K || !e.sw || e.kind === 'land' || e.kind === 'ramp' || e.vb) return false;
  if (s - half < e.trimA + 2 || s + half > e.len - e.trimB - 2) return false;
  if (!loweredFree(e, s, side, half + 2 * KERB.ramp)) return false;
  if (inZones(K.zones, e, s - half, s + half)) return false;
  const b = e.bay;
  if (b && s > b.s0 - 6 && s < b.s1 + 6 && (side === b.side || M.role.park === e.id)) return false;
  if (e.bus && Math.abs(s - e.bus.s) < 24) return false;
  if (e.zebra != null && Math.abs(s - e.zebra) < 10) return false;
  if (e.rail != null && Math.abs(s - e.rail) < 14) return false;
  if (e.isl && e.isl.some(([a, c]) => s > a - 4 && s < c + 4)) return false;
  const st = K.start;
  if (st && st.edge === e.id && side > 0 && s > st.s - 20 && s < st.s + 25) return false;
  return true;
}

function drivePoint(e, s, side) {
  const p = e.poly.at(s);
  return {
    x: p.x - p.dz * side * e.hw,
    z: p.z + p.dx * side * e.hw,
    h: Math.atan2(p.dx * side, -p.dz * side),
  };
}

export function addDrive(M, e, s, side) {
  const had = e.drives.find((d) => d.side === side && Math.abs(d.s - s) < 0.01);
  if (had) return had;
  if (!driveFree(M, e, s, side)) return null;
  addLowered(e, s - DRIVE.w / 2, s + DRIVE.w / 2, side, 'drive');
  e.lowered.sort((a, b) => a.s0 - b.s0);
  const d = {
    id: e.id + ':' + side + ':' + Math.round(s * 10),
    e: e.id,
    s,
    side,
    w: DRIVE.w,
    ...drivePoint(e, s, side),
  };
  e.drives.push(d);
  e.drives.sort((a, b) => a.s - b.s);
  M.drives.push(d);
  return d;
}

export function planKerbs(M, sites, start) {
  M.drives = [];
  for (const e of M.edgeList) {
    e.lowered = [];
    e.drives = [];
  }
  const zones = exerciseZones(M, sites || []);
  M.kerbPlan = { zones, start: start ? { edge: start.edge, s: start.s } : null };
  crossingRamps(M, zones);
  for (const e of M.edgeList) e.lowered.sort((a, b) => a.s0 - b.s0);
  return M;
}

export function kerbAt(e, s, side) {
  for (const k of e.lowered || []) if (k.side === side && s >= k.s0 && s <= k.s1) return k;
  return { kind: 'high', h: KERB.high, s0: s, s1: s, side };
}

export function kerbFlare(e, s, side) {
  for (const k of e.lowered || []) {
    if (k.side !== side || s < k.s0 - KERB.ramp || s > k.s1 + KERB.ramp) continue;
    const out = Math.max(k.s0 - s, s - k.s1, 0) / KERB.ramp;
    return { kind: k.kind, h: k.h + (KERB.high - k.h) * out, piece: k };
  }
  return { kind: 'high', h: KERB.high, piece: null };
}

export function loweredFree(e, s, side, margin) {
  const m = margin == null ? 0 : margin;
  return !(e.lowered || []).some((k) => (side == null || k.side === side) && s > k.s0 - m && s < k.s1 + m);
}

export function driveAt(e, s, side, margin) {
  const m = margin == null ? 0 : margin;
  return (e.drives || []).find((d) => d.side === side && Math.abs(s - d.s) < d.w / 2 + m) || null;
}

export function driveDepth(loc) {
  return loc && driveAt(loc.e, loc.s, loc.d >= 0 ? 1 : -1, 1) ? DRIVE.depth : 0;
}

export function drivesAhead(e, idx, sFrom, dist) {
  const sg = idx === 0 ? 1 : -1;
  const out = [];
  for (const d of e.drives || []) {
    const ahead = (d.s - sFrom) * sg;
    if (ahead <= 0 || ahead > dist) continue;
    out.push({ drive: d, ahead, turn: d.side * sg > 0 ? 'right' : 'left' });
  }
  return out.sort((a, b) => a.ahead - b.ahead);
}

export function armKerb(a, w, side) {
  const e = a.e;
  const p = e.poly.at(a.end === 0 ? e.trimA : e.len - e.trimB);
  const sg = a.end === 0 ? 1 : -1;
  const d = { x: p.dx * sg, z: p.dz * sg };
  return { x: p.x - d.z * w * side, z: p.z + d.x * w * side, d };
}

export function cornerCurve(a, b, wa, wb, steps) {
  const R = armKerb(a, wa, 1);
  const L = armKerb(b, wb, -1);
  const X = lineX(R, R.d, L, L.d);
  const ok =
    X && Math.abs(R.d.x * L.d.z - R.d.z * L.d.x) > 0.2 && Math.abs(X.t + a.trim) < 40 && Math.abs(X.u + b.trim) < 40;
  return bezQ(R, ok ? X : { x: (R.x + L.x) / 2, z: (R.z + L.z) / 2 }, L, steps);
}

export function cornerKerbs(n) {
  if (n.kerbs) return n.kerbs;
  const out = [];
  const K = n.arms.length;
  if (n.type !== 'roundabout' && K >= 2)
    for (let i = 0; i < K; i++) {
      const a = n.arms[i];
      const b = n.arms[(i + 1) % K];
      if (!a.e.sw && !b.e.sw) continue;
      if (K === 2 && Math.abs(a.d.x * b.d.x + a.d.z * b.d.z) > 0.95) continue;
      if (K > 2 && a.d.x * b.d.x + a.d.z * b.d.z > 0.9) continue;
      if (K > 2 && (((b.ang - a.ang) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) > 1.2 * Math.PI) continue;
      const poly = new Poly(cornerCurve(a, b, a.e.hw, b.e.hw, 16));
      const out1 = -Math.sign(poly.project(n.x, n.z).d) || 1;
      out.push({ a: a.e, b: b.e, poly, out: out1 });
    }
  n.kerbs = out;
  return out;
}
