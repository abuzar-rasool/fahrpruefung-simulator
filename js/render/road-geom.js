import { ShapeUtils, Vector2 } from 'three';
import { Poly, TAU, addAll, bezQ } from '../core/util.js';
import { bayDepth, boxAlong, rowFrame, rowPoint } from '../core/bays.js';
import { RB as STANDARD_RING } from '../core/map.js';
import { stonesAt, stonesOf } from '../core/paving.js';
import { bumpHeight, kindOf } from '../sim/bumps.js';
import { KERB, cornerCurve, cornerFits, hasCorner, junctionOutline, mouthExt } from '../core/kerbs.js';

export const TEXTURE_SCALE = 0.22;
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
  clear() {
    this.pos.length = 0;
    this.uv.length = 0;
    this.idx.length = 0;
    if (this.wear) this.wear.length = 0;
    this.n = 0;
  }
}

export function ribbon(b, poly, oL, oR, y, uL, uR) {
  const A = poly.offset(oL).p;
  const B = poly.offset(oR).p;
  const n = Math.min(A.length, B.length);
  let pa = -1;
  let pb = -1;
  for (let i = 0; i < n; i++) {
    const a = b.v(A[i].x, y, A[i].z, uL);
    const c = b.v(B[i].x, y, B[i].z, uR);
    if (i) b.quad(pa, pb, c, a);
    pa = a;
    pb = c;
  }
}
export const RAIL = {
  outer: 0.79,
  inner: 0.64,
  across: [
    { width: 0.015, colour: '#26282a' },
    { width: 0.0575, colour: '#5b6066' },
    { width: 0.042, colour: '#0d0e0f' },
    { width: 0.0205, colour: '#44484c' },
    { width: 0.015, colour: '#26282a' },
  ],
};
export function layRails(b, track, y) {
  for (const side of [-1, 1]) ribbon(b, track, side * RAIL.outer, side * RAIL.inner, y, 0, 1);
}
export const wideOf = (e) => (e.nl ? Math.max(...e.nl) : 1);
function layStones(batch, { core, hw }) {
  const [left, right] = [core.offset(-hw).p, core.offset(hw).p];
  const n = Math.min(left.length, right.length);
  for (let i = 0; i < n; i++) {
    const along = (core.cum[i] ?? core.len) * TEXTURE_SCALE;
    const v = batch.v(left[i].x, 0, left[i].z, -hw * TEXTURE_SCALE, along);
    batch.v(right[i].x, 0, right[i].z, hw * TEXTURE_SCALE, along);
    if (i) batch.quad(v - 2, v - 1, v + 1, v);
  }
}
const BUMP_GAP = 0.25;
export function layBump(batch, e, bump) {
  const { length, ramp } = kindOf(bump);
  const [half, side] = [length / 2, e.hw - BUMP_GAP];
  const slope = [1, 0.75, 0.5, 0.25, 0].map((part) => half - ramp * (1 - part));
  const stations = [...new Set([...slope.map((d) => -d), ...slope.toReversed()])].filter(
    (d) => bump.s + d > 0 && bump.s + d < e.len,
  );
  stations.forEach((d, i) => {
    const q = e.poly.at(bump.s + d);
    const y = 0.006 + bumpHeight(e, bump.s + d);
    const at = (off) =>
      batch.v(q.x - q.dz * off, y, q.z + q.dx * off, off * TEXTURE_SCALE, (bump.s + d) * TEXTURE_SCALE);
    const v = at(-side);
    at(side);
    if (i) batch.quad(v - 2, v - 1, v + 1, v);
  });
}
function roadWithWear(batch, edge) {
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
function slopeRibbon(b, poly, oL, oR, yL, yR) {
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
function slopeWall(b, poly, off, top) {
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
const KERB_TOP = 0.135;
export const WALK_Y = 0.13;
const KERB_W = 0.18;
const SLOPE_W = 0.8;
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
function kerbPiece(B, sl, q, side, hw, lo, hi, bare) {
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
export function kerbSide(B, e, core, side, hw, lo, hi, mask = null) {
  const pieces = kerbPieces(e, side, core.len);
  const from = mouthExt(e, 0, side);
  const to = core.len - mouthExt(e, 1, side);
  const spans = freeSpans(mask, e, core, side, hw, lo, hi, from, to);
  if (spans.length !== 1 || spans[0][0] > 0 || spans[0][1] < core.len) {
    for (const [s0, s1] of spans)
      for (const p of pieces) {
        const q = clipPiece(p, s0, s1);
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

const CLEAR = { step: 0.5, depth: 0.05, pad: 0.3, min: 0.4 };

function freeSpans(mask, e, core, side, hw, lo, hi, from, to) {
  if (!mask || to - from < CLEAR.min) return to - from > 0 ? [[from, to]] : [];
  const offs = [side * (hw + KERB_W / 2), (lo + hi) / 2, side > 0 ? hi - 0.1 : lo + 0.1];
  const bad = [];
  const n = Math.max(1, Math.ceil((to - from) / CLEAR.step));
  for (let k = 0; k <= n; k++) {
    const s = from + ((to - from) * k) / n;
    const q = core.at(s);
    if (offs.some((o) => mask.depth(q.x - q.dz * o, q.z + q.dx * o, e) > CLEAR.depth)) bad.push(s);
  }
  if (!bad.length) return [[from, to]];
  const spans = [];
  let at = from;
  for (const s of bad) {
    if (s - CLEAR.pad - at >= CLEAR.min) spans.push([at, s - CLEAR.pad]);
    at = Math.max(at, s + CLEAR.pad);
  }
  if (to - at >= CLEAR.min) spans.push([at, to]);
  return spans;
}

export class RoadMask {
  constructor() {
    this.cells = new Map();
  }
  mark(list) {
    return list.map((b) => b.idx.length);
  }
  add(list, marks, owner) {
    list.forEach((b, k) => {
      for (let t = marks[k]; t < b.idx.length; t += 3) {
        const a = b.idx[t] * 3;
        const c = b.idx[t + 1] * 3;
        const d = b.idx[t + 2] * 3;
        const ax = b.pos[a];
        const az = b.pos[a + 2];
        const bx = b.pos[c];
        const bz = b.pos[c + 2];
        const cx = b.pos[d];
        const cz = b.pos[d + 2];
        const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
        if (Math.abs(area) < 1e-6) continue;
        const tri = {
          ax,
          az,
          bx,
          bz,
          cx,
          cz,
          sg: Math.sign(area),
          owner,
          x0: Math.min(ax, bx, cx),
          x1: Math.max(ax, bx, cx),
          z0: Math.min(az, bz, cz),
          z1: Math.max(az, bz, cz),
        };
        const i0 = Math.floor(tri.x0 / MASK_CELL);
        const i1 = Math.floor(tri.x1 / MASK_CELL);
        const j0 = Math.floor(tri.z0 / MASK_CELL);
        const j1 = Math.floor(tri.z1 / MASK_CELL);
        if (maskSpan(tri.x0, tri.x1) * maskSpan(tri.z0, tri.z1) > 4096) continue;
        for (let i = i0; i <= i1; i++)
          for (let j = j0; j <= j1; j++) {
            const key = i * 65536 + j;
            const cell = this.cells.get(key);
            if (cell) cell.push(tri);
            else this.cells.set(key, [tri]);
          }
      }
    });
  }
  depth(x, z, skip = null) {
    const list = this.cells.get(Math.floor(x / MASK_CELL) * 65536 + Math.floor(z / MASK_CELL));
    let best = -Infinity;
    if (!list) return best;
    for (const t of list) {
      if (t.owner === skip || x < t.x0 || x > t.x1 || z < t.z0 || z > t.z1) continue;
      const m = Math.min(
        edgeDepth(t.sg, x, z, t.ax, t.az, t.bx, t.bz),
        edgeDepth(t.sg, x, z, t.bx, t.bz, t.cx, t.cz),
        edgeDepth(t.sg, x, z, t.cx, t.cz, t.ax, t.az),
      );
      if (m > best) best = m;
    }
    return best;
  }
}

function edgeDepth(sign, x, z, ax, az, bx, bz) {
  const ex = bx - ax;
  const ez = bz - az;
  return (sign * ((z - az) * ex - (x - ax) * ez)) / (Math.hypot(ex, ez) || 1);
}

function clipPiece(q, from, to) {
  const s0 = Math.max(q.s0, from);
  const s1 = Math.min(q.s1, to);
  if (s1 <= s0) return null;
  const y = (t) => q.y0 + ((q.y1 - q.y0) * (t - q.s0)) / (q.s1 - q.s0 || 1);
  return { ...q, s0, s1, y0: y(s0), y1: y(s1) };
}
function baySideKerbs(B, e, core, side, hw, lo, hi, from, to) {
  for (const p of kerbPieces(e, side, core.len)) {
    const q = clipPiece(p, from, to);
    if (q) kerbPiece(B, core.slice(q.s0, q.s1), q, side, hw, lo, hi, true);
  }
}
function fan(b, c, pts, y) {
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

const REACH = { far: 500, step: 2, cell: 16 };
const MASK_CELL = 6;
const maskSpan = (lo, hi) => Math.floor(hi / 2) - Math.floor(lo / 2) + 1;
const roomOf = (e) => e.hw + (e.sw || 0);
const flatRoad = (e) => !e.lot && !(e.levels || []).some((l) => l[2] !== 0);

function cellsOf(x0, z0, x1, z1, add) {
  for (let i = Math.floor(x0 / REACH.cell); i <= Math.floor(x1 / REACH.cell); i++)
    for (let j = Math.floor(z0 / REACH.cell); j <= Math.floor(z1 / REACH.cell); j++) add(i + ',' + j);
}

export function portalReach(M) {
  if (M.world) return M.world.reach;
  const out = new Map();
  if (!M.info || !M.info.city) return out;
  const grid = new Map();
  const put = (k, v) => {
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(v);
  };
  for (const e of M.edgeList) {
    if (!flatRoad(e)) continue;
    const r = roomOf(e);
    const p = e.poly.p;
    for (let i = 1; i < p.length; i++)
      cellsOf(
        Math.min(p[i - 1].x, p[i].x) - r,
        Math.min(p[i - 1].z, p[i].z) - r,
        Math.max(p[i - 1].x, p[i].x) + r,
        Math.max(p[i - 1].z, p[i].z) + r,
        (k) => put(k, { e }),
      );
  }
  const rays = [];
  for (const e of M.edgeList)
    for (const [n, sg] of [
      [e.na, -1],
      [e.nb, 1],
    ])
      if (n.type === 'portal' && flatRoad(e)) {
        const p = sg > 0 ? e.poly.at(e.len) : e.poly.at(0);
        rays.push({ e, n, x: p.x, z: p.z, dx: p.dx * sg, dz: p.dz * sg, room: roomOf(e) });
      }
  for (const ray of rays)
    for (let d = REACH.step; d <= REACH.far; d += REACH.step)
      cellsOf(ray.x + ray.dx * d, ray.z + ray.dz * d, ray.x + ray.dx * d, ray.z + ray.dz * d, (k) =>
        put(k, { ray, d }),
      );
  for (const ray of rays) {
    let reach = REACH.far;
    for (let d = REACH.step; d <= REACH.far && reach === REACH.far; d += REACH.step) {
      const x = ray.x + ray.dx * d;
      const z = ray.z + ray.dz * d;
      const seen = new Set();
      const near = [];
      cellsOf(x - 40, z - 40, x + 40, z + 40, (k) => addAll(near, grid.get(k) || []));
      for (const item of near) {
        if (item.e) {
          if (item.e === ray.e || seen.has(item.e)) continue;
          seen.add(item.e);
          if (item.e.poly.project(x, z).dist < ray.room + roomOf(item.e)) reach = Math.max(0, d - REACH.step);
        } else if (
          item.ray !== ray &&
          Math.hypot(x - item.ray.x - item.ray.dx * item.d, z - item.ray.z - item.ray.dz * item.d) <
            ray.room + item.ray.room
        )
          reach = Math.max(0, d - REACH.step);
        if (reach < REACH.far) break;
      }
    }
    out.set(ray.e.id + (ray.n === ray.e.na ? ':a' : ':b'), reach);
  }
  return out;
}

function boxLines(b, e) {
  const F = rowFrame(e);
  for (let k = 0; k <= e.bay.boxes; k++) {
    const at = (right, half) => rowPoint(F, boxAlong(e.bay, k - 0.5, right) + half, right);
    const ends = [0.05, bayDepth(e.bay) - 0.25].flatMap((right, i) => [
      at(right, i ? -0.06 : 0.06),
      at(right, i ? 0.06 : -0.06),
    ]);
    b.quad(...ends.map((q) => b.v(q.x, 0.02, q.z)));
  }
}
const carriageways = (B) => [B.asph, B.zone, B.ab, B.bay, B.cobbles, B.paving];
export function edgeSurface(B, K, e, core, bat, kerbJob, onBay, reach = null, mask = null) {
  const hw = e.hw;
  const roads = carriageways(B);
  const marks = mask && mask.mark(roads);
  const own = mask && flatRoad(e) ? mask : null;
  if (stonesOf(e)) layStones(bat, e);
  else if (bat.wear && !e.oneway) roadWithWear(bat, e);
  else ribbon(bat, core, -hw, hw, 0);
  for (const [n, sg] of [
    [e.na, -1],
    [e.nb, 1],
  ])
    if (n.type === 'portal') {
      const p = sg > 0 ? e.poly.at(e.len) : e.poly.at(0);
      const far = reach ? (reach.get(e.id + (sg > 0 ? ':b' : ':a')) ?? REACH.far) : REACH.far;
      if (far < 1) continue;
      const ext = new Poly([
        { x: p.x, z: p.z },
        { x: p.x + p.dx * sg * far, z: p.z + p.dz * sg * far },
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
        if (B.gutter && e.town && !e.bike && !e.edgeLine) {
          const g0 = side > 0 ? hw - 0.28 : -hw;
          const g1 = side > 0 ? hw : -hw + 0.28;
          ribbon(B.gutter, core, g0, g1, 0.008);
          if (side > 0 && core.len > 28 && hw >= 2.8) {
            const laneOff = Math.max(0.9, hw - 1.55);
            for (let distance = 19; distance < core.len - 12; distance += 68) {
              const p = core.at(distance);
              const mx = p.x - p.dz * laneOff;
              const mz = p.z + p.dx * laneOff;
              const r = 0.34;
              const pts = [];
              for (let k = 0; k < 8; k++) {
                const a = (k * TAU) / 8;
                pts.push({ x: mx + Math.cos(a) * r, z: mz + Math.sin(a) * r });
              }
              fan(B.iron, { x: mx, z: mz }, [...pts, pts[0]], 0.011);
            }
          }
        }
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
        kerbJob(() => kerbSide(K, e, core, side, hw, lo, hi, own));
        continue;
      }
      const a = bay.s0 - e.trimA;
      const b = bay.s1 - e.trimA;
      const bw = bayDepth(bay) * side;
      kerbJob(() => baySideKerbs(K, e, core, side, hw, lo, hi, 0, a));
      kerbJob(() => baySideKerbs(K, e, core, side, hw, lo, hi, b, core.len));
      const mid = core.slice(a, b);
      ribbon(B.bay, mid, Math.min(o0, o0 + bw), Math.max(o0, o0 + bw), 0.004);
      ribbon(B.walk, mid, Math.min(o0 + bw, o1 + bw), Math.max(o0 + bw, o1 + bw), 0.13);
      if (bay.boxes) boxLines(B.white, e);
      else dashes(B.white, mid, o0, 0.12, 0.02, 1, 1);
      ribbon(B.walk, core.slice(a - 0.3, a), Math.min(o0, o1 + bw), Math.max(o0, o1 + bw), 0.13);
      ribbon(B.walk, core.slice(b, b + 0.3), Math.min(o0, o1 + bw), Math.max(o0, o1 + bw), 0.13);
      onBay(mid.at(mid.len / 2), side);
    }
  }
  if (own) own.add(roads, marks, e);
}

export function fill(b, c, pts, y) {
  let pos = 0;
  let neg = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1];
    const q = pts[i];
    const a = (p.x - c.x) * (q.z - c.z) - (p.z - c.z) * (q.x - c.x);
    if (a > 0) pos += a;
    else neg -= a;
  }
  if (Math.min(pos, neg) < 0.02) {
    fan(b, c, pts, y);
    return;
  }
  const ring = pts.slice(0, -1).filter((p, i, all) => !i || Math.hypot(p.x - all[i - 1].x, p.z - all[i - 1].z) > 1e-4);
  const ids = ring.map((p) => b.v(p.x, y, p.z));
  for (const [i, j, k] of ShapeUtils.triangulateShape(
    ring.map((p) => new Vector2(p.x, p.z)),
    [],
  ))
    b.idx.push(ids[i], ids[j], ids[k]);
}

function sideWalk(a, s) {
  const e = a.e;
  if (!e.sw) return 0;
  const side = a.end === 0 ? s : -s;
  return e.median && e.median.sd === side ? KERB_W : e.sw;
}

export function junctionSurface(B, n, surf, mask = null, defer = (job) => job()) {
  const roads = carriageways(B);
  const marks = mask && mask.mark(roads);
  const own = mask && n.arms.every((a) => flatRoad(a.e)) ? mask : null;
  const bat = B[stonesAt(n)] ?? (n.arms.every((a) => a.e.zone) ? B.zone : B.asph);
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
  const walks = [];
  const K = n.arms.length;
  const fits = cornerFits(n);
  const outline = junctionOutline(n, fits);
  for (let i = 0; i < K; i++) {
    const a = n.arms[i];
    const b = n.arms[(i + 1) % K];
    const corner = (wa, wb) => cornerCurve(a, b, wa, wb, 8, fits[i]);
    const dot = a.d.x * b.d.x + a.d.z * b.d.z;
    if (K === 2 ? dot > 0.95 : !hasCorner(n, i)) continue;
    const wa = sideWalk(a, 1);
    const wb = sideWalk(b, -1);
    if (wa || wb) {
      const outer = corner(a.e.hw + wa, b.e.hw + wb);
      const outk = corner(a.e.hw + Math.min(wa, KERB_W), b.e.hw + Math.min(wb, KERB_W));
      walks.push([outline[i].slice(1), outer, outk]);
    }
  }
  const pts = outline.flat();
  fill(bat, n, [...pts, pts[0]], 0.0005);
  if (own) own.add(roads, marks, n);
  defer(() => {
    for (const [inner, outer, outk] of walks)
      for (let j = 0; j < inner.length - 1; j++) {
        if (own) {
          const mx = (inner[j].x + inner[j + 1].x + outer[j].x + outer[j + 1].x) / 4;
          const mz = (inner[j].z + inner[j + 1].z + outer[j].z + outer[j + 1].z) / 4;
          const ox = (outer[j].x + outer[j + 1].x) / 2;
          const oz = (outer[j].z + outer[j + 1].z) / 2;
          if (Math.max(own.depth(mx, mz), own.depth(ox, oz)) > CLEAR.depth) continue;
        }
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
  });
  return null;
}
