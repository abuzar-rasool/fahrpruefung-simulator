export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const smooth01 = (t) => {
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
};
export const wrapPi = (a) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
export const kmh = (v) => v * 3.6;
export const ms = (k) => k / 3.6;
export const hyp = (x, z) => {
  const a = Math.abs(x);
  const b = Math.abs(z);
  const most = Math.max(a, b);
  if (!(most > 0 && most < Infinity)) return Math.hypot(x, z);
  const p = a / most;
  const q = b / most;
  return Math.sqrt(p * p + q * q) * most;
};
export const escHtml = (t) =>
  String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export let RNG = Math.random;
export const setRng = (fn) => {
  RNG = fn;
};
export const rand = (a, b) => a + (b - a) * RNG();
export const pick = (arr) => arr[Math.floor(RNG() * arr.length)];
export const textHash = (t) => [...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0);

export function addAll(list, more) {
  const count = more.length;
  for (let i = 0; i < count; i++) list.push(more[i]);
  return list;
}

export function boundsOf(points, pad = 0) {
  const out = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const { x, z } of points) {
    out.x0 = Math.min(out.x0, x - pad);
    out.x1 = Math.max(out.x1, x + pad);
    out.z0 = Math.min(out.z0, z - pad);
    out.z1 = Math.max(out.z1, z + pad);
  }
  return out;
}

export function lineX(p, d, q, e) {
  const den = d.x * e.z - d.z * e.x;
  if (Math.abs(den) < 1e-6) return null;
  const t = ((q.x - p.x) * e.z - (q.z - p.z) * e.x) / den;
  const u = ((q.x - p.x) * d.z - (q.z - p.z) * d.x) / den;
  return { x: p.x + d.x * t, z: p.z + d.z * t, t, u };
}

export function bezQ(p0, c, p1, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = (1 - t) * (1 - t);
    const b = 2 * (1 - t) * t;
    const d = t * t;
    out.push({ x: a * p0.x + b * c.x + d * p1.x, z: a * p0.z + b * c.z + d * p1.z });
  }
  return out;
}
export function bezC(p0, c0, c1, p1, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const s = 1 - t;
    const a = s * s * s;
    const b = 3 * s * s * t;
    const c = 3 * s * t * t;
    const d = t * t * t;
    out.push({ x: a * p0.x + b * c0.x + c * c1.x + d * p1.x, z: a * p0.z + b * c0.z + c * c1.z + d * p1.z });
  }
  return out;
}

const BOX = 8;
export class Poly {
  constructor(pts) {
    const p = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const q = p[p.length - 1];
      if (hyp(pts[i].x - q.x, pts[i].z - q.z) > 1e-4) p.push(pts[i]);
    }
    if (p.length < 2) p.push({ x: p[0].x + 1e-3, z: p[0].z });
    this.p = p;
    this.cum = new Float64Array(p.length);
    for (let i = 1; i < p.length; i++) this.cum[i] = this.cum[i - 1] + hyp(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
    this.len = this.cum[p.length - 1];
  }
  seg(s) {
    const c = this.cum;
    let lo = 0;
    let hi = c.length - 2;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (c[m] <= s) lo = m;
      else hi = m - 1;
    }
    return lo;
  }
  at(s) {
    const p = this.p;
    const i = this.seg(clamp(s, 0, this.len));
    const a = p[i];
    const b = p[i + 1];
    const L = this.cum[i + 1] - this.cum[i];
    const dx = (b.x - a.x) / L;
    const dz = (b.z - a.z) / L;
    const t = s - this.cum[i];
    return { x: a.x + dx * t, z: a.z + dz * t, dx, dz };
  }
  heading(s) {
    const p = this.at(s);
    return Math.atan2(p.dz, p.dx);
  }
  turn(s0, s1) {
    return wrapPi(this.heading(s1) - this.heading(s0));
  }
  boxes() {
    const { p } = this;
    const out = new Float64Array(Math.ceil((p.length - 1) / BOX) * 4);
    for (let k = 0; k < out.length; k += 4) {
      const part = p.slice(k * (BOX / 4), k * (BOX / 4) + BOX + 1);
      out[k] = Math.min(...part.map((q) => q.x));
      out[k + 1] = Math.max(...part.map((q) => q.x));
      out[k + 2] = Math.min(...part.map((q) => q.z));
      out[k + 3] = Math.max(...part.map((q) => q.z));
    }
    return out;
  }
  project(x, z, boxes = null, most = 1e9) {
    let best = most * most;
    let bs = 0;
    let bd = 0;
    const p = this.p;
    for (let i = 0; i < p.length - 1; i++) {
      if (boxes && i % BOX === 0) {
        const k = i * (4 / BOX);
        const dx = Math.max(boxes[k] - x, 0, x - boxes[k + 1]);
        const dz = Math.max(boxes[k + 2] - z, 0, z - boxes[k + 3]);
        if (dx * dx + dz * dz > best * (1 + 1e-9) + 1e-6) {
          i += BOX - 1;
          continue;
        }
      }
      const a = p[i];
      const b = p[i + 1];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const L2 = ex * ex + ez * ez;
      const t = clamp(((x - a.x) * ex + (z - a.z) * ez) / L2, 0, 1);
      const px = a.x + ex * t;
      const pz = a.z + ez * t;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 < best) {
        best = d2;
        const L = Math.sqrt(L2);
        bs = this.cum[i] + t * L;
        bd = ((x - a.x) * -ez + (z - a.z) * ex) / L;
      }
    }
    return { s: bs, d: bd, dist: Math.sqrt(best) };
  }
  dense(step) {
    const pts = this.p.flatMap((b, i) => {
      const parts = i ? Math.ceil((this.cum[i] - this.cum[i - 1]) / step) : 1;
      const a = this.p[i - 1];
      const between = Array.from({ length: parts - 1 }, (_, k) => {
        const t = (k + 1) / parts;
        return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      });
      return [...between, b];
    });
    return new Poly(pts);
  }
  offset(off) {
    const p = this.p;
    const n = p.length;
    const out = [];
    for (let i = 0; i < n; i++) {
      let d1 = null;
      let d2 = null;
      if (i > 0) {
        const L = this.cum[i] - this.cum[i - 1];
        d1 = { x: (p[i].x - p[i - 1].x) / L, z: (p[i].z - p[i - 1].z) / L };
      }
      if (i < n - 1) {
        const L = this.cum[i + 1] - this.cum[i];
        d2 = { x: (p[i + 1].x - p[i].x) / L, z: (p[i + 1].z - p[i].z) / L };
      }
      if (!d1) d1 = d2;
      if (!d2) d2 = d1;
      let nx = -(d1.z + d2.z);
      let nz = d1.x + d2.x;
      const l = hyp(nx, nz) || 1;
      nx /= l;
      nz /= l;
      const by = typeof off === 'function' ? off(this.cum[i]) : off;
      const k = by / Math.max(0.5, nx * -d1.z + nz * d1.x);
      out.push({ x: p[i].x + nx * k, z: p[i].z + nz * k });
    }
    return new Poly(out);
  }
  slice(s0, s1) {
    s0 = clamp(s0, 0, this.len);
    s1 = clamp(s1, s0, this.len);
    const out = [this.at(s0)];
    for (let i = 0; i < this.p.length; i++) if (this.cum[i] > s0 + 1e-6 && this.cum[i] < s1 - 1e-6) out.push(this.p[i]);
    out.push(this.at(s1));
    return new Poly(out.map((q) => ({ x: q.x, z: q.z })));
  }
  reversed() {
    return new Poly(this.p.slice().reverse());
  }
}
