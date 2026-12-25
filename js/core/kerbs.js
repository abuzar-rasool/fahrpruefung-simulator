import { Poly, bezC, bezQ, clamp, hyp, lineX, wrapPi, addAll } from './util.js';
import { realTown } from './map.js';

export const KERB = { high: 0.13, drive: 0.04, ped: 0.03, zebra: 0.03, bike: 0, ramp: 0.5 };
const DRIVE = { w: 3.2, depth: 8 };
const CROSS_HALF = { ped: 1.5, zebra: 2, bike: 2 };
const EXERCISE_CLEAR = 15;
export const DESIGN_CAR = { wheelbase: 2.63, track: 0.8, turn: 3.9 };
export const CORNER_FIT = { pull: 2, bulge: 0.75, room: 0.2, slack: 0.03, ease: 0.02, short: 0.06, run: 8, reach: 3 };
const NO_FIT = { ea: 0, eb: 0, push: 0, away: null };
const ARM_FIT = new WeakMap();
const FIT_STEPS = (() => {
  const out = [];
  for (const ea of [0, 0.5, 1, 1.5, 2])
    for (const eb of [0, 0.5, 1, 1.5, 2])
      for (const push of [0, 0.1, 0.2, 0.3, 0.5, 0.75]) if (ea || eb || push) out.push({ ea, eb, push });
  return out.sort((a, b) => a.ea + a.eb + 4 * a.push - (b.ea + b.eb + 4 * b.push));
})();
const SWEEP = { before: 5, after: 6, ds: 0.1, every: 0.25, look: 0.5, head: 2, side: 1, slice: 14 };

function addLowered(e, s0, s1, side, kind) {
  e.lowered.push({ s0, s1, side, kind, h: KERB[kind] });
}

function addCrossing(e, s0, s1, side, kind) {
  const gap = 2 * KERB.ramp;
  const near =
    e.na.real && e.lowered.find((k) => k.side === side && k.kind === kind && s0 < k.s1 + gap && s1 > k.s0 - gap);
  if (!near) return addLowered(e, s0, s1, side, kind);
  near.s0 = Math.min(near.s0, s0);
  near.s1 = Math.max(near.s1, s1);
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
      for (const side of [1, -1]) addCrossing(e, s - half, s + half, side, kind);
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

export function armKerb(a, w, side, ext = 0) {
  const e = a.e;
  const p = e.poly.at(a.end === 0 ? e.trimA + ext : e.len - e.trimB - ext);
  const sg = a.end === 0 ? 1 : -1;
  const d = { x: p.dx * sg, z: p.dz * sg };
  return { x: p.x - d.z * w * side, z: p.z + d.x * w * side, d };
}

export function cornerCurve(a, b, wa, wb, steps, fit = ARM_FIT.get(a) || NO_FIT) {
  const R = armKerb(a, wa, 1, fit.ea);
  const L = armKerb(b, wb, -1, fit.eb);
  const X = lineX(R, R.d, L, L.d);
  const ok =
    X &&
    Math.abs(R.d.x * L.d.z - R.d.z * L.d.x) > 0.2 &&
    Math.abs(X.t + a.trim + fit.ea) < 40 &&
    Math.abs(X.u + b.trim + fit.eb) < 40;
  if (!ok && !fit.push && Math.abs(wa - wb) > 0.25) {
    const k = hyp(L.x - R.x, L.z - R.z) * 0.42;
    return bezC(R, { x: R.x - R.d.x * k, z: R.z - R.d.z * k }, { x: L.x - L.d.x * k, z: L.z - L.d.z * k }, L, steps);
  }
  const C = ok ? X : { x: (R.x + L.x) / 2, z: (R.z + L.z) / 2 };
  const P = fit.push ? { x: C.x + fit.away.x * fit.push * 2, z: C.z + fit.away.z * fit.push * 2 } : C;
  return bezQ(R, P, L, steps);
}

function armSide(arm, plus) {
  return (arm.end === 0) === plus ? 1 : -1;
}

function laneRoom(e) {
  let room = Infinity;
  for (const ln of e.lane || []) {
    if (!ln) continue;
    const q = ln.at(ln.len / 2);
    room = Math.min(room, e.hw - e.poly.project(q.x, q.z).dist - DESIGN_CAR.track);
  }
  return room;
}

function wheelsAt(x, z, h, out) {
  const c = Math.cos(h);
  const s = Math.sin(h);
  for (const lon of [0, DESIGN_CAR.wheelbase])
    for (const sd of [1, -1])
      out.push({ x: x + c * lon - s * sd * DESIGN_CAR.track, z: z + s * lon + c * sd * DESIGN_CAR.track });
}

function sweepLine(c, out) {
  const li = c.appr || c.in.lane[c.inIdx];
  const lo = c.out.lane[c.outIdx];
  const pts = [];
  for (let s = Math.max(0, li.len - SWEEP.before); s < li.len; s += 0.5) pts.push(li.at(s));
  addAll(pts, c.poly.p);
  for (let s = 0.5; s <= Math.min(lo.len, SWEEP.after); s += 0.5) pts.push(lo.at(s));
  const ref = new Poly(pts.map((q) => ({ x: q.x, z: q.z })));
  for (let s = 0; s <= ref.len; s += SWEEP.every) {
    const q = ref.at(s);
    wheelsAt(q.x, q.z, Math.atan2(q.dz, q.dx), out);
  }
  const start = ref.at(0);
  let x = start.x;
  let z = start.z;
  let h = Math.atan2(start.dz, start.dx);
  let next = 0;
  for (let t = 0; t <= ref.len; t += SWEEP.ds) {
    const pr = ref.project(x, z);
    const q = ref.at(pr.s);
    const bend = ref.turn(pr.s - SWEEP.look, pr.s + SWEEP.look) / (2 * SWEEP.look);
    const side = (x - q.x) * -q.dz + (z - q.z) * q.dx;
    const k = clamp(
      bend + SWEEP.head * wrapPi(Math.atan2(q.dz, q.dx) - h) - SWEEP.side * side,
      -1 / DESIGN_CAR.turn,
      1 / DESIGN_CAR.turn,
    );
    if (t >= next) {
      wheelsAt(x, z, h, out);
      next += SWEEP.every;
    }
    h += k * SWEEP.ds;
    x += Math.cos(h) * SWEEP.ds;
    z += Math.sin(h) * SWEEP.ds;
  }
}

function armWindow(arm) {
  const e = arm.e;
  const at = arm.end === 0 ? e.trimA : e.len - e.trimB;
  const s0 = arm.end === 0 ? at : Math.max(0, at - SWEEP.slice);
  const s1 = arm.end === 0 ? Math.min(e.len, at + SWEEP.slice) : at;
  return { e, arm, poly: e.poly.slice(s0, s1), flip: arm.end !== 0 };
}

function onArms(wins, w) {
  return wins.map((win) => {
    const pr = win.poly.project(w.x, w.z);
    const into = win.flip ? win.poly.len - pr.s : pr.s;
    const inside = pr.s > 1e-3 && pr.s < win.poly.len - 1e-3;
    return { into: inside ? into : -1, side: pr.d >= 0 ? 1 : -1, dist: pr.dist };
  });
}

function sweptWheels(n) {
  const raw = [];
  for (const c of n.conns || []) if (!c.bike) sweepLine(c, raw);
  const wins = n.arms.map(armWindow);
  return raw.map((w) => {
    const arms = onArms(wins, w);
    const road = arms.some((r, k) => r.into >= 0 && r.dist <= wins[k].e.hw);
    return { x: w.x, z: w.z, arms, road };
  });
}

const OVER = { wheel: null };
function cornerOverlap(n, i, fit, wheels, stop) {
  const K = n.arms.length;
  const a = n.arms[i];
  const j = (i + 1) % K;
  const b = n.arms[j];
  const poly = new Poly(cornerCurve(a, b, a.e.hw, b.e.hw, 16, fit));
  const out = -Math.sign(poly.project(n.x, n.z).d) || 1;
  const sides = [
    [i, a, armSide(a, true), fit.ea],
    [j, b, armSide(b, false), fit.eb],
  ];
  let most = -Infinity;
  for (const w of wheels) {
    if (w.road && !n.real) continue;
    let o = -Infinity;
    const pr = poly.project(w.x, w.z);
    if (pr.s >= 0.05 && pr.s <= poly.len - 0.05 && pr.dist <= CORNER_FIT.reach) o = pr.d * out;
    for (const [k, arm, side, ext] of sides) {
      const r = w.arms[k];
      if (!arm.e.sw || r.into < ext || r.into > ext + CORNER_FIT.run || r.side !== side) continue;
      if (r.dist <= arm.e.hw + arm.e.sw + CORNER_FIT.reach) o = Math.max(o, r.dist - arm.e.hw);
    }
    if (o > most) {
      most = o;
      if (most > stop) {
        OVER.wheel = w;
        return most;
      }
    }
  }
  return most;
}

function outward(n, a, b) {
  const R = armKerb(a, a.e.hw, 1);
  const L = armKerb(b, b.e.hw, -1);
  const cl = hyp(L.x - R.x, L.z - R.z) || 1;
  const nx = -(L.z - R.z) / cl;
  const nz = (L.x - R.x) / cl;
  const poly = new Poly(cornerCurve(a, b, a.e.hw, b.e.hw, 16));
  const out = -Math.sign(poly.project(n.x, n.z).d) || 1;
  const q = poly.at(poly.len / 2);
  const sg = Math.sign(poly.project(q.x + nx * 0.5, q.z + nz * 0.5).d * out) || 1;
  const mx = (R.x + L.x) / 2 - n.x;
  const mz = (R.z + L.z) / 2 - n.z;
  const ml = hyp(mx, mz) || 1;
  return [
    { x: nx * sg, z: nz * sg },
    { x: mx / ml, z: mz / ml },
  ];
}

export function hasCorner(n, i) {
  const K = n.arms.length;
  const a = n.arms[i];
  const b = n.arms[(i + 1) % K];
  const dot = a.d.x * b.d.x + a.d.z * b.d.z;
  if (!a.e.sw && !b.e.sw) return false;
  if (K === 2) return Math.abs(dot) <= 0.95 || Math.abs(a.e.hw - b.e.hw) > 0.25;
  if (dot > 0.9) return false;
  return (((b.ang - a.ang) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) <= 1.2 * Math.PI;
}

function hullOf(pts) {
  const p = pts.slice().sort((u, v) => u.x - v.x || u.z - v.z);
  const cr = (o, u, v) => (u.x - o.x) * (v.z - o.z) - (u.z - o.z) * (v.x - o.x);
  const lo = [];
  for (const q of p) {
    while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  const up = [];
  for (const q of p.slice().reverse()) {
    while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function hullDist(h, w) {
  if (h.length < 3) return Math.min(...h.map((q) => hyp(q.x - w.x, q.z - w.z)));
  let inside = true;
  let d = Infinity;
  for (let k = 0; k < h.length; k++) {
    const a = h[k];
    const b = h[(k + 1) % h.length];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    if (ex * (w.z - a.z) - ez * (w.x - a.x) < 0) inside = false;
    const t = clamp(((w.x - a.x) * ex + (w.z - a.z) * ez) / (ex * ex + ez * ez || 1), 0, 1);
    d = Math.min(d, hyp(w.x - a.x - ex * t, w.z - a.z - ez * t));
  }
  return inside ? 0 : d;
}
function cornerWheels(n, i, tries, wheels) {
  const K = n.arms.length;
  const a = n.arms[i];
  const b = n.arms[(i + 1) % K];
  const pts = [];
  for (const f of [NO_FIT, ...tries]) addAll(pts, cornerCurve(a, b, a.e.hw, b.e.hw, 16, f));
  const h = hullOf(pts);
  const sides = [
    [i, a, armSide(a, true)],
    [(i + 1) % K, b, armSide(b, false)],
  ];
  const window = (w) =>
    sides.some(([k, arm, side]) => {
      const r = w.arms[k];
      return (
        !!arm.e.sw &&
        r.into >= 0 &&
        r.into <= CORNER_FIT.pull + CORNER_FIT.run &&
        r.side === side &&
        r.dist <= arm.e.hw + arm.e.sw + CORNER_FIT.reach
      );
    });
  return wheels.filter((w) => window(w) || hullDist(h, w) <= CORNER_FIT.reach + 0.01);
}

const FITS = new WeakMap();
const PRE = { table: null, hits: 0, misses: 0 };
export const FIT_TABLE = PRE;
export function useFitTable(table) {
  PRE.table = table && table.v === FIT_VERSION ? table : null;
  PRE.hits = 0;
  PRE.misses = 0;
}
const FIT_VERSION = (() => {
  const s = JSON.stringify([CORNER_FIT, DESIGN_CAR, SWEEP, FIT_STEPS.length]);
  return hashMix(2166136261, s).toString(36);
})();
const ZERO = 48;
export function hashFixed(h, v) {
  const scaled = Math.abs(v) * 1e4;
  if (!(scaled < 1e12) || Math.abs((scaled % 1) - 0.5) < 1e-3) return hashMix(h, v.toFixed(4));
  const n = Math.round(scaled);
  const whole = Math.floor(n / 1e4);
  const part = n - whole * 1e4;
  let out = v < 0 ? hashMix(h, '-') : h;
  let unit = 1;
  while (unit * 10 <= whole) unit *= 10;
  for (; unit >= 1; unit /= 10) out = Math.imul(out ^ (ZERO + (Math.floor(whole / unit) % 10)), 16777619);
  out = Math.imul(out ^ 46, 16777619);
  for (unit = 1000; unit >= 1; unit /= 10) out = Math.imul(out ^ (ZERO + (Math.floor(part / unit) % 10)), 16777619);
  return out >>> 0;
}
export function hashMix(h, s) {
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function polyKey(h, poly) {
  if (!poly) return hashMix(h, '-');
  let out = h;
  for (const q of poly.p) out = hashMix(hashFixed(hashMix(hashFixed(out, q.x), ','), q.z), ';');
  return out;
}
const KEY_REACH = 25;
const keyOf = (list) => list.map((v) => (typeof v === 'number' ? v.toFixed(4) : String(v))).join('|');
export function fitKey(n) {
  let h = hashMix(2166136261, keyOf([n.type, !!n.real, n.x, n.z, n.arms.length, (n.conns || []).length]));
  for (const a of n.arms) {
    const e = a.e;
    const at = a.end === 0 ? e.trimA : e.len - e.trimB;
    h = hashMix(h, keyOf([e.id, a.end, e.hw, e.sw, a.end === 0 ? e.trimA : e.trimB, a.d.x, a.d.z, a.ang, laneRoom(e)]));
    h = polyKey(h, e.poly.slice(Math.max(0, at - KEY_REACH), Math.min(e.len, at + KEY_REACH)));
    for (const ln of e.lane || []) {
      if (!ln) continue;
      const head =
        hyp(ln.p[0].x - n.x, ln.p[0].z - n.z) < hyp(ln.p[ln.p.length - 1].x - n.x, ln.p[ln.p.length - 1].z - n.z);
      h = polyKey(
        h,
        head ? ln.slice(0, Math.min(ln.len, KEY_REACH)) : ln.slice(Math.max(0, ln.len - KEY_REACH), ln.len),
      );
    }
  }
  for (const c of n.conns || []) {
    h = hashMix(h, keyOf([c.bike ? 1 : 0, c.inIdx, c.outIdx, c.in && c.in.id, c.out && c.out.id]));
    h = polyKey(h, c.poly);
    if (c.appr) h = polyKey(h, c.appr);
  }
  return h.toString(36);
}
export function fitCode(n) {
  const fits = cornerFits(n);
  const out = [];
  fits.forEach((f, i) => {
    if (f === NO_FIT) return;
    const step = FIT_STEPS.findIndex((q) => q.ea === f.ea && q.eb === f.eb && q.push === f.push);
    const a = n.arms[i];
    ARM_FIT.delete(a);
    const ways = outward(n, a, n.arms[(i + 1) % n.arms.length]);
    ARM_FIT.set(a, f);
    const way = ways.findIndex((w) => w.x === f.away.x && w.z === f.away.z);
    out.push(i, step, way);
  });
  return out;
}
export function fitTable(nodes) {
  const fits = {};
  for (const n of nodes) {
    if (!n.real || !n.arms || n.arms.length < 2) continue;
    fits[n.id] = [fitKey(n), ...fitCode(n)];
  }
  return { v: FIT_VERSION, fits };
}
function fitsFromTable(n) {
  const row = PRE.table && n.real ? PRE.table.fits[n.id] : null;
  if (!row || row[0] !== fitKey(n)) {
    if (PRE.table && n.real && n.arms.length >= 2) PRE.misses++;
    return null;
  }
  PRE.hits++;
  const K = n.arms.length;
  const fits = n.arms.map(() => NO_FIT);
  for (let k = 1; k + 2 < row.length; k += 3) {
    const i = row[k];
    const a = n.arms[i];
    const fit = { ...FIT_STEPS[row[k + 1]], away: outward(n, a, n.arms[(i + 1) % K])[row[k + 2]] };
    fits[i] = fit;
    ARM_FIT.set(a, fit);
  }
  return fits;
}
export function applyArmFits(arms, fits) {
  arms.forEach((arm, i) => ARM_FIT.set(arm, fits[i]));
}

export function cornerFits(n) {
  if (n.fits) return n.fits;
  let fits = FITS.get(n);
  if (fits) return fits;
  fits = fitsFromTable(n);
  if (fits) {
    FITS.set(n, fits);
    return fits;
  }
  fits = n.arms.map(() => NO_FIT);
  FITS.set(n, fits);
  const K = n.arms.length;
  if (n.type === 'roundabout' || K < 2 || !n.conns) return fits;
  let wheels = null;
  for (let i = 0; i < K; i++) {
    const a = n.arms[i];
    const b = n.arms[(i + 1) % K];
    if (!a.e.sw && !b.e.sw) continue;
    if (K === 2 && Math.abs(a.d.x * b.d.x + a.d.z * b.d.z) > 0.95) continue;
    wheels = wheels || sweptWheels(n);
    const need = -Math.min(CORNER_FIT.room, laneRoom(a.e), laneRoom(b.e)) + CORNER_FIT.ease;
    const ways = outward(n, a, b);
    const tries = FIT_STEPS.filter((step) => (!step.ea || a.e.sw) && (!step.eb || b.e.sw)).flatMap((step) =>
      ways.filter((_, k) => k === 0 || step.push).map((away) => ({ ...step, away })),
    );
    const near = cornerWheels(n, i, tries, wheels);
    OVER.wheel = null;
    const holds = (f, goal) => {
      if (OVER.wheel && cornerOverlap(n, i, f, [OVER.wheel], goal) > goal) return false;
      return cornerOverlap(n, i, f, near, goal) <= goal;
    };
    if (holds(NO_FIT, need + CORNER_FIT.slack)) continue;
    const meets = (goal) => tries.find((f) => holds(f, goal));
    const fit = meets(need) || meets(need + CORNER_FIT.short);
    if (fit) {
      fits[i] = fit;
      ARM_FIT.set(a, fit);
    }
  }
  return fits;
}

export function junctionOutline(n, fits = cornerFits(n)) {
  return n.arms.map((a, i) => {
    const b = n.arms[(i + 1) % n.arms.length];
    const { x, z } = armKerb(a, a.e.hw, -1);
    return [{ x, z }, ...cornerCurve(a, b, a.e.hw, b.e.hw, 8, fits[i])];
  });
}

export function mouthExt(e, end, side) {
  const n = end === 0 ? e.na : e.nb;
  if (!n || !n.arms || !e.sw) return 0;
  const K = n.arms.length;
  const i = n.arms.findIndex((a) => a.e === e && a.end === end);
  if (i < 0) return 0;
  const fits = cornerFits(n);
  const a = n.arms[i];
  if (armSide(a, true) === side) return fits[i].ea;
  return fits[(i + K - 1) % K].eb;
}

export function cornerKerbs(n) {
  if (n.kerbs) return n.kerbs;
  cornerFits(n);
  const out = [];
  const K = n.arms.length;
  if (n.type !== 'roundabout' && K >= 2)
    for (let i = 0; i < K; i++) {
      const a = n.arms[i];
      const b = n.arms[(i + 1) % K];
      if (!hasCorner(n, i)) continue;
      const poly = new Poly(cornerCurve(a, b, a.e.hw, b.e.hw, 16));
      const out1 = -Math.sign(poly.project(n.x, n.z).d) || 1;
      out.push({ a: a.e, b: b.e, poly, out: out1 });
    }
  n.kerbs = out;
  return out;
}

const YARDS = new WeakMap();
function yardOf(site) {
  let y = YARDS.get(site);
  if (y) return y;
  const pts = site.apron.flat();
  y = {
    polys: site.apron,
    x0: Math.min(...pts.map((q) => q[0])),
    x1: Math.max(...pts.map((q) => q[0])),
    z0: Math.min(...pts.map((q) => q[1])),
    z1: Math.max(...pts.map((q) => q[1])),
  };
  YARDS.set(site, y);
  return y;
}

function inPolygon(pg, x, z) {
  let inside = false;
  for (let i = 0, j = pg.length - 1; i < pg.length; j = i++) {
    const [xi, zi] = pg[i];
    const [xj, zj] = pg[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function onYard(x, z) {
  const town = realTown();
  const site = town && town.site;
  if (!site || !site.apron || !site.apron.length) return false;
  const y = yardOf(site);
  if (x < y.x0 || x > y.x1 || z < y.z0 || z > y.z1) return false;
  return y.polys.some((pg) => inPolygon(pg, x, z));
}
