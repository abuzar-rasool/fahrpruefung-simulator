import { Poly, TAU, bezQ } from '../core/util.js';
import { RB as STANDARD_RING } from '../core/map.js';
import { KERB, armKerb, cornerCurve, cornerFits, mouthExt } from '../core/kerbs.js';

export class GeomBatch {
  constructor(wear = null) {
    this.wear = wear;
    this.height = null;
    this.pos = [];
    this.uv = [];
    this.idx = [];
    this.n = 0;
  }
  v(x, y, z, u, w) {
    this.pos.push(x, this.height ? y + this.height(x, z) : y, z);
    this.uv.push(u || 0, w || 0);
    return this.n++;
  }
  quad(a, b, c, d) {
    this.idx.push(a, b, c, a, c, d);
  }
}

export function ribbon(b, poly, oL, oR, y) {
  const A = poly.offset(oL).p;
  const B = poly.offset(oR).p;
  const n = Math.min(A.length, B.length);
  let pa = -1;
  let pb = -1;
  for (let i = 0; i < n; i++) {
    const a = b.v(A[i].x, y, A[i].z);
    const c = b.v(B[i].x, y, B[i].z);
    if (i) b.quad(pa, pb, c, a);
    pa = a;
    pb = c;
  }
}
export const wideOf = (e) => (e.nl ? Math.max(...e.nl) : 1);
export function laneDividers(B, e, core) {
  if (!e.nl) return;
  const wide = wideOf(e);
  const at = (o) => dashes(B.white, core, o, 0.12, 0.02, 3, 6, 1, core.len - 1);
  if (e.oneway) {
    for (let k = 1; k < e.nl[0]; k++) at((-wide * e.lw) / 2 + k * e.lw);
    return;
  }
  for (const [idx, sg] of [
    [0, 1],
    [1, -1],
  ])
    for (let k = 1; k < e.nl[idx]; k++) at(sg * (e.cs / 2 + e.band - k * e.lw));
}
export function roadWithWear(batch, edge) {
  const core = edge.core;
  const center = edge.band ? edge.cs / 2 + edge.band - edge.lw / 2 : (edge.cs + edge.lw) / 2;
  const left = core.offset(-edge.hw).p;
  const right = core.offset(edge.hw).p;
  if (left.length !== core.p.length || right.length !== core.p.length) {
    ribbon(batch, core, -edge.hw, edge.hw, 0);
    return;
  }
  const profile = [
    [-edge.hw, 1],
    [edge.hw, 1],
  ];
  for (const lane of [-center, center]) {
    for (const track of [lane - 0.76, lane + 0.76]) {
      profile.push([track - 0.56, 1], [track, 0.74], [track + 0.56, 1]);
    }
  }
  profile.sort((a, b) => a[0] - b[0]);
  const stations = new Set(core.cum);
  for (let d = 2.5; d < core.len; d += 12) stations.add(d);
  const width = profile.length;
  let row = 0;
  for (const d of [...stations].sort((a, b) => a - b)) {
    const i = core.seg(d);
    const t = (d - core.cum[i]) / (core.cum[i + 1] - core.cum[i]);
    const lx = left[i].x + (left[i + 1].x - left[i].x) * t;
    const lz = left[i].z + (left[i + 1].z - left[i].z) * t;
    const rx = right[i].x + (right[i + 1].x - right[i].x) * t;
    const rz = right[i].z + (right[i + 1].z - right[i].z) * t;
    const fade = Math.min(1, d / 5, (core.len - d) / 5);
    for (const [col, [offset, tint]] of profile.entries()) {
      const w = (offset + edge.hw) / (2 * edge.hw);
      const x = lx + (rx - lx) * w;
      const z = lz + (rz - lz) * w;
      const v = batch.v(x, 0, z);
      batch.wear[v] = 1 - (1 - tint) * fade * (0.75 + 0.25 * Math.sin(x / 14 + z / 23));
      if (row && col) batch.quad(v - width - 1, v - width, v, v - 1);
    }
    row++;
  }
}
export function dashes(b, poly, off, w, y, on, gap, s0, s1) {
  for (let s = s0 == null ? 0 : s0; s < (s1 == null ? poly.len : s1) - 0.5; s += on + gap)
    ribbon(b, poly.slice(s, Math.min(s + on, poly.len)), off - w / 2, off + w / 2, y);
}
export function wallStrip(b, poly, off, y0, y1) {
  const A = poly.offset(off).p;
  let pa = -1;
  let pb = -1;
  for (let i = 0; i < A.length; i++) {
    const a = b.v(A[i].x, y0, A[i].z);
    const c = b.v(A[i].x, y1, A[i].z);
    if (i) b.quad(pa, pb, c, a);
    pa = a;
    pb = c;
  }
}
export function slopeRibbon(b, poly, oL, oR, yL, yR) {
  const A = poly.offset(oL).p;
  const C = poly.offset(oR).p;
  const n = Math.min(A.length, C.length, poly.p.length);
  let pa = -1;
  let pb = -1;
  for (let i = 0; i < n; i++) {
    const t = poly.len ? poly.cum[i] / poly.len : 0;
    const a = b.v(A[i].x, yL(t), A[i].z);
    const c = b.v(C[i].x, yR(t), C[i].z);
    if (i) b.quad(pa, pb, c, a);
    pa = a;
    pb = c;
  }
}
export function slopeWall(b, poly, off, top) {
  const A = poly.offset(off).p;
  const n = Math.min(A.length, poly.p.length);
  let pa = -1;
  let pb = -1;
  for (let i = 0; i < n; i++) {
    const t = poly.len ? poly.cum[i] / poly.len : 0;
    const a = b.v(A[i].x, 0, A[i].z);
    const c = b.v(A[i].x, top(t), A[i].z);
    if (i) b.quad(pa, pb, c, a);
    pa = a;
    pb = c;
  }
}
export const KERB_TOP = 0.135;
export const WALK_Y = 0.13;
export const KERB_W = 0.18;
export const SLOPE_W = 0.8;
export function kerbPieces(e, side, len) {
  const out = [];
  let at = 0;
  for (const k of e.lowered || []) {
    if (k.side !== side) continue;
    const s0 = Math.max(at + KERB.ramp, k.s0 - e.trimA);
    const s1 = Math.min(len - KERB.ramp, k.s1 - e.trimA);
    if (s1 <= s0) continue;
    if (s0 - KERB.ramp > at) out.push({ s0: at, s1: s0 - KERB.ramp, y0: KERB_TOP, y1: KERB_TOP });
    out.push({ s0: s0 - KERB.ramp, s1: s0, y0: KERB_TOP, y1: k.h + 0.005, kind: k.kind });
    out.push({ s0, s1, y0: k.h + 0.005, y1: k.h + 0.005, kind: k.kind });
    out.push({ s0: s1, s1: s1 + KERB.ramp, y0: k.h + 0.005, y1: KERB_TOP, kind: k.kind });
    at = s1 + KERB.ramp;
  }
  if (at < len) out.push({ s0: at, s1: len, y0: KERB_TOP, y1: KERB_TOP });
  return out;
}
export function kerbPiece(B, sl, q, side, hw, lo, hi, bare) {
  const o = (d) => side * (hw + d);
  if (!q.kind) {
    if (!bare) wallStrip(B.kerbV, sl, side * hw, 0, KERB_TOP);
    ribbon(B.walk, sl, lo, hi, WALK_Y);
    if (!bare) ribbon(B.kerb, sl, side > 0 ? hw : -hw - KERB_W, side > 0 ? hw + KERB_W : -hw, KERB_TOP);
    return;
  }
  const y = (t) => q.y0 + (q.y1 - q.y0) * t;
  slopeWall(B.kerbV, sl, side * hw, y);
  if (side > 0) slopeRibbon(B.kerb, sl, o(0), o(KERB_W), y, y);
  else slopeRibbon(B.kerb, sl, o(KERB_W), o(0), y, y);
  const band = q.kind === 'drive' ? B.bay : B.walk;
  if (side > 0) slopeRibbon(band, sl, o(KERB_W), o(KERB_W + SLOPE_W), y, () => WALK_Y);
  else slopeRibbon(band, sl, o(KERB_W + SLOPE_W), o(KERB_W), () => WALK_Y, y);
  if (side > 0) ribbon(B.walk, sl, o(KERB_W + SLOPE_W), hi, WALK_Y);
  else ribbon(B.walk, sl, lo, o(KERB_W + SLOPE_W), WALK_Y);
  if (q.kind !== 'drive' && q.y0 === q.y1) {
    const t0 = KERB_W + SLOPE_W + 0.05;
    if (side > 0) ribbon(B.kerb, sl, o(t0), o(t0 + 0.6), WALK_Y + 0.004);
    else ribbon(B.kerb, sl, o(t0 + 0.6), o(t0), WALK_Y + 0.004);
  }
}
export function kerbSide(B, e, core, side, hw, lo, hi) {
  const pieces = kerbPieces(e, side, core.len);
  const from = mouthExt(e, 0, side);
  const to = core.len - mouthExt(e, 1, side);
  if (from || to < core.len) {
    for (const p of pieces) {
      const q = clipPiece(p, from, to);
      if (q) kerbPiece(B, core.slice(q.s0, q.s1), q, side, hw, lo, hi, false);
    }
    return;
  }
  if (pieces.length === 1) {
    wallStrip(B.kerbV, core, side * hw, 0, KERB_TOP);
    ribbon(B.walk, core, lo, hi, WALK_Y);
    ribbon(B.kerb, core, side > 0 ? hw : -hw - KERB_W, side > 0 ? hw + KERB_W : -hw, KERB_TOP);
    return;
  }
  for (const q of pieces) kerbPiece(B, core.slice(q.s0, q.s1), q, side, hw, lo, hi, false);
}
export function clipPiece(q, from, to) {
  const s0 = Math.max(q.s0, from);
  const s1 = Math.min(q.s1, to);
  if (s1 <= s0) return null;
  const y = (t) => q.y0 + ((q.y1 - q.y0) * (t - q.s0)) / (q.s1 - q.s0 || 1);
  return { ...q, s0, s1, y0: y(s0), y1: y(s1) };
}
export function baySideKerbs(B, e, core, side, hw, lo, hi, from, to) {
  for (const p of kerbPieces(e, side, core.len)) {
    const q = clipPiece(p, from, to);
    if (q) kerbPiece(B, core.slice(q.s0, q.s1), q, side, hw, lo, hi, true);
  }
}
export function fan(b, c, pts, y) {
  const o = b.v(c.x, y, c.z);
  let prev = b.v(pts[0].x, y, pts[0].z);
  for (let i = 1; i < pts.length; i++) {
    const q = b.v(pts[i].x, y, pts[i].z);
    b.idx.push(o, prev, q);
    prev = q;
  }
}
export function rectXZ(b, x0, x1, z0, z1, y) {
  b.quad(b.v(x0, y, z0), b.v(x0, y, z1), b.v(x1, y, z1), b.v(x1, y, z0));
}

export function edgeSurface(B, K, e, core, bat, kerbJob, onBay) {
  const hw = e.hw;
  if (bat.wear && !e.oneway) roadWithWear(bat, e);
  else ribbon(bat, core, -hw, hw, 0);
  for (const [n, sg] of [
    [e.na, -1],
    [e.nb, 1],
  ])
    if (n.type === 'portal') {
      const p = sg > 0 ? e.poly.at(e.len) : e.poly.at(0);
      const ext = new Poly([
        { x: p.x, z: p.z },
        { x: p.x + p.dx * sg * 500, z: p.z + p.dz * sg * 500 },
      ]);
      ribbon(bat, ext, -hw, hw, 0);
      if (e.cs) {
        ribbon(B.white, ext, e.cs / 2 - 0.06, e.cs / 2 + 0.06, 0.02);
        ribbon(B.white, ext, -e.cs / 2 - 0.06, -e.cs / 2 + 0.06, 0.02);
      } else if (e.center) dashes(B.white, ext, 0, 0.12, 0.02, e.town ? 3 : 4, e.town ? 6 : 8);
      if (e.sw) {
        ribbon(B.walk, ext, hw, hw + e.sw, 0.13);
        ribbon(B.walk, ext, -hw - e.sw, -hw, 0.13);
      }
    }
  if (e.sw) {
    for (const side of [1, -1]) {
      const bay = e.bay && e.bay.side === side ? e.bay : null;
      const o0 = side * hw;
      const o1 = side * (hw + (e.median && e.median.sd === side ? KERB_W : e.sw));
      const lo = Math.min(o0, o1);
      const hi = Math.max(o0, o1);
      if (!bay) {
        if (!e.bike && !e.edgeLine) {
          const edge = side * (hw - 0.23);
          for (let distance = side > 0 ? 12 : 26; distance < core.len - 5; distance += 41) {
            const grate = core.slice(distance, distance + 0.6);
            ribbon(B.iron, grate, edge - 0.19, edge + 0.19, 0.014);
            for (let bar = 0; bar < 6; bar++) {
              const start = distance + 0.035 + bar * 0.1;
              ribbon(B.kerbV, core.slice(start, start + 0.036), edge - 0.16, edge + 0.16, 0.018);
            }
          }
        }
        kerbJob(() => kerbSide(K, e, core, side, hw, lo, hi));
        continue;
      }
      const a = bay.s0 - e.trimA;
      const b = bay.s1 - e.trimA;
      const bw = 2.5 * side;
      kerbJob(() => baySideKerbs(K, e, core, side, hw, lo, hi, 0, a));
      kerbJob(() => baySideKerbs(K, e, core, side, hw, lo, hi, b, core.len));
      const mid = core.slice(a, b);
      ribbon(B.bay, mid, Math.min(o0, o0 + bw), Math.max(o0, o0 + bw), 0.004);
      ribbon(B.walk, mid, Math.min(o0 + bw, o1 + bw), Math.max(o0 + bw, o1 + bw), 0.13);
      dashes(B.white, mid, o0, 0.12, 0.02, 1, 1);
      ribbon(B.walk, core.slice(a - 0.3, a), Math.min(o0, o1 + bw), Math.max(o0, o1 + bw), 0.13);
      ribbon(B.walk, core.slice(b, b + 0.3), Math.min(o0, o1 + bw), Math.max(o0, o1 + bw), 0.13);
      onBay(mid.at(mid.len / 2), side);
    }
  }
}

export function junctionSurface(B, n, surf) {
  const bat = n.arms.every((a) => a.e.zone) ? B.zone : B.asph;
  if (n.type === 'deadend') {
    const a = n.arms[0];
    if (a.e.lot) return null;
    const hw = a.e.hw + 2.2;
    const fx = -a.d.x;
    const fz = -a.d.z;
    const rx = -fz;
    const rz = fx;
    const P4 = (u, w) => ({ x: n.x + fx * u + rx * w, z: n.z + fz * u + rz * w });
    const q = [P4(-4, -hw), P4(5, -hw), P4(5, hw), P4(-4, hw)];
    const q2 = [P4(-4, -hw - 0.2), P4(5.2, -hw - 0.2), P4(5.2, hw + 0.2), P4(-4, hw + 0.2)];
    B.kerb.quad(
      B.kerb.v(q2[0].x, 0.0003, q2[0].z),
      B.kerb.v(q2[1].x, 0.0003, q2[1].z),
      B.kerb.v(q2[2].x, 0.0003, q2[2].z),
      B.kerb.v(q2[3].x, 0.0003, q2[3].z),
    );
    bat.quad(
      bat.v(q[0].x, 0.0006, q[0].z),
      bat.v(q[1].x, 0.0006, q[1].z),
      bat.v(q[2].x, 0.0006, q[2].z),
      bat.v(q[3].x, 0.0006, q[3].z),
    );
    return null;
  }
  if (n.type === 'roundabout') {
    const RB = n.rb || STANDARD_RING;
    const circ = [];
    for (let i = 0; i <= 64; i++)
      circ.push({ x: n.x + RB.outer * Math.cos((i * TAU) / 64), z: n.z + RB.outer * Math.sin((i * TAU) / 64) });
    fan(bat, n, circ, 0.001);
    for (const a of n.arms) {
      const hw = a.e.hw;
      const far = { x: n.x + a.d.x * a.trim, z: n.z + a.d.z * a.trim };
      ribbon(surf(a.e), new Poly([{ x: n.x + a.d.x * 6, z: n.z + a.d.z * 6 }, far]), -hw, hw, 0.0005);
      const ang0 = Math.asin(hw / RB.outer);
      for (const sd of [1, -1]) {
        const rx = -a.d.z * sd;
        const rz = a.d.x * sd;
        const dc = Math.sqrt(RB.outer * RB.outer - hw * hw);
        const A1 = { x: far.x + rx * hw, z: far.z + rz * hw };
        const A2 = { x: n.x + a.d.x * dc + rx * hw, z: n.z + a.d.z * dc + rz * hw };
        const th = a.ang + sd * (ang0 + 0.55);
        const C = { x: n.x + RB.outer * Math.cos(th), z: n.z + RB.outer * Math.sin(th) };
        const ctrl = { x: ((A1.x + C.x) / 2 + A2.x) / 2, z: ((A1.z + C.z) / 2 + A2.z) / 2 };
        fan(bat, A2, bezQ(A1, ctrl, C, 8), 0.0008);
      }
    }
    const isl = [];
    const k1 = [];
    const k2 = [];
    for (let i = 0; i <= 48; i++) {
      const c = Math.cos((i * TAU) / 48);
      const s = Math.sin((i * TAU) / 48);
      isl.push({ x: n.x + RB.island * c, z: n.z + RB.island * s });
      k1.push({ x: n.x + (RB.island + 0.5) * c, z: n.z + (RB.island + 0.5) * s });
      k2.push({ x: n.x + (RB.island + 0.75) * c, z: n.z + (RB.island + 0.75) * s });
    }
    if (RB.mini) fan(B.bay, n, isl, 0.012);
    else {
      fan(B.kerb, n, k1, 0.1);
      fan(B.green, n, isl, 0.22);
    }
    for (let i = 0; i < 48; i++) {
      const b = B.white;
      b.quad(
        b.v(k1[i].x, 0.02, k1[i].z),
        b.v(k2[i].x, 0.02, k2[i].z),
        b.v(k2[i + 1].x, 0.02, k2[i + 1].z),
        b.v(k1[i + 1].x, 0.02, k1[i + 1].z),
      );
    }
    return RB.mini ? null : { x: n.x, z: n.z };
  }
  const pts = [];
  const K = n.arms.length;
  const fits = cornerFits(n);
  for (let i = 0; i < K; i++) {
    const a = n.arms[i];
    const b = n.arms[(i + 1) % K];
    const corner = (wa, wb, fit = fits[i]) => cornerCurve(a, b, wa, wb, 8, fit);
    const inner = corner(a.e.hw, b.e.hw);
    const left = armKerb(a, a.e.hw, -1);
    pts.push({ x: left.x, z: left.z }, ...inner);
    if (K === 2 && Math.abs(a.d.x * b.d.x + a.d.z * b.d.z) > 0.95) continue;
    if (a.e.sw || b.e.sw) {
      const outer = corner(a.e.hw + (a.e.sw || 0), b.e.hw + (b.e.sw || 0), { ...fits[i], push: 0 });
      const outk = corner(a.e.hw + (a.e.sw ? 0.18 : 0), b.e.hw + (b.e.sw ? 0.18 : 0));
      for (let j = 0; j < inner.length - 1; j++) {
        B.walk.quad(
          B.walk.v(inner[j].x, 0.13, inner[j].z),
          B.walk.v(outer[j].x, 0.13, outer[j].z),
          B.walk.v(outer[j + 1].x, 0.13, outer[j + 1].z),
          B.walk.v(inner[j + 1].x, 0.13, inner[j + 1].z),
        );
        B.kerb.quad(
          B.kerb.v(inner[j].x, 0.135, inner[j].z),
          B.kerb.v(outk[j].x, 0.135, outk[j].z),
          B.kerb.v(outk[j + 1].x, 0.135, outk[j + 1].z),
          B.kerb.v(inner[j + 1].x, 0.135, inner[j + 1].z),
        );
      }
    }
  }
  pts.push(pts[0]);
  fan(bat, n, pts, 0.0005);
  return null;
}
