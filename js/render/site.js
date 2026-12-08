import { hyp } from '../core/util.js';
import { GeoB, fill, sitePart } from './lod2mesh.js';
import { yardLamps } from './placement.js';

export function siteModel(ctx, S, lot) {
  const g = ctx.g;
  const W = (x, z, y) => [x, y, z];
  const strip = (a, b, w, y) => {
    const L = hyp(b[0] - a[0], b[1] - a[1]) || 1;
    const rx = (-(b[1] - a[1]) / L) * (w / 2);
    const rz = ((b[0] - a[0]) / L) * (w / 2);
    g.quad([a[0] - rx, y, a[1] - rz], [b[0] - rx, y, b[1] - rz], [b[0] + rx, y, b[1] + rz], [a[0] + rx, y, a[1] + rz]);
  };
  const along = (q, fn) => {
    const L = hyp(q.to[0] - q.from[0], q.to[1] - q.from[1]) || 1;
    const ux = (q.to[0] - q.from[0]) / L;
    const uz = (q.to[1] - q.from[1]) / L;
    fn(L, ux, uz, -uz, ux);
  };
  const solid = (pts, h) => {
    const xs = pts.map((q) => q[0]);
    const zs = pts.map((q) => q[1]);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const z = (Math.min(...zs) + Math.max(...zs)) / 2;
    const hl = (Math.max(...xs) - Math.min(...xs)) / 2;
    const hw = (Math.max(...zs) - Math.min(...zs)) / 2;
    ctx.blds.push({ x, z, r: hyp(hl, hw) });
    ctx.footprints.push(ctx.footprint(x, z, 1, 0, hl * 2, hw * 2));
    ctx.obst.push({ x, z, hl, hw, c: 1, s: 0 });
    const walls = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      walls.push([a[0], -0.3, a[1], b[0], -0.3, b[1], b[0], h, b[1], a[0], h, a[1]]);
    }
    sitePart(walls, [pts.flatMap((q) => [q[0], h, q[1]])], ctx.shared);
  };
  for (const poly of S.apron || []) {
    g.color(S.ground === 'concrete' ? 0x72716c : 0x4d5054);
    fill(
      g,
      poly.map(([x, z]) => W(x, z, -0.025)),
      poly,
      poly.map(() => [0, 0]),
    );
    g.color(0xa8a59d);
    for (let i = 0; i < poly.length; i++) strip(poly[i], poly[(i + 1) % poly.length], 0.3, -0.02);
  }
  g.color(0xe9e9e3);
  for (const b of S.bays || [])
    along(b, (L, ux, uz, rx, rz) => {
      for (let s = 0; s <= L + 0.01; s += 2.5) {
        const p = [b.from[0] + ux * s, b.from[1] + uz * s];
        strip(p, [p[0] + rx * b.depth, p[1] + rz * b.depth], 0.12, -0.012);
      }
      strip(b.from, b.to, 0.12, -0.012);
    });
  if (lot && S.ground === 'concrete')
    for (const d of [-lot.hw, lot.hw])
      for (let s = 0; s < lot.len - lot.trimB; s += 1) {
        const a = lot.poly.at(s);
        const b = lot.poly.at(Math.min(s + 1, lot.len - lot.trimB));
        strip([a.x - a.dz * d, a.z + a.dx * d], [b.x - b.dz * d, b.z + b.dx * d], 0.12, -0.012);
      }
  if (lot && lot.bay) {
    const side = lot.bay.side;
    const off = (s, d) => {
      const q = lot.poly.at(s);
      return [q.x - q.dz * side * d, q.z + q.dx * side * d];
    };
    for (const s of [lot.bay.s0, lot.bay.s1]) strip(off(s, lot.hw + 0.1), off(s, lot.hw + 2.5), 0.12, -0.012);
    for (let s = lot.bay.s0; s < lot.bay.s1; s += 1)
      strip(off(s, lot.hw + 2.5), off(s + 1, lot.hw + 2.5), 0.12, -0.012);
  }
  for (const b of S.blocks || []) solid(b.pts, b.h);
  for (const d of S.doors || [])
    along(d, (L, ux, uz, rx, rz) => {
      const at = (t, y) => [d.from[0] + ux * t + rx * 0.05, y, d.from[1] + uz * t + rz * 0.05];
      g.color(0x9ba1a7);
      g.quad(at(0, 0), at(L, 0), at(L, d.h), at(0, d.h));
      g.color(0x7d838a);
      for (let y = 0.6; y < d.h; y += 0.6) {
        const lift = (t, k) => [at(t, k)[0] + rx * 0.02, k, at(t, k)[2] + rz * 0.02];
        g.quad(lift(0, y - 0.04), lift(L, y - 0.04), lift(L, y + 0.04), lift(0, y + 0.04));
      }
      g.color(0x5a6068);
      g.quad(at(-0.15, d.h), at(L + 0.15, d.h), at(L + 0.15, d.h + 0.25), at(-0.15, d.h + 0.25));
    });
  for (const c of S.canopies || []) {
    g.color(0xdfe2e4);
    for (const y of [c.h, c.h + 0.3])
      fill(
        g,
        c.pts.map(([x, z]) => W(x, z, y)),
        c.pts,
        c.pts.map(() => [0, 0]),
      );
    for (let i = 0; i < c.pts.length; i++) {
      const a = c.pts[i];
      const b = c.pts[(i + 1) % c.pts.length];
      g.quad(W(a[0], a[1], c.h), W(b[0], b[1], c.h), W(b[0], b[1], c.h + 0.3), W(a[0], a[1], c.h + 0.3));
    }
    g.color(0xaab0b5);
    for (const [x, z] of c.pts.slice(2)) g.box(W, x - 0.08, x + 0.08, z - 0.08, z + 0.08, 0, c.h);
  }
  for (const [x, z] of S.flags || []) {
    g.color(0xd8dcdf);
    g.box(W, x - 0.05, x + 0.05, z - 0.05, z + 0.05, 0, 8);
    g.color(0xf4f4f1);
    g.quad(W(x + 0.06, z, 7.6), W(x + 1.3, z, 7.6), W(x + 1.3, z, 6.8), W(x + 0.06, z, 6.8));
  }
  for (const line of S.fences || [])
    along({ from: line[0], to: line[1] }, (L, ux, uz) => {
      const P = (t) => [line[0][0] + ux * t, line[0][1] + uz * t];
      g.color(0x2d3a32);
      for (let t = 0; t <= L + 0.01; t += 2.5) {
        const [x, z] = P(Math.min(t, L));
        g.box(W, x - 0.04, x + 0.04, z - 0.04, z + 0.04, 0, 1.9);
      }
      for (const y of [0.1, 1.85]) {
        const a = P(0);
        const b = P(L);
        g.quad(W(a[0], a[1], y), W(b[0], b[1], y), W(b[0], b[1], y + 0.05), W(a[0], a[1], y + 0.05));
      }
      for (let t = 0.1; t < L; t += 0.2) {
        const [x, z] = P(t);
        g.quad(
          W(x, z, 0.1),
          W(x + ux * 0.03, z + uz * 0.03, 0.1),
          W(x + ux * 0.03, z + uz * 0.03, 1.85),
          W(x, z, 1.85),
        );
      }
    });
  for (const line of S.hedges || [])
    along({ from: line[0], to: line[1] }, (L, ux, uz, rx, rz) => {
      g.color(0x3d6630);
      const c = [(line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2];
      const H = (a, f, y) => [c[0] + ux * a + rx * f, y, c[1] + uz * a + rz * f];
      g.box(H, -L / 2, L / 2, -0.5, 0.5, 0, 1.4);
    });
  for (const [x, z] of S.trees || []) ctx.parkTrees.push({ x, z, k: 0.85, sp: 1 });
  for (const q of yardLamps(ctx.M, lot, S, ctx.realBoxes))
    if (ctx.footprintFree(ctx.footprint(q.x, q.z, 1, 0, 0.6, 0.6))) ctx.put('lamp_led', q.x, q.z, q.ry);
  const sg = new GeoB();
  sg.color(0xffffff);
  for (const q of S.signs || [])
    along(q, (L, ux, uz, rx, rz) => {
      const at = (t, y) => [q.from[0] + ux * t + rx * 0.08, y, q.from[1] + uz * t + rz * 0.08];
      sg.quadUV(at(0, q.y - 0.5), at(L, q.y - 0.5), at(L, q.y + 0.5), at(0, q.y + 0.5), 0, 0, 1, 1);
    });
  return sg;
}
