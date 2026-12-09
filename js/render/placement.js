import { hyp } from '../core/util.js';

export function discGrid(cell = 24) {
  const cells = new Map();
  const key = (i, j) => i * 65536 + j;
  const span = (a, b, fn) => {
    for (let i = Math.floor(a / cell); i <= Math.floor(b / cell); i++) fn(i);
  };
  return {
    push(o) {
      span(o.x - o.r, o.x + o.r, (i) =>
        span(o.z - o.r, o.z + o.r, (j) => {
          const k = key(i, j);
          const list = cells.get(k);
          if (list) list.push(o);
          else cells.set(k, [o]);
        }),
      );
    },
    some(x, z, pad, test) {
      const i0 = Math.floor((x - pad) / cell);
      const i1 = Math.floor((x + pad) / cell);
      const j0 = Math.floor((z - pad) / cell);
      const j1 = Math.floor((z + pad) / cell);
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const list = cells.get(key(i, j));
          if (list && list.some(test)) return true;
        }
      return false;
    },
  };
}

export function polygonSet(polys) {
  const boxes = polys.map((poly) => {
    const xs = poly.map((q) => q[0]);
    const zs = poly.map((q) => q[1]);
    return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  });
  return (x, z) =>
    polys.some((poly, k) => {
      const b = boxes[k];
      return x >= b[0] && x <= b[1] && z >= b[2] && z <= b[3] && insidePolygon(x, z, poly);
    });
}

export function insidePolygon(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

export const box = (x, z, ux, uz, ha, hb) => ({ x, z, ux, uz, ha, hb });

export function partBoxes(parts) {
  return (parts || []).map(([, [x, z, hl, hw, ang]]) => box(x, z, Math.cos(ang), Math.sin(ang), hl, hw));
}

export function boxesOverlap(a, b, margin = 0) {
  const reach = (q, lx, lz) => q.ha * Math.abs(q.ux * lx + q.uz * lz) + q.hb * Math.abs(-q.uz * lx + q.ux * lz);
  return [
    [a.ux, a.uz],
    [-a.uz, a.ux],
    [b.ux, b.uz],
    [-b.uz, b.ux],
  ].every(([lx, lz]) => Math.abs((b.x - a.x) * lx + (b.z - a.z) * lz) < reach(a, lx, lz) + reach(b, lx, lz) + margin);
}

export function roadsClear(M, pad, skip) {
  return (x, z) => {
    for (const e of M.edgeList) {
      if (e === skip) continue;
      const r = e.hw + (e.sw || 0) + pad;
      const b = e.bb;
      if (x < b[0] - r || x > b[1] + r || z < b[2] - r || z > b[3] + r) continue;
      if (e.poly.project(x, z).dist < r) return false;
    }
    return true;
  };
}

export function clipLine(line, clear, step = 1) {
  const pieces = [];
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const [bx, bz] = line[i];
    const L = hyp(bx - ax, bz - az);
    if (L < 0.3) continue;
    const n = Math.max(1, Math.ceil(L / step));
    const at = (t) => [ax + (bx - ax) * t, az + (bz - az) * t];
    const ok = [];
    for (let k = 0; k <= 2 * n; k++) {
      const p = at(k / (2 * n));
      ok.push(clear(p[0], p[1]));
    }
    let start = -1;
    for (let k = 0; k <= n; k++) {
      const keep = k < n && ok[2 * k] && ok[2 * k + 1] && ok[2 * k + 2];
      if (keep && start < 0) start = k;
      if (!keep && start >= 0) {
        if ((k - start) * (L / n) >= 0.5) pieces.push([at(start / n), at(k / n)]);
        start = -1;
      }
    }
  }
  return pieces;
}

export function parkLots(M, real) {
  const out = [];
  for (const q of M.parks || []) {
    const x = q.x != null ? q.x : (q.x0 + q.x1) / 2;
    const z = q.z != null ? q.z : (q.z0 + q.z1) / 2;
    const w = (q.w || Math.abs(q.x1 - q.x0)) - 17;
    const d = (q.d || q.h || Math.abs(q.z1 - q.z0)) - 17;
    if (!(w > 6 && d > 6)) continue;
    let best = null;
    let be = null;
    for (const e of M.edgeList) {
      const pr = e.poly.project(x, z);
      if (!best || pr.dist < best.dist) {
        best = pr;
        be = e;
      }
    }
    const bp = be ? be.poly.at(best.s) : { x, z: z + 1 };
    const toX = bp.x - x;
    const toZ = bp.z - z;
    const alongX = Math.abs(toX) * d < Math.abs(toZ) * w;
    out.push(
      Object.assign(
        alongX
          ? { x, z, ax: 1, az: 0, fx: 0, fz: Math.sign(toZ) || 1, hl: w / 2, hd: d / 2 }
          : { x, z, ax: 0, az: 1, fx: Math.sign(toX) || 1, fz: 0, hl: d / 2, hd: w / 2 },
        { kind: q.kind || 'park' },
      ),
    );
  }
  if (out.length || (M.parks && M.parks.length)) return out;
  const blocked = real ? parkBlocked(M, real) : () => false;
  const tried = new Set();
  for (;;) {
    let pick = null;
    for (const e of M.edgeList)
      if (
        !tried.has(e) &&
        e.zone &&
        e.kind === 'zone' &&
        e.sw &&
        !e.bay &&
        !e.narrow &&
        !e.school &&
        !e.bus &&
        e.core &&
        e.core.len > 70 &&
        (!pick || e.core.len > pick.core.len + 1)
      )
        pick = e;
    if (!pick) return out;
    const p = pick.poly.at(pick.len / 2);
    const o = pick.hw + pick.sw + 0.8 + 13;
    const lot = { x: p.x - p.dz * o, z: p.z + p.dx * o, ax: p.dx, az: p.dz, fx: p.dz, fz: -p.dx, hl: 18, hd: 13 };
    if (!blocked(lot)) {
      out.push(lot);
      return out;
    }
    tried.add(pick);
  }
}

export function lotBox(lot) {
  return box(lot.x, lot.z, lot.ax, lot.az, lot.hl, lot.hd);
}

function parkBlocked(M, real) {
  const parts = partBoxes(real.parts);
  const clear = roadsClear(M, 0.5);
  const ground = real.ground || {};
  const pts = (a) => {
    const out = [];
    for (let i = 0; i + 1 < a.length; i += 2) out.push([a[i], a[i + 1]]);
    return out;
  };
  const paved = polygonSet(
    ['parking', 'yard', 'water', 'pitch'].flatMap((k) => (ground[k] || []).map(pts)).filter((p) => p.length > 2),
  );
  return (lot) => {
    const B = lotBox(lot);
    if (parts.some((q) => boxesOverlap(B, q, 1.5))) return true;
    for (let a = -lot.hl; a <= lot.hl + 0.01; a += 3)
      for (let f = -lot.hd; f <= lot.hd + 0.01; f += 3) {
        const x = lot.x + lot.ax * a + lot.fx * f;
        const z = lot.z + lot.az * a + lot.fz * f;
        if (!clear(x, z) || paved(x, z)) return true;
      }
    return false;
  };
}

const START_CLEAR = 15;

export function yardLamps(M, lot, site, parts) {
  if (!lot) return [];
  const side = lot.bay ? lot.bay.side : 1;
  const roads = roadsClear(M, 0.6, lot);
  const near = (x, z, a, b, r) => {
    const L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / L2));
    return hyp(x - a[0] - (b[0] - a[0]) * t, z - a[1] - (b[1] - a[1]) * t) < r;
  };
  const inBay = (x, z, q) => {
    const L = hyp(q.to[0] - q.from[0], q.to[1] - q.from[1]) || 1;
    const ux = (q.to[0] - q.from[0]) / L;
    const uz = (q.to[1] - q.from[1]) / L;
    const t = (x - q.from[0]) * ux + (z - q.from[1]) * uz;
    const f = ((x - q.from[0]) * -uz + (z - q.from[1]) * ux) * Math.sign(q.depth || 1);
    return t > -1 && t < L + 1 && f > -1 && f < Math.abs(q.depth) + 1;
  };
  const S = site || {};
  const solids = [...(S.blocks || []).map((b) => b.pts), ...(S.canopies || []).map((c) => c.pts)];
  const lines = [...(S.fences || []), ...(S.hedges || []), ...(S.signs || []).map((q) => [q.from, q.to])];
  const points = [...(S.trees || []), ...(S.flags || [])];
  const pole = (x, z) => box(x, z, 1, 0, 0.3, 0.3);
  const free = (x, z) =>
    roads(x, z) &&
    !(S.bays || []).some((q) => inBay(x, z, q)) &&
    !solids.some((poly) => poly.some((_, i) => near(x, z, poly[i], poly[(i + 1) % poly.length], 0.9))) &&
    !solids.some((poly) => insidePolygon(x, z, poly)) &&
    !lines.some(([a, b]) => near(x, z, a, b, 0.9)) &&
    !points.some(([px, pz]) => hyp(px - x, pz - z) < 1.6) &&
    !parts.some((q) => boxesOverlap(pole(x, z), q, 0.6));
  const spots = [];
  const end = lot.len - lot.trimB - 2;
  for (let s = 3; s <= end; s += 1)
    for (const sd of [-side, side]) {
      const behindBay = lot.bay && sd === side && s > lot.bay.s0 - 1 && s < lot.bay.s1 + 1;
      const o = lot.hw + (behindBay ? 3.4 : 1.1);
      const p = lot.poly.at(s);
      const x = p.x - p.dz * sd * o;
      const z = p.z + p.dx * sd * o;
      if (S.start && hyp(S.start[0] - x, S.start[1] - z) < START_CLEAR) continue;
      if (spots.some((q) => hyp(q.x - x, q.z - z) < 18) || !free(x, z)) continue;
      spots.push({ x, z, ry: Math.atan2(p.dz * sd, -p.dx * sd) });
    }
  return spots;
}
