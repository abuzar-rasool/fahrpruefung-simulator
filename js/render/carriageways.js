import { Poly, hyp } from '../core/util.js';
import { RB as STANDARD_RING } from '../core/map.js';
import { armKerb, cornerCurve, cornerFits } from '../core/kerbs.js';
import { heightAt } from '../core/levels.js';
import { junctionHeight, roadProfiles } from './road-height.js';

const CELL = 50;
const LEVEL_GAP = 2.5;

function inside(pts, x, z) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
  }
  return c;
}

function edgeDist(pts, x, z) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const L2 = ex * ex + ez * ez || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / L2));
    best = Math.min(best, hyp(x - a.x - ex * t, z - a.z - ez * t));
  }
  return best;
}

function polygon(pts, level, what) {
  const ring = pts[0] === pts[pts.length - 1] ? pts : [...pts, pts[0]];
  const box = bounds(ring);
  return {
    what,
    box,
    level,
    gap(x, z) {
      const d = edgeDist(ring, x, z);
      return inside(ring, x, z) ? -d : d;
    },
  };
}

function bounds(pts, pad = 0) {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z);
    z1 = Math.max(z1, p.z);
  }
  return [x0 - pad, x1 + pad, z0 - pad, z1 + pad];
}

function ribbon(core, hw, level, what, islands = []) {
  const out = [];
  const p = core.p;
  for (let i = 0; i < p.length - 1; i += 6) {
    const k = Math.min(p.length - 1, i + 6);
    const part = new Poly(p.slice(i, k + 1));
    const s0 = core.cum[i];
    out.push({
      what,
      box: bounds(part.p, hw),
      level,
      gap(x, z) {
        const pr = part.project(x, z);
        const ad = Math.abs(pr.d);
        const lon = Math.sqrt(Math.max(0, pr.dist * pr.dist - pr.d * pr.d));
        if (lon > 1e-6) return hyp(lon, Math.max(0, ad - hw));
        const s = pr.s + s0;
        for (const [a, b, w] of islands) if (s > a && s < b && ad < w) return Math.min(w - ad, s - a, b - s);
        return ad - hw;
      },
    });
  }
  return out;
}

function ring(n, inner, outer) {
  return {
    what: 'ring ' + n.id,
    box: [n.x - outer, n.x + outer, n.z - outer, n.z + outer],
    level: () => 0,
    gap(x, z) {
      const r = hyp(x - n.x, z - n.z);
      if (r > outer) return r - outer;
      if (r < inner) return inner - r;
      return -Math.min(r - inner, outer - r);
    },
  };
}

export function carriageways(M) {
  const profiles = roadProfiles(M);
  const out = [];
  const flat = () => 0;
  for (const e of M.edgeList) {
    if (e.lot) continue;
    const profile = profiles?.get(e);
    const level = profile ? (x, z) => heightAt(profile, e.poly.project(x, z).s) : flat;
    const c2 = (e.cs || 0) / 2;
    const islands = e.cs && e.isl ? e.isl.map(([a, b]) => [a - e.trimA, b - e.trimA, c2 - 0.25]) : [];
    out.push(...ribbon(e.core, e.hw, level, 'edge ' + e.id, islands));
    if (e.bus) {
      const sl = e.core.slice(e.bus.s - e.trimA - 10, e.bus.s - e.trimA + 10);
      const o = e.bus.side * (e.hw + 1.55);
      out.push(...ribbon(new Poly(sl.offset(o).p), 1.55, level, 'bus bay ' + e.id));
    }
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
        out.push(...ribbon(ext, e.hw, flat, 'portal ' + e.id));
      }
  }
  for (const n of M.nodeList) {
    if (n.type === 'portal' || n.type === 'rampend') continue;
    const level =
      profiles && n.arms.some(({ e }) => profiles.has(e)) ? (x, z) => junctionHeight(n.arms, profiles, x, z) : flat;
    if (n.type === 'deadend') {
      const a = n.arms[0];
      if (a.e.lot) continue;
      const hw = a.e.hw + 2.2;
      const fx = -a.d.x;
      const fz = -a.d.z;
      const P4 = (u, w) => ({ x: n.x + fx * u - fz * w, z: n.z + fz * u + fx * w });
      out.push(polygon([P4(-4, -hw), P4(5, -hw), P4(5, hw), P4(-4, hw)], level, 'deadend ' + n.id));
      continue;
    }
    if (n.type === 'roundabout') {
      const R = n.rb || STANDARD_RING;
      out.push(ring(n, R.mini ? 0 : R.island + 0.5, R.outer));
      for (const a of n.arms) {
        const far = { x: n.x + a.d.x * a.trim, z: n.z + a.d.z * a.trim };
        out.push(
          ...ribbon(new Poly([{ x: n.x + a.d.x * 6, z: n.z + a.d.z * 6 }, far]), a.e.hw, flat, 'ring arm ' + n.id),
        );
      }
      continue;
    }
    const pts = [];
    const K = n.arms.length;
    const fits = cornerFits(n);
    for (let i = 0; i < K; i++) {
      const a = n.arms[i];
      const b = n.arms[(i + 1) % K];
      const left = armKerb(a, a.e.hw, -1);
      pts.push({ x: left.x, z: left.z }, ...cornerCurve(a, b, a.e.hw, b.e.hw, 8, fits[i]));
    }
    if (pts.length > 2) out.push(polygon(pts, level, 'junction ' + n.id));
  }
  return out;
}

export function roadIndex(M) {
  const shapes = carriageways(M);
  const grid = new Map();
  for (const s of shapes) {
    const [x0, x1, z0, z1] = s.box;
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = i + ',' + j;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(s);
      }
  }
  return {
    gap(x, z, y = 0, skip = null) {
      let gap = Infinity;
      let road = null;
      for (const s of grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) || []) {
        const [x0, x1, z0, z1] = s.box;
        if (x < x0 - 3 || x > x1 + 3 || z < z0 - 3 || z > z1 + 3) continue;
        const g = s.gap(x, z);
        if (g >= gap || (skip && skip(s))) continue;
        if (Math.abs(s.level(x, z) - y) > LEVEL_GAP) continue;
        gap = g;
        road = s.what;
      }
      return { gap, road };
    },
  };
}

export function clearances(M, objects, index = roadIndex(M)) {
  return objects.map((o) => ({ ...o, ...index.gap(o.x, o.z, o.y || 0) }));
}

export function propGroup(p) {
  if (p.kind !== 'sign') return p.kind;
  if (p.real) return 'sign real';
  if (/^(prio|yield|stop|vorfahrt|zz1002|gp)/.test(p.type)) return 'sign priority';
  if (/^(ow_|noentry)/.test(p.type)) return 'sign one-way';
  if (/^(z30|vb|fstr|l\d|kinder)/.test(p.type)) return 'sign zone/limit';
  if (/^sn:/.test(p.type)) return 'sign street name';
  return 'sign other';
}
