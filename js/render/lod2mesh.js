import { surveyFront } from './survey-front.js';
import * as THREE from 'three';
import { facadeColour, facadeGroup, facadeLevels } from '../core/tiles.js';
import { hyp } from '../core/util.js';
import { clipLine } from './placement.js';

export class GeoB {
  constructor() {
    this.useSeed = false;
    this.pos = [];
    this.uv = [];
    this.col = [];
    this.idx = [];
    this.n = 0;
    this.c = new THREE.Color();
    this.sd = [];
    this.seed = 0;
  }
  v(p, u, w) {
    this.pos.push(p[0], p[1], p[2]);
    this.uv.push(u, w);
    this.col.push(this.c.r, this.c.g, this.c.b);
    this.sd.push(this.seed);
    return this.n++;
  }
  color(hex, k) {
    this.c.setHex(hex);
    if (k) this.c.multiplyScalar(k);
    return this;
  }
  quad(a, b, c, d, u, w) {
    u = u == null ? 1 : u;
    w = w == null ? 1 : w;
    const i = this.v(a, 0, 0);
    this.v(b, u, 0);
    this.v(c, u, w);
    this.v(d, 0, w);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  quadUV(a, b, c, d, u0, v0, u1, v1) {
    const i = this.v(a, u0, v0);
    this.v(b, u1, v0);
    this.v(c, u1, v1);
    this.v(d, u0, v1);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  tri(a, b, c) {
    const i = this.v(a, 0, 0);
    this.v(b, 1, 0);
    this.v(c, 0.5, 1);
    this.idx.push(i, i + 1, i + 2);
  }
  box(P, la0, la1, lf0, lf1, y0, y1) {
    const p = (a, f, y) => P(a, f, y);
    this.quad(p(la0, lf1, y0), p(la1, lf1, y0), p(la1, lf1, y1), p(la0, lf1, y1));
    this.quad(p(la1, lf0, y0), p(la0, lf0, y0), p(la0, lf0, y1), p(la1, lf0, y1));
    this.quad(p(la0, lf0, y0), p(la0, lf1, y0), p(la0, lf1, y1), p(la0, lf0, y1));
    this.quad(p(la1, lf1, y0), p(la1, lf0, y0), p(la1, lf0, y1), p(la1, lf1, y1));
    this.quad(p(la0, lf1, y1), p(la1, lf1, y1), p(la1, lf0, y1), p(la0, lf0, y1));
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    if (this.useSeed) g.setAttribute('envSeed', new THREE.Float32BufferAttribute(this.sd, 1));
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
}

export function corners(a) {
  const out = [];
  for (let i = 0; i + 2 < a.length; i += 3) out.push([a[i], a[i + 1], a[i + 2]]);
  return out;
}
export function facing(p) {
  const n = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    n.x += (a[1] - b[1]) * (a[2] + b[2]);
    n.y += (a[2] - b[2]) * (a[0] + b[0]);
    n.z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const L = Math.hypot(n.x, n.y, n.z) || 1;
  return { x: n.x / L, y: Math.abs(n.y / L), z: n.z / L };
}
export function fill(g, p, flat, uv, view) {
  const faces = THREE.ShapeUtils.triangulateShape(
    flat.map(([a, b]) => new THREE.Vector2(a, b)),
    [],
  );
  const shell = view?.shell;
  if (shell) {
    const start = shell.n;
    for (const q of p) shell.v(q[0], q[1], q[2], g.c);
    for (const f of faces) shell.idx.push(start + f[0], start + f[1], start + f[2]);
  }
  if (view?.detail === false) return;
  const base = g.n;
  p.forEach((q, i) => g.v(q, uv[i][0], uv[i][1]));
  for (const f of faces) g.idx.push(base + f[0], base + f[1], base + f[2]);
}

export function wallSeed(b, a, f) {
  const s = Math.sin(b.x * 12.9898 + b.z * 78.233 + a * 3.17 + f * 7.71) * 43758.5453;
  return s - Math.floor(s);
}

export const WALL_COLOURS = [
  0xf0e8d6, 0xe9dcc0, 0xe2d3b4, 0xf3f0e8, 0xd6dadb, 0xe8cfb4, 0xdcc0a8, 0xead9a8, 0xd0d6c6, 0xe4e0d4, 0xd2c4b0,
  0xdedad0, 0xe0b9a4, 0xc6d0d6, 0xeee4c8, 0xd9c6a4, 0xf1ece2, 0xd3a892, 0xe6e2da, 0xcfcac0,
];
export const TOWER = { height: 44, area: 260 };
export const TOWER_COLOURS = [0x6f8798, 0x8fa3ae, 0x4f6474, 0x7d8f92, 0xa9b4b8, 0x5a6f86, 0x8a8f8e, 0x6b7f7a];
export const ROOF_COLOURS = [0x8c4738, 0x763b2f, 0x44484e, 0x6c483b, 0x944f3b, 0x383c42, 0x4d5157];
export const GLOW_KINDS = { win: 'win', winS: 'win', brick: 'win', shop: 'shop', glass: 'win' };
export const FLAT_TOP = [0x77797b, 0x6d7074, 0x85878a, 0x7c7b76];
export const HALL_WALLS = [0x9aa3aa, 0xa9ada9, 0xa39f94, 0x87929b, 0xb4b6b2, 0x929a8f, 0xb9b4a6];
export const LOD2_KINDS = ['win', 'winS', 'brick', 'shop', 'roof', 'plain', 'clad', 'wire', 'hedge', 'glass'];

export function lod2Set() {
  return Object.fromEntries(LOD2_KINDS.map((k) => [k, new GeoB()]));
}

function ceiling(G, p, view) {
  if (!p.length || p[0][1] <= 0 || !p.every((q) => q[1] === p[0][1])) return false;
  G.plain.color(0xbab5a8);
  fill(
    G.plain,
    p,
    p.map((q) => [q[0], q[2]]),
    view?.detail !== false && p.map(() => [0, 0]),
    view,
  );
  return true;
}

function compatibleRows(levels, rise) {
  return levels && rise >= levels * 2.45 && rise <= levels * 4.5;
}

export function meshPart(G, rec, wallC, roofC, view, flag = 0) {
  const detail = view?.detail !== false;
  const observed = facadeColour(flag);
  const levels = facadeLevels(flag);
  const [use, [x, z, hl, hw, ang], packedWalls, packedRoofs] = rec;
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const unpack = (a) => {
    const out = [];
    for (let i = 0; i + 2 < a.length; i += 3) out.push(x + a[i] / 10, a[i + 1] / 10, z + a[i + 2] / 10);
    return out;
  };
  const walls = packedWalls.map(unpack);
  const roofs = packedRoofs.map(unpack);
  const group = facadeGroup(flag);
  const identity = group ? { x: group, z: 0 } : { x, z };
  const hash = (k) => wallSeed(identity, k, 1);
  const pickOf = (list, k) => list[Math.floor(hash(k) * list.length)];
  if (use === 's') {
    sitePart(walls, roofs, G, view);
    return null;
  }
  if (Math.min(hl, hw) < 0.85) {
    hallPart(walls, roofs, G, observed ?? pickOf(wallC, 2), 0, pickOf(FLAT_TOP, 6), 0x999590, view);
    return null;
  }
  if (4 * hl * hw >= TOWER.area && walls.some((w) => corners(w).some((q) => q[1] >= TOWER.height))) {
    towerPart(walls, roofs, G, observed ?? pickOf(TOWER_COLOURS, 1), hash(0), view);
    return null;
  }
  const hall = use !== 'r' && hl * hw > 110;
  if (hall) {
    hallPart(
      walls,
      roofs,
      G,
      observed ?? pickOf(HALL_WALLS, 1),
      use === 'i' ? 0 : 9,
      pickOf(FLAT_TOP, 6),
      null,
      view,
      levels,
    );
    return null;
  }
  const shade = 0.92 + hash(3) * 0.12;
  const style =
    observed == null && hash(7) < (use === 'r' ? 0.075 : 0.05)
      ? 'brick'
      : use === 'r' && hash(5) < 0.28
        ? 'winS'
        : 'win';
  const g = G[style];
  const wc = observed ?? (style === 'brick' ? pickOf([0xd8c8be, 0xceb8aa, 0xc3aea1, 0xe0d1c5], 2) : pickOf(wallC, 2));
  g.color(wc, shade);
  g.seed = hash(0);
  const part = { x, z, hl, hw, c, s, use, hash, wc, shade, fronts: [] };
  const profile = view?.frontages?.[x + ',' + z];
  for (const w of walls) {
    const p = corners(w);
    if (ceiling(G, p, view)) continue;
    const n = facing(p);
    const h = Math.hypot(n.x, n.z) || 1;
    const ux = -n.z / h;
    const uz = n.x / h;
    const t = p.map((q) => q[0] * ux + q[2] * uz);
    const flat = p.map((q, i) => [t[i], q[1]]);
    if (
      profile &&
      surveyFront(
        G,
        view,
        profile,
        p.filter((q) => q[1] < 0),
        n,
        Math.min(...p.filter((q) => q[1] > 0).map((q) => q[1])),
      )
    ) {
      G.plain.color(profile.wall);
      fill(G.plain, p, flat, detail && p.map(() => [0, 0]), view);
      continue;
    }
    if (!detail) {
      fill(g, p, flat, null, view);
      continue;
    }
    const t0 = Math.min(...t);
    const L = Math.max(0.1, Math.max(...t) - t0);
    const bayStep = 2.65 + hash(8) * 0.7;
    const nu = Math.max(1, Math.round(L / bayStep));
    const tops = p.filter((q) => q[1] > 0).map((q) => q[1]);
    const top = tops.length ? Math.min(...tops) : 3;
    const known = compatibleRows(levels, top - 0.3) && p.some((q) => q[1] < 0);
    const floors = known ? levels : Math.max(1, Math.round((top - 0.3) / 3));
    const fh = Math.max(known ? 2.45 : 2.6, (top - 0.3) / floors);
    fill(
      g,
      p,
      flat,
      p.map((q, i) => [(((t[i] - t0) / L) * nu) / 2, (q[1] - 0.3) / fh / 2]),
      view,
    );
    const foot = p.filter((q) => q[1] < 0);
    if (foot.length !== 2 || L < 2) continue;
    const [A, B] = foot[0][0] * ux + foot[0][2] * uz <= foot[1][0] * ux + foot[1][2] * uz ? foot : [foot[1], foot[0]];
    const ox = (n.x / h) * 0.025;
    const oz = (n.z / h) * 0.025;
    const historic = use === 'r' && floors >= 3 && L < 26 && hash(11) < 0.65;
    const plinthH = historic ? 0.92 : 0.44;
    const plinthC = historic && hash(12) < 0.55 ? 0x9c6e5c : 0x7e7a72;
    G.plain.color(plinthC, shade);
    G.plain.quad(
      [A[0] + ox, -0.3, A[2] + oz],
      [B[0] + ox, -0.3, B[2] + oz],
      [B[0] + ox, plinthH, B[2] + oz],
      [A[0] + ox, plinthH, A[2] + oz],
    );
    if (historic && L >= 5 && top >= 7) {
      const bx = (n.x / h) * 0.09;
      const bz = (n.z / h) * 0.09;
      const bandY = 0.3 + fh;
      G.plain.color(hash(12) < 0.55 ? 0xb58f7d : 0xc8c2b6, shade);
      G.plain.quad(
        [A[0] + bx, bandY - 0.11, A[2] + bz],
        [B[0] + bx, bandY - 0.11, B[2] + bz],
        [B[0] + bx, bandY + 0.08, B[2] + bz],
        [A[0] + bx, bandY + 0.08, A[2] + bz],
      );
      G.plain.quad(
        [A[0] + bx * 1.4, top - 0.34, A[2] + bz * 1.4],
        [B[0] + bx * 1.4, top - 0.34, B[2] + bz * 1.4],
        [B[0] + bx * 1.4, top - 0.12, B[2] + bz * 1.4],
        [A[0] + bx * 1.4, top - 0.12, A[2] + bz * 1.4],
      );
    }
    if (L >= 4 && top >= 2.5) part.fronts.push({ A, B, nx: n.x / h, nz: n.z / h, ux, uz, L, nu, floors, fh, top });
  }
  const tile = pickOf(roofC, 4);
  for (const r of roofs) {
    const p = corners(r);
    const n = facing(p);
    const flat = p.map((q) => [q[0], q[2]]);
    if (n.y > 0.97) {
      G.plain.color(pickOf(FLAT_TOP, 6), shade);
      fill(G.plain, p, flat, detail && p.map(() => [0, 0]), view);
      if (!detail) continue;
      G.plain.color(pickOf(wallC, 2), shade * 0.97);
      for (let i = 0; i < p.length; i++) {
        const a = p[i];
        const b = p[(i + 1) % p.length];
        G.plain.quad(a, b, [b[0], b[1] + 0.4, b[2]], [a[0], a[1] + 0.4, a[2]]);
      }
      continue;
    }
    const h = Math.hypot(n.x, n.z) || 1;
    const dx = n.x / h;
    const dz = n.z / h;
    if (detail && use === 'r' && !part.chimney && hash(9) < 0.6) {
      part.chimney = true;
      const v = p.reduce((m, q) => (q[1] > m[1] ? q : m), p[0]);
      const cx = p.reduce((m, q) => m + q[0], 0) / p.length;
      const cz = p.reduce((m, q) => m + q[2], 0) / p.length;
      const kx = v[0] + (cx - v[0]) * 0.3;
      const kz = v[2] + (cz - v[2]) * 0.3;
      G.plain.color(hash(10) < 0.5 ? 0x8a4a3a : 0x6f6b66);
      G.plain.box((a, f, y) => [kx + a, y, kz + f], -0.28, 0.28, -0.28, 0.28, v[1] - 1.2, v[1] + 0.7);
      G.plain.color(0x3a3a3a);
      G.plain.box((a, f, y) => [kx + a, y, kz + f], -0.33, 0.33, -0.33, 0.33, v[1] + 0.7, v[1] + 0.82);
    }
    G.roof.color(tile, 0.8 + 0.2 * Math.abs(dx * 0.6 + dz * 0.8));
    fill(
      G.roof,
      p,
      flat,
      detail && p.map((q) => [(q[0] * -dz + q[2] * dx) / 2.2, (q[0] * dx + q[2] * dz) / n.y / 1.6]),
      view,
    );
  }
  return part;
}

function towerPart(walls, roofs, G, colour, seed, view) {
  const g = G.glass;
  g.seed = seed;
  for (const w of walls) {
    const p = corners(w);
    if (ceiling(G, p, view)) continue;
    const n = facing(p);
    const h = Math.hypot(n.x, n.z) || 1;
    const along = p.map((q) => (q[0] * -n.z + q[2] * n.x) / h);
    const from = Math.min(...along);
    const span = Math.max(0.1, Math.max(...along) - from);
    const bays = Math.max(1, Math.round(span / 2.7));
    g.color(colour, 0.94 + 0.1 * Math.abs(n.x / h));
    fill(
      g,
      p,
      p.map((q, i) => [along[i], q[1]]),
      p.map((q, i) => [(((along[i] - from) / span) * bays) / 2, q[1] / 3.7 / 2]),
      view,
    );
  }
  G.plain.color(0x5c6165);
  for (const r of roofs) {
    const p = corners(r);
    fill(
      G.plain,
      p,
      p.map((q) => [q[0], q[2]]),
      view?.detail !== false && p.map(() => [0, 0]),
      view,
    );
  }
}

export function sitePart(walls, roofs, G, view) {
  hallPart(walls, roofs, G, 0xd2d6d9, 2, 0x55595d, 0xe4e4e2, view);
}
export function hallPart(walls, roofs, G, wallColour, ribbons, roofColour, parapet, view, levels = 0) {
  const detail = view?.detail !== false;
  const g = G.plain;
  const clad = !parapet && !ribbons;
  for (const w of walls) {
    const p = corners(w);
    if (ceiling(G, p, view)) continue;
    const n = facing(p);
    const h = Math.hypot(n.x, n.z) || 1;
    const flat = p.map((q) => [(q[0] * -n.z + q[2] * n.x) / h, q[1]]);
    const widths = flat.map((q) => q[0]);
    const ys = flat.map((q) => q[1]);
    const x0 = Math.min(...widths);
    const y0 = Math.min(...ys);
    const span = Math.max(...widths) - x0;
    const rise = Math.max(...ys) - y0;
    if (ribbons > 2 && span >= 2.4 && rise >= 2.8) {
      const facade = G.win;
      const bays = Math.max(1, Math.round(span / 2.35));
      const floors = y0 < 0 && compatibleRows(levels, rise) ? levels : Math.max(1, Math.round(rise / 3.45));
      facade.seed = wallSeed({ x: p[0][0], z: p[0][2] }, 0, 1);
      facade.color(wallColour, 1.35);
      fill(
        facade,
        p,
        flat,
        detail && flat.map(([u, v]) => [((u - x0) * bays) / (2 * span), ((v - y0) * floors) / (2 * rise)]),
        view,
      );
      if (detail && y0 < 0) {
        const base = p.filter((q) => q[1] < 0);
        if (base.length === 2) {
          const at = (a, y) => [a[0] + 0.035 * n.x, y, a[2] + 0.035 * n.z];
          g.color(0x696b6c);
          g.quad(at(base[0], -0.3), at(base[1], -0.3), at(base[1], 0.42), at(base[0], 0.42));
        }
      }
      continue;
    }
    const wg = clad ? G.clad : g;
    wg.color(wallColour);
    fill(wg, p, flat, detail && flat.map(([u, v]) => [u / 1.2, v / 3]), view);
    if (!detail) continue;
    const foot = p.filter((q) => q[1] < 0);
    if (foot.length !== 2) continue;
    const top = Math.min(...p.filter((q) => q[1] > 0).map((q) => q[1]));
    const [A, B] = foot;
    const L = Math.hypot(B[0] - A[0], B[2] - A[2]);
    if (L < 3 || top < 3) continue;
    const ox = (n.x / h) * 0.04;
    const oz = (n.z / h) * 0.04;
    const at = (t, y) => [A[0] + ((B[0] - A[0]) * t) / L + ox, y, A[2] + ((B[2] - A[2]) * t) / L + oz];
    g.color(0x34404a);
    for (let y = 0.95, k = 0; k < ribbons && y + 1.5 < top - 0.5; y += 3.3, k++)
      g.quad(at(0.6, y), at(L - 0.6, y), at(L - 0.6, y + 1.5), at(0.6, y + 1.5));
    g.color(wallColour, 0.8);
    g.quad(at(0, -0.3), at(L, -0.3), at(L, 0.5), at(0, 0.5));
    for (let t = 5; t < L - 1; t += 5)
      g.quad(at(t - 0.04, 0.5), at(t + 0.04, 0.5), at(t + 0.04, top), at(t - 0.04, top));
    g.color(wallColour, 0.88);
    g.quad(at(0, top - 0.35), at(L, top - 0.35), at(L, top), at(0, top));
  }
  for (const r of roofs) {
    const p = corners(r);
    const pitched = facing(p).y < 0.97;
    g.color(roofColour, pitched ? 1.15 : 1);
    fill(
      g,
      p,
      p.map((q) => [q[0], q[2]]),
      detail && p.map(() => [0, 0]),
      view,
    );
    if (pitched || !detail) continue;
    g.color(parapet || wallColour, parapet ? 1 : 0.9);
    for (let i = 0; i < p.length; i++) {
      const a = p[i];
      const b = p[(i + 1) % p.length];
      g.quad(a, b, [b[0], b[1] + 0.45, b[2]], [a[0], a[1] + 0.45, a[2]]);
    }
  }
}

export function groundAreas(Gof, ground) {
  const LEVEL = {
    yard: [0x6e6c66, -0.05],
    green: [0x5e7645, -0.045],
    wood: [0x445a33, -0.04],
    water: [0x466578, -0.035],
    pitch: [0x52753f, -0.03],
    parking: [0x56595e, -0.025],
  };
  const edge = { yard: 0x7d7b76, parking: 0x8e8b84 };
  const pts = (a) => {
    const out = [];
    for (let i = 0; i + 1 < a.length; i += 2) out.push([a[i], a[i + 1]]);
    return out;
  };
  const strip = (g, a, b, w, y) => {
    const L = hyp(b[0] - a[0], b[1] - a[1]) || 1;
    const rx = (-(b[1] - a[1]) / L) * (w / 2);
    const rz = ((b[0] - a[0]) / L) * (w / 2);
    g.quad([a[0] - rx, y, a[1] - rz], [b[0] - rx, y, b[1] - rz], [b[0] + rx, y, b[1] + rz], [a[0] + rx, y, a[1] + rz]);
  };
  const woods = [];
  for (const [kind, [colour, y]] of Object.entries(LEVEL))
    for (const flat of ground[kind] || []) {
      const poly = pts(flat);
      if (poly.length < 3) continue;
      const g = Gof(poly[0][0], poly[0][1]).plain;
      g.color(colour);
      fill(
        g,
        poly.map(([x, z]) => [x, y, z]),
        poly,
        poly.map(() => [0, 0]),
      );
      if (edge[kind]) {
        g.color(edge[kind]);
        for (let i = 0; i < poly.length; i++) strip(g, poly[i], poly[(i + 1) % poly.length], 0.3, y + 0.004);
      }
      if (kind === 'wood') woods.push(poly);
    }
  for (const { kind, width, y } of [
    { kind: 'service', width: 4.6, y: -0.016 },
    { kind: 'lane', width: 3.2, y: -0.013 },
  ])
    for (const flat of ground[kind] || []) {
      const line = pts(flat);
      const g = Gof(line[0][0], line[0][1]).plain;
      g.color(0x55585c);
      for (let i = 1; i < line.length; i++) {
        strip(g, line[i - 1], line[i], width, y);
      }
    }
  return woods;
}

export function groundLines(Gof, ground, clearOf) {
  const pts = (a) => {
    const out = [];
    for (let i = 0; i + 1 < a.length; i += 2) out.push([a[i], a[i + 1]]);
    return out;
  };
  const run = (kind, width, draw) => {
    const clear = clearOf(width);
    for (const flat of ground[kind] || [])
      for (const [a, b] of clipLine(pts(flat), clear)) {
        const L = hyp(b[0] - a[0], b[1] - a[1]);
        const ux = (b[0] - a[0]) / L;
        const uz = (b[1] - a[1]) / L;
        const H = (u, f, y) => [a[0] + ux * u - uz * f, y, a[1] + uz * u + ux * f];
        draw(Gof(a[0], a[1]), L, H, a);
      }
  };
  run('wall', 0.25, (G, L, H) => {
    G.plain.color(0xb8b1a4);
    G.plain.box(H, 0, L, -0.125, 0.125, 0, 1.6);
  });
  run('fence', 0.05, (G, L, H) => {
    G.plain.color(0x3a4239);
    const posts = Math.max(1, Math.round(L / 2.5));
    for (let k = 0; k <= posts; k++) {
      const u = (L * k) / posts;
      G.plain.box(H, u - 0.03, u + 0.03, -0.03, 0.03, 0, 1.65);
    }
    G.plain.box(H, 0, L, -0.015, 0.015, 1.56, 1.6);
    G.wire.color(0xffffff);
    G.wire.quadUV(H(0, 0, 0.05), H(L, 0, 0.05), H(L, 0, 1.56), H(0, 0, 1.56), 0, 0.05, L, 1.56);
  });
  run('hedge', 0.8, (G, L, H, a) => {
    const g = G.hedge;
    const T = 1.25;
    const top = 1.3;
    const shoulder = 1.05;
    const side = 0.4;
    const crown = 0.26;
    g.color(0xe6f2dc, 0.9 + wallSeed({ x: a[0], z: a[1] }, 5, 5) * 0.15);
    for (const sd of [-1, 1]) {
      g.quadUV(
        H(0, sd * side, 0),
        H(L, sd * side, 0),
        H(L, sd * side, shoulder),
        H(0, sd * side, shoulder),
        0,
        0,
        L / T,
        shoulder / T,
      );
      g.quadUV(
        H(0, sd * side, shoulder),
        H(L, sd * side, shoulder),
        H(L, sd * crown, top),
        H(0, sd * crown, top),
        0,
        shoulder / T,
        L / T,
        top / T,
      );
    }
    g.quadUV(H(0, -crown, top), H(L, -crown, top), H(L, crown, top), H(0, crown, top), 0, 0, L / T, (2 * crown) / T);
    for (const u of [0, L]) {
      g.quadUV(
        H(u, -side, 0),
        H(u, side, 0),
        H(u, side, shoulder),
        H(u, -side, shoulder),
        0,
        0,
        (2 * side) / T,
        shoulder / T,
      );
      g.quadUV(
        H(u, -side, shoulder),
        H(u, side, shoulder),
        H(u, crown, top),
        H(u, -crown, top),
        0,
        shoulder / T,
        (2 * side) / T,
        top / T,
      );
    }
  });
}

export const LOOKS = {
  klein: {
    floors: 0,
    width: 1,
    gap: 1,
    front: 1,
    shops: 0.7,
    timber: 0,
    flat: 0,
    roofK: 1,
    trees: 1,
    walls: null,
    roofs: null,
  },
  alt: {
    floors: 1,
    width: 0.72,
    gap: 0.12,
    front: 0.15,
    shops: 0.85,
    midShops: 0.35,
    timber: 0.55,
    flat: 0,
    roofK: 1.45,
    trees: 0.35,
    walls: [0xf3e7cf, 0xead2a8, 0xe6c49a, 0xf4eee2, 0xd9b39c, 0xe9c4a4, 0xf0dc9c, 0xcfa98a, 0xe8d8bc],
    roofs: [0x9a4636, 0x84392c, 0xa4533a, 0x8c3f30, 0x7a3a2c],
  },
  dorf: {
    floors: -1,
    width: 1.12,
    gap: 2.4,
    front: 1.9,
    shops: 0.2,
    timber: 0.22,
    flat: 0,
    roofK: 1.25,
    trees: 2.2,
    walls: [0xf6f2e9, 0xf3ecdc, 0xe6e1d6, 0xd8c8b0, 0xead9b6],
    roofs: [0x84392c, 0x55555c, 0x3f4247, 0x7a4c3c],
    brick: 0.45,
  },
  gewerbe: {
    floors: -1,
    maxFloors: 2,
    width: 2.1,
    gap: 1.3,
    front: 1.7,
    shops: 0,
    timber: 0,
    flat: 1,
    roofK: 1,
    trees: 0.3,
    walls: [0xc9ced3, 0xb7c0c8, 0xd8dcdf, 0x9fb0bd, 0xe1e3e4, 0xa9b4bb],
    roofs: [0x55555c],
  },
  vorstadt: {
    floors: 0,
    maxFloors: 2,
    width: 1.05,
    gap: 1.7,
    front: 1.45,
    shops: 0.35,
    timber: 0,
    flat: 0.65,
    roofK: 0.8,
    trees: 1.3,
    walls: [0xf7f7f4, 0xeceeee, 0xe1e4e6, 0xd6d9d6, 0xf2efe8, 0xc9ccc8],
    roofs: [0x3f4247, 0x55555c, 0x2e3134],
  },
};
