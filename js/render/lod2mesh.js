import { surveyFront } from './survey-front.js';
import {
  between,
  frontBands,
  gableOutline,
  houseLook,
  isHouse,
  trimCode,
  windowAxes,
  windowStrips,
} from './house-front.js';
import { KIND, agedFront, churchRows, houseKind, houseWall, isPalace } from './house-age.js';
import * as THREE from 'three';
import { facadeColour, facadeGroup, facadeLevels } from '../core/tiles.js';
import { hyp, addAll } from '../core/util.js';
import { clipLine } from './placement.js';
import { GLAZING, glazingCode } from './shell-windows.js';
import { FACADE_ROWS, FLAT, PLASTER, TILED, facadeBytes, facadeLook, neighbourTone } from './facades.js';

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
    this.st = [];
    this.style = null;
    this.far = null;
    this.glazing = GLAZING.none;
    this.trim = 0;
    this.trims = [];
  }
  v(p, u, w) {
    this.pos.push(p[0], p[1], p[2]);
    this.uv.push(u, w);
    this.col.push(this.c.r, this.c.g, this.c.b);
    this.sd.push(this.seed);
    if (this.style) addAll(this.st, this.style);
    if (this.trim) this.trims[this.n] = this.trim;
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
    if (this.style) g.setAttribute('style', new THREE.Uint8BufferAttribute(this.st, 4, true));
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
    for (const q of p) shell.v(q[0], q[1], q[2], g.far || g.c, g.glazing);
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

export const WALL_COLOURS = PLASTER;
export const TOWER = { height: 44, area: 260 };
export const TOWER_COLOURS = [0x6f8798, 0x8fa3ae, 0x4f6474, 0x7d8f92, 0xa9b4b8, 0x5a6f86, 0x8a8f8e, 0x6b7f7a];
export const ROOF_COLOURS = TILED;
export const GLOW_KINDS = { win: 'win', shop: 'shop', glass: 'win' };
export const LOD2_KINDS = ['win', 'shop', 'roof', 'plain', 'wire', 'hedge', 'glass'];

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

function compatibleRows(levels, rise, highest = 4.5) {
  return levels && rise >= levels * 2.45 && rise <= levels * highest;
}

const FAR_TONE = 0.86;
const EAVES = 0.42;
const GUTTER = 0.13;

function polygonOf(ring) {
  const p = corners(ring);
  const n = facing(p);
  const h = Math.hypot(n.x, n.z) || 1;
  let top = Infinity;
  let peak = 0;
  for (const q of p) {
    if (q[1] > 0) top = Math.min(top, q[1]);
    peak = Math.max(peak, q[1]);
  }
  return { p, n, nx: n.x / h, nz: n.z / h, top: Number.isFinite(top) ? top : 3, peak };
}

export function meshPart(G, rec, wallC, roofC, view, flag = 0) {
  const detail = view?.detail !== false;
  const observed = facadeColour(flag);
  const levels = facadeLevels(flag);
  const [use, [x, z, hl, hw, ang], packedWalls, packedRoofs, code = 0] = rec;
  const kind = houseKind(code);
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
  const palette = wallC === PLASTER ? null : wallC;
  if (use === 's') {
    sitePart(walls, roofs, G, view);
    return null;
  }
  if (Math.min(hl, hw) < 0.85) {
    const colour = observed ?? neighbourTone(palette || PLASTER, identity.x, identity.z);
    hallPart(walls, roofs, G, colour, 0, pickOf(FLAT, 6), 0x999590, view);
    return null;
  }
  if (
    kind < KIND.church &&
    4 * hl * hw >= TOWER.area &&
    walls.some((w) => corners(w).some((q) => q[1] >= TOWER.height))
  ) {
    towerPart(walls, roofs, G, observed ?? pickOf(TOWER_COLOURS, 1), hash(0), view);
    return null;
  }
  const faces = walls.map(polygonOf);
  const tops = roofs.map(polygonOf);
  const pitched = tops.some((r) => r.n.y <= 0.97);
  const height = faces.reduce((m, f) => Math.max(m, f.top), 0) || 3;
  const profile = view?.frontages?.[x + ',' + z];
  const street = faces[houseWall(code) - 1];
  const facts = isHouse(profile)
    ? profile
    : kind && !profile
      ? agedFront(kind, {
          x: identity.x,
          z: identity.z,
          width: street && widthOf(street),
          top: street?.top ?? height,
          fall: street && slopeTo(tops, street),
          hash,
          observed,
          levels: compatibleRows(levels, (street?.top ?? height) - 0.3, isPalace(kind) ? 7 : 4.5) ? levels : 0,
        })
      : null;
  const usual = facadeLook({
    use,
    x: identity.x,
    z: identity.z,
    area: 4 * hl * hw,
    width: 2 * Math.min(hl, hw),
    top: height,
    pitched,
    hash,
    observed,
    walls: palette,
    grouped: group > 0,
  });
  const look = facts ? houseLook(usual, facts) : usual;
  const shade = 0.95 + hash(3) * 0.08;
  const part = { x, z, hl, hw, c, s, use, hash, wc: look.colour, shade, facts, fronts: [] };
  part.front = facts?.normal ? streetFace(faces, facts.normal) : facts && !facts.church && street;
  houseWalls(G, faces, look, part, { levels, height, detail, view, profile });
  houseRoofs(G, tops, look, part, {
    tile: facts?.roof ?? neighbourTone(roofC, identity.x + 31, identity.z + 17),
    detail,
    view,
    pickOf,
  });
  if (part.street) houseCrown(G, tops, look, part, { detail, view });
  G.win.trim = 0;
  return look.big ? null : part;
}

function storeyHeight(levels, height, storey) {
  const rise = height - 0.3;
  if (compatibleRows(levels, rise)) return Math.max(2.45, rise / levels);
  return Math.max(2.6, rise / Math.max(1, Math.round(rise / storey)));
}

const facesStreet = ({ nx, nz }, normal) => nx * normal[0] + nz * normal[1] > 0.9;

function widthOf({ p, nx, nz }) {
  const t = p.map((q) => q[0] * -nz + q[2] * nx);
  return Math.max(...t) - Math.min(...t);
}

const roofOver = (tops, { nx, nz }) => tops.find((r) => r.n.y <= 0.97 && facesStreet(r, [nx, nz]));

function slopeTo(tops, face) {
  const roof = roofOver(tops, face);
  return roof ? Math.hypot(roof.n.x, roof.n.z) / roof.n.y : 0;
}

function streetFace(faces, normal) {
  let best = null;
  for (const face of faces)
    if (facesStreet(face, normal) && face.p.some((q) => q[1] < 0) && !(best && widthOf(best) >= widthOf(face)))
      best = face;
  return best;
}

function panel(g, points, whole, strips, rowOf, { detail, view }) {
  const draw = (list, into) => {
    for (const { from, to, u0, u1 } of list) {
      const piece = between(points, (q) => q[3], from, to);
      if (piece.length < 3) continue;
      const u = (t) => u0 + ((t - from) / (to - from)) * (u1 - u0);
      const flat = piece.map((q) => [-q[3], q[1]]);
      fill(g, piece, flat, into.detail && piece.map((q) => [u(q[3]), rowOf(q[1])]), into);
    }
  };
  if (view?.shell) draw(whole, { shell: view.shell, detail: false });
  if (detail) draw(strips, { detail });
}

function knownFront(G, face, look, part, { fh, detail, view }) {
  const g = G.win;
  const { facts } = part;
  const { p, nx, nz, top } = face;
  const right = p.map((q) => q[0] * nz - q[2] * nx);
  const left = Math.min(...right);
  const width = Math.max(...right) - left;
  const axes = Array.isArray(facts.axes) ? windowAxes(width, facts.axes) : null;
  const count = axes ? axes.at.length : facts.axes || Math.max(1, Math.round(width / 2.9));
  const even = [{ from: 0, to: width, u0: 0, u1: count }];
  const points = p.map((q, i) => [...q, right[i] - left]);
  const style = facadeBytes(look, facts.floors, count);
  part.street = { ...face, left, width, fh };
  for (const { from, to, colour, open } of frontBands(look, facts, top, fh)) {
    const band = between(points, (q) => q[1], from, to);
    const wide = Math.max(2, Math.round(width / 2.9));
    const whole = open ? [{ from: 0, to: width, u0: 0, u1: wide }] : even;
    g.color(colour, part.shade);
    g.far.copy(g.c).multiplyScalar(FAR_TONE);
    g.style = open ? facadeBytes(look, facts.floors, wide) : style;
    panel(g, band, whole, !open && axes ? windowStrips(width, axes) : whole, (y) => (y - 0.3) / fh, { detail, view });
  }
  g.color(look.colour, part.shade);
  g.far.copy(g.c).multiplyScalar(FAR_TONE);
  return { nu: count, cols: axes?.at.map((t) => t - width / 2), cell: axes?.cell };
}

function houseCrown(G, tops, look, part, { detail, view }) {
  const { facts, street } = part;
  const { gable, dormers = 0 } = facts;
  if (!gable && !dormers) return;
  const { nx, nz, top, left, width } = street;
  const fall = slopeTo(tops, street);
  const tile = facts.roof ?? 0x4a4643;
  const [q] = street.p;
  const depthOf = q[0] * nx + q[2] * nz;
  const put = (middle, shape, { back, low, windows, colour }) => {
    const reach = Math.min(5, Math.max(1.2, shape.height / Math.max(0.35, fall)));
    const at = (o, d) => {
      const [a, y] = o;
      const t = left + middle + a;
      return [t * nz + (depthOf - d) * nx, low + y, (depthOf - d) * nz - t * nx];
    };
    const outline = gableOutline(shape);
    const g = G.win;
    const half = shape.width / 2;
    const rise = shape.height * 1.02;
    const axes = windowAxes(shape.width, [windows]);
    g.color(colour, part.shade);
    g.far.copy(g.c).multiplyScalar(FAR_TONE);
    g.style = facadeBytes({ upper: look.upper, ground: look.upper }, 40, windows);
    const points = outline.map((o) => [...at(o, back - 0.03), o[0] + half]);
    const whole = [{ from: 0, to: shape.width, u0: 0, u1: 0 }];
    panel(g, points, whole, windowStrips(shape.width, axes), (y) => 2 + (y - low) / rise, { detail, view });
    for (let i = 0; i + 1 < outline.length; i++) {
      const [a, b] = [outline[i], outline[i + 1]];
      const upright = Math.abs(a[0] - b[0]) < 0.01;
      const over = upright ? 0 : 0.12;
      const quad = [at(a, back - over), at(b, back - over), at(b, back + reach), at(a, back + reach)];
      const g = upright ? G.plain : G.roof;
      g.color(upright ? colour : tile, upright ? 0.74 : 0.9);
      const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const flat = [
        [0, 0],
        [-length, 0],
        [-length, reach],
        [0, reach],
      ];
      fill(g, quad, flat, detail && flat.map(([a, d]) => (upright ? [0, 0] : [d / 2.2, a / 1.6])), view);
    }
  };
  if (gable)
    put((gable.at ?? 0.5) * width, gable, {
      back: 0,
      low: top - 0.05,
      windows: gable.windows ?? 1,
      colour: gable.slate ? tile : look.colour,
    });
  for (let i = 0; i < dormers; i++)
    put(
      ((i + 0.5) / dormers) * width,
      { width: 1.5, height: 1.75 },
      {
        back: 0.7,
        low: top + 0.7 * fall - 0.15,
        windows: 1,
        colour: tile,
      },
    );
}

function houseWalls(G, faces, look, part, { levels, height, detail, view, profile }) {
  const g = G.win;
  const { hash, shade, facts } = part;
  const street = part.front;
  const storey = facts
    ? Math.max(1, ((street?.top ?? height) - 0.3) / facts.floors)
    : storeyHeight(levels, height, look.storey || 3);
  const bayStep = look.bay || 2.65 + hash(8) * 0.7;
  const gateSide = Math.min(part.hl, part.hw) * 2 + 0.6;
  g.trim = trimCode(facts?.trim);
  g.color(look.colour, shade);
  g.far = (g.tone ||= new THREE.Color()).copy(g.c).multiplyScalar(FAR_TONE);
  g.seed = hash(0);
  for (const face of faces) {
    const { p, n, nx, nz, top, peak } = face;
    if (ceiling(G, p, view)) continue;
    const ux = -nz;
    const uz = nx;
    const t = p.map((q) => q[0] * ux + q[2] * uz);
    const flat = p.map((q, i) => [t[i], q[1]]);
    const foot = p.filter((q) => q[1] < 0);
    if (profile && !facts && !look.big && surveyFront(G, view, profile, foot, n, top)) {
      G.plain.color(profile.wall);
      fill(G.plain, p, flat, detail && p.map(() => [0, 0]), view);
      continue;
    }
    const t0 = Math.min(...t);
    const L = Math.max(0.1, Math.max(...t) - t0);
    const fh = facts?.church ? Math.max(1, top - 0.3) / churchRows(top) : storey;
    const floors = Math.max(1, Math.floor((top - 0.3) / fh + 0.15));
    const gable = peak - top > 0.9;
    const blind = L < 1.7 || (look.garage && L > gateSide) || (gable && floors >= 3 && hash(13) < 0.3);
    g.glazing = blind || facts?.church || !FACADE_ROWS[look.upper * 4][0] ? GLAZING.none : glazingCode(floors, fh);
    const known = face === street ? knownFront(G, face, look, part, { fh, detail, view }) : null;
    if (!detail) {
      if (!known) fill(g, p, flat, null, view);
      continue;
    }
    const nu = known?.nu ?? Math.max(1, Math.round(L / bayStep));
    if (!known) {
      g.style = facadeBytes(look, floors, blind ? 0 : nu, { gable, attic: gable && peak - top > 3.3 });
      fill(
        g,
        p,
        flat,
        p.map((q, i) => [((t[i] - t0) / L) * nu, (q[1] - 0.3) / fh]),
        view,
      );
    }
    if (facts?.church || foot.length !== 2 || L < (known ? 2 : 4) || top < 2.5) continue;
    const [A, B] = foot[0][0] * ux + foot[0][2] * uz <= foot[1][0] * ux + foot[1][2] * uz ? foot : [foot[1], foot[0]];
    part.fronts.push({ A, B, nx, nz, ux, uz, L, nu, floors, fh, top, ...(known && { known }) });
  }
}

function houseRoofs(G, tops, look, part, { tile, detail, view, pickOf }) {
  const { hash, shade, use } = part;
  const metal = look.big ? 0x8a9093 : null;
  for (const { p, n, nx, nz, peak } of tops) {
    const flat = p.map((q) => [q[0], q[2]]);
    if (n.y > 0.97) {
      G.plain.color(pickOf(FLAT, 6), shade);
      fill(G.plain, p, flat, detail && p.map(() => [0, 0]), view);
      if (detail) parapet(G.plain, p, look.colour);
      continue;
    }
    if (metal) {
      G.plain.color(metal, 0.86 + 0.14 * Math.abs(nx * 0.6 + nz * 0.8));
      fill(G.plain, p, flat, detail && p.map(() => [0, 0]), view);
      continue;
    }
    if (detail && use === 'r' && !part.chimney && hash(9) < 0.6) {
      part.chimney = true;
      chimney(G.plain, p, peak, hash(10) < 0.5 ? 0x8a4a3a : 0x6f6b66);
    }
    const tone = 0.8 + 0.2 * Math.abs(nx * 0.6 + nz * 0.8);
    G.roof.color(tile, tone);
    fill(
      G.roof,
      p,
      flat,
      detail && p.map((q) => [(q[0] * -nz + q[2] * nx) / 2.2, (q[0] * nx + q[2] * nz) / n.y / 1.6]),
      view,
    );
    if (detail) eaves(G, p, { nx, nz, fall: Math.hypot(n.x, n.z) / n.y, tile, tone });
  }
}

function parapet(g, p, colour) {
  for (const [low, high, tone] of [
    [0, 0.34, 0.92],
    [0.34, 0.42, 0],
  ]) {
    if (tone) g.color(colour, tone);
    else g.color(0x6f7477);
    for (let i = 0; i < p.length; i++) {
      const a = p[i];
      const b = p[(i + 1) % p.length];
      g.quad([a[0], a[1] + low, a[2]], [b[0], b[1] + low, b[2]], [b[0], b[1] + high, b[2]], [a[0], a[1] + high, a[2]]);
    }
  }
}

function chimney(g, p, peak, colour) {
  const v = p.reduce((m, q) => (q[1] > m[1] ? q : m), p[0]);
  const cx = p.reduce((m, q) => m + q[0], 0) / p.length;
  const cz = p.reduce((m, q) => m + q[2], 0) / p.length;
  const kx = v[0] + (cx - v[0]) * 0.3;
  const kz = v[2] + (cz - v[2]) * 0.3;
  const at = (a, f, y) => [kx + a, y, kz + f];
  g.color(colour);
  g.box(at, -0.28, 0.28, -0.28, 0.28, peak - 1.2, peak + 0.7);
  g.color(0x3a3a3a);
  g.box(at, -0.33, 0.33, -0.33, 0.33, peak + 0.7, peak + 0.82);
}

function eaves(G, p, { nx, nz, fall, tile, tone }) {
  const low = p.reduce((m, q) => Math.min(m, q[1]), Infinity);
  if (low < 2.2) return;
  const reach = Math.min(EAVES, 0.5 / fall);
  const drop = reach * fall;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    if (a[1] > low + 0.06 || b[1] > low + 0.06) continue;
    if (Math.hypot(b[0] - a[0], b[2] - a[2]) < 1.2) continue;
    const over = ([x, y, z]) => [x + nx * reach, y - drop, z + nz * reach];
    const under = ([x, y, z]) => [x + nx * reach, y - drop - GUTTER, z + nz * reach];
    const inner = ([x, y, z]) => [x, y - drop - GUTTER, z];
    const [oa, ob] = [over(a), over(b)];
    G.plain.color(tile, tone * 0.8);
    G.plain.quad(a, b, ob, oa);
    G.plain.color(0x7f8588);
    G.plain.quad(oa, ob, under(b), under(a));
    G.plain.color(0xcfcabd);
    G.plain.quad(under(a), under(b), inner(b), inner(a));
  }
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
    g.glazing = glazingCode(Math.max(1, Math.floor(Math.max(...p.map((q) => q[1])) / 3.7)), 3.7);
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
function hallPart(walls, roofs, G, wallColour, ribbons, roofColour, coping, view) {
  const detail = view?.detail !== false;
  const g = G.plain;
  for (const w of walls) {
    const p = corners(w);
    if (ceiling(G, p, view)) continue;
    const n = facing(p);
    const h = Math.hypot(n.x, n.z) || 1;
    const flat = p.map((q) => [(q[0] * -n.z + q[2] * n.x) / h, q[1]]);
    g.color(wallColour);
    fill(g, p, flat, detail && flat.map(([u, v]) => [u / 1.2, v / 3]), view);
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
    g.color(coping || wallColour, coping ? 1 : 0.9);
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
    walls: [0xe9e2d0, 0xe3d3ad, 0xdcd6c6, 0xcfb58c, 0xe5c4b0, 0xc3cdb9],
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
    walls: [0xe3e1da, 0xd3b27a, 0xcfd2cf, 0xd8cfbf, 0xb9c2c4, 0xefebe1, 0xd6a793, 0xc7b79d, 0xaebaa0, 0xa3a9a6],
    roofs: [0x3f4247, 0x55555c, 0x2e3134],
  },
};
