// Shared math helpers. Ground coordinates: x = east, z = south. Heading h = atan2(dz, dx),
// so a right turn increases h. The right-hand side of a direction (dx, dz) is (-dz, dx).

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const smooth01 = (t) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
export const wrapPi = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
export const kmh = (v) => v * 3.6;
export const ms = (k) => k / 3.6;
export const hyp = Math.hypot;
// Text for innerHTML: escapes the characters that could start markup or end an attribute
export const escHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Simulation randomness goes through RNG so tests can seed it.
export let RNG = Math.random;
export const setRng = (fn) => { RNG = fn; };
export const rand = (a, b) => a + (b - a) * RNG();
export const pick = (arr) => arr[Math.floor(RNG() * arr.length)];

// Intersection of p + t*d and q + u*e. Returns {x, z, t, u} or null when parallel.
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
    const t = i / n, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, d = t * t;
    out.push({ x: a * p0.x + b * c.x + d * p1.x, z: a * p0.z + b * c.z + d * p1.z });
  }
  return out;
}
export function bezC(p0, c0, c1, p1, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, s = 1 - t;
    const a = s * s * s, b = 3 * s * s * t, c = 3 * s * t * t, d = t * t * t;
    out.push({ x: a * p0.x + b * c0.x + c * c1.x + d * p1.x, z: a * p0.z + b * c0.z + c * c1.z + d * p1.z });
  }
  return out;
}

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
    const c = this.cum; let lo = 0, hi = c.length - 2;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (c[m] <= s) lo = m; else hi = m - 1; }
    return lo;
  }
  // Point and unit direction at arc length s. Extrapolates along the end directions.
  at(s) {
    const p = this.p; const i = this.seg(clamp(s, 0, this.len));
    const a = p[i], b = p[i + 1]; const L = this.cum[i + 1] - this.cum[i];
    const dx = (b.x - a.x) / L, dz = (b.z - a.z) / L; const t = s - this.cum[i];
    return { x: a.x + dx * t, z: a.z + dz * t, dx, dz };
  }
  // Nearest point: s = arc length, d = signed lateral offset (positive = right of travel).
  project(x, z) {
    let best = 1e18, bs = 0, bd = 0; const p = this.p;
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1]; const ex = b.x - a.x, ez = b.z - a.z; const L2 = ex * ex + ez * ez;
      const t = clamp(((x - a.x) * ex + (z - a.z) * ez) / L2, 0, 1);
      const px = a.x + ex * t, pz = a.z + ez * t; const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 < best) { best = d2; const L = Math.sqrt(L2); bs = this.cum[i] + t * L; bd = ((x - a.x) * -ez + (z - a.z) * ex) / L; }
    }
    return { s: bs, d: bd, dist: Math.sqrt(best) };
  }
  // Parallel polyline shifted to the right by off (negative = left), with mitred corners.
  offset(off) {
    const p = this.p, n = p.length, out = [];
    for (let i = 0; i < n; i++) {
      let d1 = null, d2 = null;
      if (i > 0) { const L = this.cum[i] - this.cum[i - 1]; d1 = { x: (p[i].x - p[i - 1].x) / L, z: (p[i].z - p[i - 1].z) / L }; }
      if (i < n - 1) { const L = this.cum[i + 1] - this.cum[i]; d2 = { x: (p[i + 1].x - p[i].x) / L, z: (p[i + 1].z - p[i].z) / L }; }
      if (!d1) d1 = d2; if (!d2) d2 = d1;
      let nx = -(d1.z + d2.z), nz = d1.x + d2.x; const l = hyp(nx, nz) || 1; nx /= l; nz /= l;
      const k = off / Math.max(0.5, nx * -d1.z + nz * d1.x);
      out.push({ x: p[i].x + nx * k, z: p[i].z + nz * k });
    }
    return new Poly(out);
  }
  slice(s0, s1) {
    s0 = clamp(s0, 0, this.len); s1 = clamp(s1, s0, this.len);
    const out = [this.at(s0)];
    for (let i = 0; i < this.p.length; i++) if (this.cum[i] > s0 + 1e-6 && this.cum[i] < s1 - 1e-6) out.push(this.p[i]);
    out.push(this.at(s1));
    return new Poly(out.map((q) => ({ x: q.x, z: q.z })));
  }
  reversed() { return new Poly(this.p.slice().reverse()); }
}

