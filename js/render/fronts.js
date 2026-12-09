import { hyp } from '../core/util.js';
import { wallSeed } from './lod2mesh.js';
import { polygonSet } from './placement.js';

export function realFronts(ctx, data) {
  const ground = data.ground || {};
  const shops = ground.shops || [];
  const paved = polygonSet(
    (ground.parking || []).map((a) => {
      const out = [];
      for (let i = 0; i + 1 < a.length; i += 2) out.push([a[i], a[i + 1]]);
      return out;
    }),
  );
  const streets = ctx.streets;
  for (const part of ctx.realParts) {
    const fronts = [];
    for (const f of part.fronts) {
      const mx = (f.A[0] + f.B[0]) / 2;
      const mz = (f.A[2] + f.B[2]) / 2;
      let best = null;
      for (const e of streets) {
        const bb = e.bb;
        if (mx < bb[0] - 30 || mx > bb[1] + 30 || mz < bb[2] - 30 || mz > bb[3] + 30) continue;
        const pr = e.poly.project(mx, mz);
        const q = e.poly.at(pr.s);
        const L = hyp(q.x - mx, q.z - mz) || 1;
        const look = (f.nx * (q.x - mx) + f.nz * (q.z - mz)) / L;
        const along = Math.abs(f.ux * q.dx + f.uz * q.dz);
        const back = pr.dist - e.hw - e.sw;
        if (look < 0.8 || along < 0.8 || back < -0.6 || back > 22) continue;
        const square = along > 0.96;
        if (pr.s < e.trimA + 2 || pr.s > e.len - e.trimB - 2) continue;
        if (!best || pr.dist < best.d) best = { e, d: pr.dist, s: pr.s, side: pr.d > 0 ? 1 : -1, back, square };
      }
      if (best) fronts.push({ ...f, ...best, mx, mz });
    }
    if (!fronts.length) continue;
    fronts.sort((a, b) => b.L - a.L);
    let poi = -2;
    for (let i = 0; i + 2 < shops.length; i += 3)
      if (
        Math.abs((shops[i] - part.x) * part.c + (shops[i + 1] - part.z) * part.s) < part.hl + 4 &&
        Math.abs(-(shops[i] - part.x) * part.s + (shops[i + 1] - part.z) * part.c) < part.hw + 4
      )
        poi = shops[i + 2];
    fronts.forEach((f, k) => realFront(ctx, part, f, k === 0 ? poi : -2, paved));
  }
  for (const r of ctx.rows) r.list.sort((a, b) => a.s0 - b.s0);
  for (let i = 0; i + 1 < (ground.stops || []).length; i += 2) {
    const x = ground.stops[i];
    const z = ground.stops[i + 1];
    let best = null;
    for (const e of streets) {
      const pr = e.poly.project(x, z);
      if (pr.dist < 22 && (!best || pr.dist < best.pr.dist)) best = { e, pr };
    }
    if (!best || best.e.bus) continue;
    const { e, pr } = best;
    const sd = pr.d > 0 ? 1 : -1;
    const s = ctx.clampS(pr.s, e.trimA + 9, e.len - e.trimB - 9);
    if (s == null) continue;
    const q = e.poly.at(s);
    const o = e.hw + e.sw - 0.8;
    const sx = q.x - q.dz * sd * o;
    const sz = q.z + q.dx * sd * o;
    if (!ctx.footprintFree(ctx.footprint(sx, sz, q.dx, q.dz, 4, 1.6))) continue;
    const ry = Math.atan2(q.dz * sd, -q.dx * sd);
    ctx.put('shelter', sx, sz, ry);
    ctx.put('shelter_glass', sx, sz, ry);
    ctx.put('shelter_lit', sx, sz, ry);
    ctx.footprints.push(ctx.footprint(sx, sz, q.dx, q.dz, 4, 1.6));
  }
}
function realFront(ctx, part, f, poi, paved) {
  const e = f.e;
  const hw = f.L / 2;
  const dp = 8;
  const hd = dp / 2;
  const b = {
    x: f.mx - f.nx * hd,
    z: f.mz - f.nz * hd,
    ax: f.ux,
    az: f.uz,
    fx: f.nx,
    fz: f.nz,
    w: f.L,
    dp,
    floors: f.floors,
    urban: e.kind === 'main',
    mid: e.kind === 'town',
    zone: !!e.zone,
    front: f.d,
    sd: e.hw + e.sw,
    hedge: false,
    s0: f.s - hw,
    s1: f.s + hw,
    bay: false,
    close: f.back < 1.5,
    lk: ctx.look,
    real: true,
    shop: false,
  };
  const G = ctx.Gof(b.x, b.z);
  const P = (a, fo, y) => [b.x + b.ax * a + b.fx * fo, y, b.z + b.az * a + b.fz * fo];
  const W = (a, fo) => [b.x + b.ax * a + b.fx * fo, b.z + b.az * a + b.fz * fo];
  const ry = Math.atan2(b.fx, b.fz);
  const hash = (k) => wallSeed({ x: f.mx, z: f.mz }, k, 3);
  const col = (i) => (i + 0.5) * (f.L / f.nu) - hw;
  const residential = part.use === 'r';
  const shop =
    poi > -2 ||
    (!residential && part.use !== 'i' && e.kind !== 'zone' && f.back < 4 && hash(1) < 0.55) ||
    (residential && e.kind === 'main' && f.back < 2 && f.floors >= 3 && hash(1) < 0.35);
  let da = null;
  if (shop && f.L >= 5) {
    b.shop = true;
    b.si = poi >= 0 ? poi : Math.floor(hash(2) * ctx.shops);
    G.shop.seed = hash(4);
    G.shop.color([0xffffff, 0xf2e3c0, 0xd9e6ee, 0xf3d9d0][Math.floor(hash(3) * 4)]);
    G.shop.quad(P(-hw, hd + 0.03, 0.3), P(hw, hd + 0.03, 0.3), P(hw, hd + 0.03, 3.3), P(-hw, hd + 0.03, 3.3), f.nu, 1);
    if (hash(5) < 0.6) {
      const aw = [0x9c2f2a, 0x2d5c88, 0x2f6b46, 0xc28a1e, 0x444a52][Math.floor(hash(6) * 5)];
      const span = Math.min(f.L - 0.6, 12);
      const folds = Math.max(4, Math.round(span / 0.42));
      const step = span / folds;
      const striped = hash(7) > 0.45;
      for (let k = 0; k < folds; k++) {
        const l = -span / 2 + k * step;
        const r = l + step;
        G.plain.color(striped && k % 2 ? 0xe4d9bf : aw);
        G.plain.quad(P(l, hd, 3.12), P(r, hd, 3.12), P(r, hd + 0.75, 2.95), P(l, hd + 0.75, 2.95));
        G.plain.quad(P(l, hd + 0.75, 2.95), P(r, hd + 0.75, 2.95), P(r, hd + 0.75, 2.79), P(l, hd + 0.75, 2.79));
      }
    }
    const entrance = col(Math.floor(hash(8) * f.nu));
    G.plain.color(0x363b3c);
    G.plain.box(P, entrance - 0.63, entrance + 0.63, hd, hd + 0.08, 0.13, 2.53);
    G.plain.color(0x536771);
    G.plain.box(P, entrance - 0.55, entrance + 0.55, hd + 0.08, hd + 0.095, 0.37, 2.44);
    const sw = Math.min(f.L - 1.4, 5.5);
    const sa = (hash(9) - 0.5) * Math.max(0, f.L - 1.4 - sw);
    const fl = b.ax * b.fz - b.az * b.fx < 0;
    ctx.sign.color(0xffffff);
    ctx.sign.quadUV(
      P(sa - sw / 2, hd + 0.09, 3.2),
      P(sa + sw / 2, hd + 0.09, 3.2),
      P(sa + sw / 2, hd + 0.09, 3.78),
      P(sa - sw / 2, hd + 0.09, 3.78),
      fl ? 0.98 : 0.02,
      1 - (b.si + 1) / 16 + 0.004,
      fl ? 0.02 : 0.98,
      1 - b.si / 16 - 0.004,
    );
    G.plain.color(0x3a3f45);
    G.plain.box(P, sa - sw / 2 - 0.05, sa + sw / 2 + 0.05, hd, hd + 0.08, 3.15, 3.83);
  } else if (residential || part.use === 'c' || part.use === 'p') {
    da = col(Math.floor(hash(8) * f.nu));
    G.plain.color(0xd9d5cb);
    G.plain.box(P, da - 0.75, da + 0.75, hd, hd + 0.1, 0.3, 2.62);
    G.plain.color(ctx.doorC[Math.floor(hash(10) * ctx.doorC.length)]);
    G.plain.box(P, da - 0.55, da + 0.55, hd, hd + 0.14, 0.3, 2.45);
    G.plain.color(0x607782);
    G.plain.box(P, da - 0.38, da + 0.12, hd + 0.14, hd + 0.155, 1.36, 2.27);
    b.da = da;
  }
  if (residential && f.floors >= 2 && f.nu >= 2 && hash(11) < (b.urban ? 0.55 : 0.42)) {
    const bc = ctx.balC[Math.floor(hash(12) * ctx.balC.length)];
    const doorCol = da == null ? -1 : Math.floor((da + hw) / (f.L / f.nu));
    for (let fl = 1; fl < f.floors; fl++)
      for (let i = 0; i < f.nu; i++) {
        if ((i + (f.nu > 3 ? 1 : 0)) % 2 || i === doorCol) continue;
        const w = W(col(i), hd + 0.02);
        ctx.put('balcony', w[0], w[1], ry, { y: 0.3 + fl * f.fh - 0.18, c: bc });
        if (wallSeed({ x: w[0], z: w[1] }, fl, i) < 0.18) {
          const w3 = W(col(i) + 0.8, hd + 1.25);
          ctx.put('satdish', w3[0], w3[1], ry - 0.3, { y: 0.3 + fl * f.fh + 0.5, s: 0.9 });
        }
      }
  }
  const f0 = hd + f.back - 0.35;
  if (residential && !b.shop && e.kind !== 'main' && f.back >= 2.2 && f.square && f.L >= 6 && da != null) {
    const fp = ctx.footprint(...W(0, (hd + 0.4 + f0) / 2), b.ax, b.az, f.L + 2.2, Math.max(0.5, f0 - hd - 0.6));
    let free = ctx.footprints.every((o) => ctx.apart(o, fp));
    for (let a = -hw; a <= hw && free; a += 1.5)
      for (let fo = hd + 0.6; fo < f0 && free; fo += 1.2) {
        const w = W(a, fo);
        if (paved(w[0], w[1]) || ctx.nearRoad(w[0], w[1], -0.3)) free = false;
      }
    if (free) {
      b.hedge = fp;
      ctx.footprints.push(fp);
      frontGarden(ctx, G, b, P, W, ry, hw - 1.4, hd, da);
    }
  }
  if (residential && !b.hedge && !b.shop && da != null && f.back >= 1.2 && f.back < 8) {
    const fb = f0 + 0.05;
    G.plain.color(0xb3ada2);
    G.plain.quad(P(da - 1.6, fb, 0.03), P(da + 1.6, fb, 0.03), P(da + 1.6, hd, 0.03), P(da - 1.6, hd, 0.03));
    const ba = da > 0 ? da - 2.2 : da + 2.2;
    for (let k = 0; k < 2 + (hash(13) < 0.5 ? 1 : 0); k++) {
      const w3 = W(ba + (da > 0 ? -k : k) * 0.68, hd + 0.8);
      if (!paved(w3[0], w3[1]) && ctx.footprintFree(ctx.footprint(w3[0], w3[1], b.ax, b.az, 0.6, 0.6)))
        ctx.put('wheeliebin', w3[0], w3[1], ry + (hash(14 + k) - 0.5) * 0.3, {
          c: ctx.binC[Math.floor(hash(17 + k) * ctx.binC.length)],
        });
    }
  }
  const row = ctx.rows.find((r) => r.e === e && r.side === f.side);
  if (row) row.list.push(b);
}
export function frontGarden(ctx, G, b, P, W, ry, hw, hd, da) {
  const f0 = hd + b.front - b.sd - 0.35;
  const kind = ctx.R2();
  const seg = 2.5;
  const gap0 = (da == null ? hw - 3.2 : da) - 0.8;
  const gap1 = gap0 + 1.6;
  G.plain.color(ctx.pick([0x5b8a45, 0x67944c, 0x557f40, 0x6f9a50]), ctx.rr(0.92, 1.05));
  G.plain.quad(P(-hw - 1.5, f0, 0.035), P(hw + 1.2, f0, 0.035), P(hw + 1.2, hd, 0.035), P(-hw - 1.5, hd, 0.035));
  G.plain.color(0xb9b3a6);
  G.plain.quad(P(gap0, f0 + 0.35, 0.05), P(gap1, f0 + 0.35, 0.05), P(gap1, hd, 0.05), P(gap0, hd, 0.05));
  const type = kind < 0.34 ? 'hedge' : kind < 0.6 ? 'fence_jaeger' : kind < 0.82 ? 'fence_metal' : 'wall_garden';
  const tint =
    type === 'wall_garden'
      ? ctx.pick([0xffffff, 0xf3e6cf, 0xe3e6e8, 0xe8d4c0])
      : type === 'hedge'
        ? ctx.pick([0xffffff, 0xe6f2dc, 0xf2f6e2])
        : null;
  const run = (a0, a1) => {
    const L = a1 - a0;
    if (L < 0.6) return;
    const n = Math.max(1, Math.round(L / seg));
    const sc = L / n / seg;
    for (let i = 0; i < n; i++) {
      const a = a0 + ((i + 0.5) * L) / n;
      const w = W(a, type === 'hedge' ? f0 - 0.15 : f0);
      ctx.put(type, w[0], w[1], ry, { s: [sc, type === 'hedge' ? ctx.rr(0.85, 1.1) : 1, 1], c: tint });
    }
  };
  run(-hw - 1.5, gap0);
  run(gap1, hw + 1.2);
  if (type !== 'hedge' && type !== 'wall_garden') {
    for (const a of [gap0, gap1]) {
      const w = W(a, f0);
      ctx.put('bollard', w[0], w[1], ry, { s: [1.6, 1.25, 1.6], c: 0x6b5236 });
    }
  }
  const ba = gap1 + 0.6;
  for (let k = 0; k < 2 + (ctx.R2() < 0.5 ? 1 : 0); k++) {
    const w = W(ba + k * 0.68, f0 - 0.9);
    const bin = ctx.footprints && ctx.footprint(w[0], w[1], b.ax, b.az, 0.6, 0.6);
    if (bin && !ctx.footprints.every((o) => o === b.hedge || ctx.apart(o, bin))) continue;
    ctx.put('wheeliebin', w[0], w[1], ry + ctx.rr(-0.1, 0.1), {
      c: ctx.binC[(k * 2 + Math.floor(ctx.R2() * 3)) % ctx.binC.length],
    });
  }
  if (ctx.R2() < 0.45 * b.lk.trees) {
    const w = W(ctx.rr(-hw + 1, gap0 - 1), (hd + f0) / 2);
    ctx.gardenTrees.push({ x: w[0], z: w[1], k: ctx.rr(0.32, 0.5), sp: ctx.pick([0, 1, 2, 3, 6, 7]) });
  }
}
