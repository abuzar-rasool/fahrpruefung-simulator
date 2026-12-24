import { shopModel, shopPortal } from './shop-model.js';
import { hyp } from '../core/util.js';
import { corners, facing, wallSeed } from './lod2mesh.js';
import { polygonSet } from './placement.js';

export function commercialFronts([use, [x, z, hl, hw], walls], storefronts) {
  if (use !== 'c' || hl * hw <= 110 || !storefronts?.[x + ',' + z]?.length) return null;
  const fronts = [];
  for (const w of walls) {
    const p = corners(w);
    const foot = p.filter((q) => q[1] < 0);
    if (foot.length !== 2) continue;
    const [A, B] = foot.map(([a, y, b]) => [x + a / 10, y / 10, z + b / 10]);
    const L = hyp(B[0] - A[0], B[2] - A[2]);
    if (L < 5) continue;
    const top = Math.min(...p.filter((q) => q[1] > 0).map((q) => q[1])) / 10;
    if (!(top >= 3.5 && Number.isFinite(top))) continue;
    const n = facing(p);
    const h = hyp(n.x, n.z);
    if (!h || n.y > 0.1) continue;
    fronts.push({ A, B, nx: n.x / h, nz: n.z / h, ux: -n.z / h, uz: n.x / h, L, top, hall: true });
  }
  return fronts.length ? { use, x, z, fronts } : null;
}

export function storefrontBays(fronts, shops) {
  const groups = new Map();
  for (const [x, z, kind, name] of shops) {
    let best = null;
    let distance = 18;
    for (const f of fronts) {
      if (f.L < 5 || f.top < 3) continue;
      const along = (x - f.mx) * f.ux + (z - f.mz) * f.uz;
      const depth = (x - f.mx) * f.nx + (z - f.mz) * f.nz;
      const over = Math.max(0, Math.abs(along) - f.L / 2);
      if (depth > 2 || over > 3 || (f.hall && (depth < -8 || over > 1))) continue;
      const d = Math.hypot(over * 2, depth);
      if (d < distance) {
        best = { f, along, kind, name, distance: d };
        distance = d;
      }
    }
    if (!best) continue;
    if (!groups.has(best.f)) groups.set(best.f, []);
    groups.get(best.f).push(best);
  }
  for (const [f, group] of groups) {
    group.sort((a, b) => a.distance - b.distance || a.along - b.along);
    group.length = Math.min(group.length, Math.floor(f.L / 3.5));
    group.sort((a, b) => a.along - b.along);
  }
  return groups;
}

export function commercialBays(f, bays) {
  let span = Math.min(12, f.L / bays.length);
  for (let i = 1; i < bays.length; i++) span = Math.min(span, Math.max(5, bays[i].along - bays[i - 1].along));
  let left = -f.L / 2;
  return bays.map((bay, i) => {
    const right = f.L / 2 - (bays.length - i - 1) * span;
    const offset = Math.max(left + span / 2, Math.min(right - span / 2, bay.along));
    left = offset + span / 2;
    return {
      ...f,
      mx: f.mx + offset * f.ux + 0.06 * f.nx,
      mz: f.mz + offset * f.uz + 0.06 * f.nz,
      L: span,
      nu: Math.max(2, Math.round(span / 3)),
      floors: 1,
      top: Math.min(f.top, 4.1),
    };
  });
}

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
    if (ctx.storefronts) {
      const seen = part.facts?.shops?.map(([x, z, name, kind = -1]) => [x, z, kind, name]);
      const groups = storefrontBays(fronts, seen || ctx.storefronts[part.x + ',' + part.z] || []);
      for (const f of fronts) {
        const bays = groups.get(f) || [];
        if (f.hall) {
          if (bays.length)
            commercialBays(f, bays).forEach((face, i) => realFront(ctx, part, face, -2, paved, [bays[i]]));
        } else realFront(ctx, part, f, -2, paved, bays);
      }
      continue;
    }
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
    if (!best) continue;
    const { e, pr } = best;
    const sd = pr.d > 0 ? 1 : -1;
    if (e.bus && (e.bus.side === sd || Math.abs(e.bus.s - pr.s) < 30)) continue;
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
function realFront(ctx, part, f, poi, paved, bays = null) {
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
  const { facts } = part;
  const { cols, cell = f.L / f.nu } = f.known || {};
  const col = (i) => (cols ? -cols[i] : (i + 0.5) * cell - hw);
  const doors = (f.known && facts.doors) || [];
  const residential = part.use === 'r';
  const shop = bays
    ? bays.length > 0
    : poi > -2 ||
      (!residential && part.use !== 'i' && e.kind !== 'zone' && f.back < 4 && hash(1) < 0.55) ||
      (residential && e.kind === 'main' && f.back < 2 && f.floors >= 3 && hash(1) < 0.35);
  if (ctx.detailed && f.back > -0.15 && f.L > 5 && f.top > 5) {
    const trim = G.plain;
    trim.color(facts?.trim ?? 0x9f9b90);
    trim.box(P, -hw, hw, hd - 0.02, hd + 0.18, f.top - 0.22, f.top - 0.09);
    trim.color(0x6a6b69);
    trim.box(P, -hw + 0.16, -hw + 0.27, hd, hd + 0.12, 0.18, f.top - 0.18);
    trim.color(facts?.trim ?? 0xc9c3b9);
    for (let floor = 1; floor < f.floors; floor++) {
      const y = 0.3 + (floor + 0.23) * f.fh;
      const half = cell * 0.24;
      for (let j = 0; j < f.nu; j++) {
        const x = col(j);
        trim.quad(P(x - half, hd, y), P(x + half, hd, y), P(x + half, hd + 0.18, y), P(x - half, hd + 0.18, y));
        trim.quad(
          P(x - half, hd + 0.18, y - 0.07),
          P(x + half, hd + 0.18, y - 0.07),
          P(x + half, hd + 0.18, y),
          P(x - half, hd + 0.18, y),
        );
      }
    }
  }
  let da = null;
  if (shop && (f.hall || f.L >= 5)) {
    b.shop = true;
    if (!bays) b.si = poi >= 0 ? poi : Math.floor(hash(2) * ctx.shops);
    G.shop.seed = hash(4);
    G.shop.color([0xffffff, 0xf2e3c0, 0xd9e6ee, 0xf3d9d0][Math.floor(hash(3) * 4)]);
    if (ctx.detailed) {
      const rowCount = bays?.length || 1;
      for (let i = 0; i < rowCount; i++) {
        const l = -hw + (i * f.L) / rowCount;
        const r = l + f.L / rowCount;
        const type = bays?.[i].kind;
        const grocery =
          type === 6 ||
          type === 13 ||
          /^(REWE|EDEKA|Lidl|ALDI|Penny|Netto|tegut|Kaufland)\b/i.test(bays?.[i].name || '');
        const row = type === 1 ? 1 : type === 2 ? 2 : [0, 5].includes(type) ? 3 : grocery ? 4 : 0;
        G.shop.quadUV(
          P(l, hd + 0.03, 0.3),
          P(r, hd + 0.03, 0.3),
          P(r, hd + 0.03, 3.3),
          P(l, hd + 0.03, 3.3),
          0,
          (row + 0.006) / 5,
          Math.max(1, Math.round((r - l) / 3)),
          (row + 0.994) / 5,
        );
      }
    } else
      G.shop.quad(
        P(-hw, hd + 0.03, 0.3),
        P(hw, hd + 0.03, 0.3),
        P(hw, hd + 0.03, 3.3),
        P(-hw, hd + 0.03, 3.3),
        f.nu,
        1,
      );
    const kind = bays?.[0].kind;
    if (
      (!bays || (bays.length === 1 && !shopModel(bays[0].name, kind).canopy && f.top >= 3.9)) &&
      (hash(5) < 0.6 || kind === 2)
    ) {
      const aw =
        { 0: 0x864128, 1: 0x283641, 2: 0x265d48, 5: 0x613b2b, 11: 0xa01325 }[kind] ??
        [0x9c2f2a, 0x2d5c88, 0x2f6b46, 0xc28a1e, 0x444a52][Math.floor(hash(6) * 5)];
      const span = Math.min(f.L - 0.6, 12);
      const folds = Math.max(4, Math.round(span / 0.42));
      const step = span / folds;
      const striped = kind === 2 || hash(7) > 0.45;
      for (let k = 0; k < folds; k++) {
        const l = -span / 2 + k * step;
        const r = l + step;
        G.plain.color(striped && k % 2 ? 0xe4d9bf : aw);
        G.plain.quad(P(l, hd, 3.12), P(r, hd, 3.12), P(r, hd + 0.75, 2.95), P(l, hd + 0.75, 2.95));
        G.plain.quad(P(l, hd + 0.75, 2.95), P(r, hd + 0.75, 2.95), P(r, hd + 0.75, 2.79), P(l, hd + 0.75, 2.79));
      }
    }
    let entrance = col(Math.floor(hash(8) * f.nu));
    if (bays) {
      const span = f.L / bays.length;
      const point = (a, d, y) => P(a, hd + d, y);
      const top = Math.min(3.12, f.top - 0.76);
      for (const [i, bay] of bays.entries()) {
        const mid = shopPortal(
          G.plain,
          point,
          shopModel(bay.name, bay.kind),
          (i + 0.5) * span - hw,
          span,
          top,
          f.back - 0.1,
        );
        if (!i) entrance = mid;
      }
    } else {
      G.plain.color(0x363b3c);
      G.plain.box(P, entrance - 0.63, entrance + 0.63, hd, hd + 0.08, 0.13, 2.53);
      G.plain.color(0x536771);
      G.plain.box(P, entrance - 0.55, entrance + 0.55, hd + 0.08, hd + 0.095, 0.37, 2.44);
    }
    if (ctx.detailed && bays?.length === 1 && f.square && f.back > 1.18) {
      const a = kind === 2 ? entrance + (entrance > 0 ? -1 : 1) * 1.13 : entrance > 0 ? -hw + 0.65 : hw - 0.65;
      const [x, z] = W(a, hd + 0.54);
      const crate = entrance > 0 ? -hw + 1.12 : hw - 1.12;
      if (Math.abs(a - entrance) > 1.04 && (kind !== 2 || Math.abs(a - crate) > 1.25))
        ctx.put('planter', x, z, ry + hash(22) * 6, { y: 0.13, s: 0.92 + hash(23) * 0.23 });
    }
    if (ctx.detailed && bays?.length === 1 && kind === 2 && f.square && f.back > 1.3) {
      const centre = entrance > 0 ? -hw + 1.12 : hw - 1.12;
      G.plain.color(0x714931);
      G.plain.box(P, centre - 0.93, centre + 0.93, hd + 0.19, hd + 0.79, 0.13, 0.55);
      G.plain.color(0x9b6946);
      for (const y of [0.19, 0.32, 0.45])
        G.plain.box(P, centre - 0.94, centre + 0.94, hd + 0.79, hd + 0.82, y, y + 0.1);
      for (let j = 0; j < 5; j++) {
        const a = centre + (j - 2) * 0.35;
        G.plain.color(0x4a603a);
        G.plain.box(P, a - 0.15, a + 0.15, hd + 0.29, hd + 0.69, 0.55, 0.79);
        for (let k = 0; k < 8; k++) {
          const x = a + 0.12 * Math.cos(k * 2.4);
          const z = hd + 0.5 + 0.14 * Math.sin(k * 2.4);
          const y = 0.78 + hash(70 + j * 8 + k) * 0.12;
          G.plain.color([0xb43b5d, 0xf0af42, 0xf5ebca, 0xd66e85, 0xf7a452][j]);
          G.plain.box(P, x - 0.044, x + 0.044, z - 0.044, z + 0.044, 0.76, y);
        }
      }
    }
    const count = bays ? bays.length : 1;
    const span = f.L / count;
    const fl = b.ax * b.fz - b.az * b.fx < 0;
    for (let i = 0; i < count; i++) {
      const sw = bays ? Math.min(span - 0.45, 7.2) : Math.min(f.L - 1.4, 5.5);
      const sa = bays ? (i + 0.5) * span - hw : (hash(9) - 0.5) * Math.max(0, f.L - 1.4 - sw);
      const row = bays ? ctx.labels.push([bays[i].name, bays[i].kind]) - 1 : b.si;
      const face = hd + (bays ? 0.13 : 0.09);
      const bottom = bays ? 3.15 : 3.2;
      const top = bays ? Math.min(3.96, f.top - 0.08) : 3.78;
      const lo = bays && top < 3.8 ? top - 0.65 : bottom;
      ctx.sign.color(0xffffff);
      ctx.sign.quadUV(
        P(sa - sw / 2, face, lo),
        P(sa + sw / 2, face, lo),
        P(sa + sw / 2, face, top),
        P(sa - sw / 2, face, top),
        fl ? 0.98 : 0.02,
        bays ? row + 0.95 : 1 - (row + 1) / 16 + 0.004,
        fl ? 0.02 : 0.98,
        bays ? row + 0.05 : 1 - row / 16 - 0.004,
      );
      G.plain.color(bays ? 0x303338 : 0x3a3f45);
      G.plain.box(P, sa - sw / 2 - 0.05, sa + sw / 2 + 0.05, hd, face - 0.01, lo - 0.05, top + 0.05);
    }
    if (bays && f.back > 0.1 && f.back < 9 && f.square) {
      const curb = (a) => {
        const [x, z] = W(a, hd);
        const q = e.poly.project(x, z);
        const r = e.poly.at(q.s);
        const offset = f.side * (e.hw + e.sw - 0.04);
        return [r.x - r.dz * offset, 0.125, r.z + r.dx * offset];
      };
      G.plain.color(0xaca79e);
      const left = curb(-hw);
      const right = curb(hw);
      if (hyp(left[0] - right[0], left[2] - right[2]) > f.L * 0.9)
        G.plain.quad(P(-hw, hd, 0.13), P(hw, hd, 0.13), right, left);
      G.plain.color(0x77736c);
      G.plain.box(P, entrance - 0.7, entrance + 0.7, hd + 0.08, hd + 0.38, 0.13, 0.21);
    }
  } else if (doors.length) {
    for (const [share, width, colour] of doors) {
      const middle = hw - share * f.L;
      const high = Math.min(width > 1.8 ? 3 : 2.45, 0.1 + f.fh * 0.86);
      G.plain.color(facts.trim ?? 0xd9d5cb);
      G.plain.box(P, middle - width / 2 - 0.2, middle + width / 2 + 0.2, hd, hd + 0.1, 0.1, high + 0.17);
      G.plain.color(colour);
      G.plain.box(P, middle - width / 2, middle + width / 2, hd, hd + 0.14, 0.1, high);
      da ??= middle;
    }
    b.da = da;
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
  if (facts)
    for (const i of (f.known && facts.balconies) || [])
      for (let fl = 1; fl < f.floors; fl++) {
        const w = W(cols ? col(i) : -col(i), hd + 0.02);
        ctx.put('balcony', w[0], w[1], ry, { y: 0.3 + fl * f.fh - 0.18, c: 0xe6e5df });
      }
  else if (residential && f.floors >= 2 && f.nu >= 2 && hash(11) < (b.urban ? 0.55 : 0.42)) {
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
