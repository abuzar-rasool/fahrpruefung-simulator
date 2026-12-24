import { rowModel } from '../js/core/cover.js';
import { roadIndex } from '../js/render/carriageways.js';
import { streetProps } from '../js/render/streetprops.js';

export const PIXEL = 1.25;
const SHEET = 128;
const FINE = 3;
const STEP = PIXEL / FINE;
const EDGE = 12;
const REACH = 4;
const GREEN = 0.22;
const DARK = 55;
const LEAST = 3.2;
const MOST = 5;
const APART = 1.8;
const AROUND = 9;
const BRIGHT = 130;
const LEAFY = 12;
const SHADOW = 0.08;
const GROVE = 4.5;
const FOOT = 0.32;
const EYE = 1.25;
const SIGHT = [12, 20, 30, 40];
const LANE = 2.6;
const TRUNK = 0.9;
const KERB = 1;
const PUSH = 3;
const LEVELS = [0, 4, 8, 12];
const CELL = 32;

export const sheetReach = REACH + AROUND + EDGE * PIXEL + 20;

export function photoSheets(x0, z0) {
  const sheets = new Map();
  const sheetOf = (v) => Math.floor(v / PIXEL / SHEET);
  return {
    x0,
    z0,
    sheets,
    want(x, z, reach) {
      for (let a = sheetOf(x - reach - x0); a <= sheetOf(x + reach - x0); a++)
        for (let b = sheetOf(z - reach - z0); b <= sheetOf(z + reach - z0); b++)
          if (!sheets.has(a + ',' + b)) sheets.set(a + ',' + b, new Uint8Array(2 * SHEET * SHEET));
    },
    fill({ w, h, channels, pixels }, left, top) {
      for (const [key, sheet] of sheets) {
        const [a, b] = key.split(',').map((v) => v * SHEET);
        for (let pz = Math.max(b, top); pz < Math.min(b + SHEET, top + h); pz++)
          for (let px = Math.max(a, left); px < Math.min(a + SHEET, left + w); px++) {
            const from = ((pz - top) * w + px - left) * channels;
            const to = 2 * ((pz - b) * SHEET + px - a);
            sheet[to] = pixels[from];
            sheet[to + 1] = pixels[from + 1];
          }
      }
    },
    get(px, pz) {
      const [a, b] = [Math.floor(px / SHEET), Math.floor(pz / SHEET)];
      const sheet = sheets.get(a + ',' + b);
      const i = 2 * ((pz - b * SHEET) * SHEET + px - a * SHEET);
      return sheet ? [sheet[i], sheet[i + 1]] : null;
    },
  };
}

function blur(from, w, h, sigma) {
  const r = Math.ceil(sigma * 2.5);
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const sum = k.reduce((a, b) => a + b, 0);
  const pass = (src, dx, dy) => {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = 0;
        for (let q = -r; q <= r; q++) {
          const u = Math.min(w - 1, Math.max(0, x + q * dx));
          const t = Math.min(h - 1, Math.max(0, y + q * dy));
          v += src[t * w + u] * k[q + r];
        }
        out[y * w + x] = v / sum;
      }
    return out;
  };
  return pass(pass(from, 1, 0), 0, 1);
}

function grow(mask, w, h, value) {
  const out = mask.slice();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mask[i] === value) continue;
      if (
        (x && mask[i - 1] === value) ||
        (x < w - 1 && mask[i + 1] === value) ||
        (y && mask[i - w] === value) ||
        (y < h - 1 && mask[i + w] === value)
      )
        out[i] = value;
    }
  return out;
}

export function distances(mask, w, h) {
  const far = 1e9;
  const line = (f, n, get, set) => {
    const v = new Int32Array(n);
    const z = new Float64Array(n + 1);
    for (let q = 0; q < n; q++) f[q] = get(q);
    let k = 0;
    z[0] = -far;
    z[1] = far;
    for (let q = 1; q < n; q++) {
      let s;
      do {
        const p = v[k];
        s = (f[q] + q * q - f[p] - p * p) / (2 * q - 2 * p);
      } while (s <= z[k] && --k >= 0);
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = far;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      set(q, (q - v[k]) ** 2 + f[v[k]]);
    }
  };
  const d = new Float64Array(w * h);
  const f = new Float64Array(Math.max(w, h));
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 1e7 : 0;
  for (let x = 0; x < w; x++)
    line(
      f,
      h,
      (y) => d[y * w + x],
      (y, v) => (d[y * w + x] = v),
    );
  for (let y = 0; y < h; y++)
    line(
      f,
      w,
      (x) => d[y * w + x],
      (x, v) => (d[y * w + x] = v),
    );
  return d.map(Math.sqrt);
}

export function fillRings(rings, w, h) {
  const mask = new Uint8Array(w * h);
  for (const ring of rings) {
    const top = Math.max(0, Math.ceil(Math.min(...ring.map((p) => p[1])) - 0.5));
    const end = Math.min(h - 1, Math.floor(Math.max(...ring.map((p) => p[1])) - 0.5));
    for (let y = top; y <= end; y++) {
      const cuts = [];
      ring.forEach(([ax, ay], i) => {
        const [bx, by] = ring[(i + 1) % ring.length];
        if (ay > y + 0.5 !== by > y + 0.5) cuts.push(ax + ((y + 0.5 - ay) * (bx - ax)) / (by - ay));
      });
      cuts.sort((a, b) => a - b);
      for (let k = 0; k + 1 < cuts.length; k += 2)
        for (let x = Math.max(0, Math.ceil(cuts[k] - 0.5)); x <= Math.min(w - 1, cuts[k + 1] - 0.5); x++)
          mask[y * w + x] = 1;
    }
  }
  return mask;
}

function streetGap(streets, x0, z0, w, h, reach) {
  const gap = new Float32Array(w * h).fill(Infinity);
  for (const { p, hw } of streets)
    for (let k = 1; k < p.length; k++) {
      const [a, b] = [p[k - 1], p[k]];
      const pad = hw + reach;
      const [ex, ez] = [b.x - a.x, b.z - a.z];
      const len2 = ex * ex + ez * ez || 1e-9;
      const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - pad - x0) / STEP));
      const i1 = Math.min(w - 1, Math.ceil((Math.max(a.x, b.x) + pad - x0) / STEP));
      const j0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - pad - z0) / STEP));
      const j1 = Math.min(h - 1, Math.ceil((Math.max(a.z, b.z) + pad - z0) / STEP));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const [x, z] = [x0 + (i + 0.5) * STEP - a.x, z0 + (j + 0.5) * STEP - a.z];
          const t = Math.max(0, Math.min(1, (x * ex + z * ez) / len2));
          const d = Math.hypot(x - ex * t, z - ez * t) - hw;
          if (d < gap[j * w + i]) gap[j * w + i] = d;
        }
    }
  return gap;
}

function leavesOf({ nir, red, light, house, w }, u, v, r) {
  let [n, bright, sum, square, around, dark] = [0, 0, 0, 0, 0, 0];
  const far = Math.ceil((r + 5) / STEP);
  for (let j = Math.max(0, v - far); j <= Math.min(w - 1, v + far); j++)
    for (let k = Math.max(0, u - far); k <= Math.min(w - 1, u + far); k++) {
      const d = Math.hypot(j - v, k - u) * STEP;
      const at = j * w + k;
      if (d < r) {
        n++;
        bright += nir[at];
        sum += red[at];
        square += red[at] ** 2;
      } else if (d < r + 5 && !house[at]) {
        around++;
        if (light[at] < DARK) dark++;
      }
    }
  const mean = sum / n;
  const leafy = (100 * Math.sqrt(Math.max(0, square / n - mean * mean))) / Math.max(1, mean);
  return { bright: bright / n, leafy, shade: dark / Math.max(1, around) };
}

const isTree = ({ bright, leafy, shade }, r) => bright > BRIGHT && leafy > LEAFY && (r > GROVE || shade > SHADOW);

export function crownsOfSheet(photo, key, streets, roofs) {
  const [a, b] = key.split(',').map(Number);
  const n = SHEET + 2 * EDGE;
  const w = n * FINE;
  const [px, pz] = [a * SHEET - EDGE, b * SHEET - EDGE];
  const [x0, z0] = [photo.x0 + px * PIXEL, photo.z0 + pz * PIXEL];
  const gap = streetGap(streets, x0, z0, w, w, REACH + AROUND);
  const raw = [new Float32Array(n * n), new Float32Array(n * n)];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const q = photo.get(px + i, pz + j);
      if (q) [raw[0][j * n + i], raw[1][j * n + i]] = q;
    }
  const fine = raw.map((src) => {
    const out = new Float32Array(w * w);
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const u = Math.min(n - 1, Math.max(0, (i + 0.5) / FINE - 0.5));
        const v = Math.min(n - 1, Math.max(0, (j + 0.5) / FINE - 0.5));
        const [iu, iv] = [Math.min(n - 2, Math.floor(u)), Math.min(n - 2, Math.floor(v))];
        const [fu, fv] = [u - iu, v - iv];
        const k = iv * n + iu;
        out[j * w + i] =
          (src[k] * (1 - fu) + src[k + 1] * fu) * (1 - fv) + (src[k + n] * (1 - fu) + src[k + n + 1] * fu) * fv;
      }
    return out;
  });
  const [nir, red] = fine;
  const light = blur(nir, w, w, 0.8);
  const house = fillRings(
    roofs.map((ring) => ring.map(([x, z]) => [(x - x0) / STEP, (z - z0) / STEP])),
    w,
    w,
  );
  const inner = grow(grow(house, w, w, 0), w, w, 0);
  let green = new Uint8Array(w * w);
  for (let i = 0; i < green.length; i++)
    green[i] = (nir[i] - red[i]) / Math.max(1, nir[i] + red[i]) > GREEN && light[i] > DARK && !inner[i] ? 1 : 0;
  green = grow(grow(green, w, w, 0), w, w, 1);
  green = grow(grow(green, w, w, 1), w, w, 0);
  const size = distances(green, w, w);
  const around = blur(raw[0], n, n, 5 / FINE);
  const spots = [];
  for (let i = 0; i < size.length; i++) {
    const r = size[i] * STEP;
    if (r <= LEAST || !(gap[i] < REACH + AROUND) || house[i]) continue;
    const near = around[Math.floor(i / w / FINE) * n + Math.floor((i % w) / FINE)];
    spots.push([Math.min(r, MOST) + near / 1024, i]);
  }
  spots.sort((p, q) => q[0] - p[0] || p[1] - q[1]);
  const taken = new Uint8Array(w * w);
  const out = [];
  for (const [score, i] of spots) {
    if (taken[i]) continue;
    const [u, v] = [i % w, Math.floor(i / w)];
    const r = Math.min(MOST, size[i] * STEP);
    const pad = Math.ceil((APART * r) / STEP);
    for (let j = Math.max(0, v - pad); j <= Math.min(w - 1, v + pad); j++)
      for (let k = Math.max(0, u - pad); k <= Math.min(w - 1, u + pad); k++)
        if ((j - v) ** 2 + (k - u) ** 2 < ((APART * r) / STEP) ** 2) taken[j * w + k] = 1;
    const mine = (c) => c >= EDGE * FINE && c < (EDGE + SHEET) * FINE;
    if (!mine(u) || !mine(v) || !(gap[i] < REACH)) continue;
    const leaves = leavesOf({ nir, red, light, house, w }, u, v, r);
    if (!isTree(leaves, r)) continue;
    out.push({ x: x0 + (u + 0.5) * STEP, z: z0 + (v + 0.5) * STEP, r, score, leaves });
  }
  return out;
}

export function grid(cell = CELL) {
  const cells = new Map();
  const key = (x, z) => Math.floor(x / cell) + ',' + Math.floor(z / cell);
  return {
    add(item, x, z) {
      const k = key(x, z);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(item);
    },
    *near(x, z, reach) {
      for (let i = Math.floor((x - reach) / cell); i <= (x + reach) / cell; i++)
        for (let j = Math.floor((z - reach) / cell); j <= (z + reach) / cell; j++) yield* cells.get(i + ',' + j) || [];
    },
  };
}

export const streetsOf = (M) =>
  M.edgeList
    .filter((e) => !['motorway', 'ramp'].includes(e.kind) && !e.lot && !(e.levels || []).some((l) => l[2]))
    .map((e) => ({ e, p: e.poly.p, hw: e.hw }));

export const roofsOf = (tiles) =>
  tiles.flatMap(({ parts }) =>
    parts.flatMap(([, [cx, cz], , roofs]) =>
      roofs.map((ring) => {
        const out = [];
        for (let i = 0; i + 2 < ring.length; i += 3) out.push([cx + ring[i] / 10, cz + ring[i + 2] / 10]);
        return out;
      }),
    ),
  );

export function findCrowns(photo, streets, roofs) {
  const size = SHEET * PIXEL;
  const pad = EDGE * PIXEL;
  const sheet = (list, boxOf) => {
    const by = new Map();
    for (const item of list) {
      const [xs, zs, reach] = boxOf(item);
      const [x0, x1] = [Math.min(...xs) - reach, Math.max(...xs) + reach];
      const [z0, z1] = [Math.min(...zs) - reach, Math.max(...zs) + reach];
      for (let a = Math.floor((x0 - photo.x0) / size); a <= (x1 - photo.x0) / size; a++)
        for (let b = Math.floor((z0 - photo.z0) / size); b <= (z1 - photo.z0) / size; b++) {
          const key = a + ',' + b;
          if (!by.has(key)) by.set(key, []);
          by.get(key).push(item);
        }
    }
    return by;
  };
  const near = sheet(streets, ({ p, hw }) => [p.map((q) => q.x), p.map((q) => q.z), hw + REACH + pad]);
  const above = sheet(roofs, (ring) => [ring.map((q) => q[0]), ring.map((q) => q[1]), pad]);
  const found = [...near.keys()]
    .sort()
    .flatMap((key) => (photo.sheets.has(key) ? crownsOfSheet(photo, key, near.get(key), above.get(key) || []) : []));
  found.sort((p, q) => q.score - p.score || p.x - q.x || p.z - q.z);
  const kept = grid();
  return found.filter((c) => {
    for (const o of kept.near(c.x, c.z, APART * MOST))
      if (Math.hypot(o.x - c.x, o.z - c.z) < 0.95 * APART * Math.max(o.r, 1)) return false;
    kept.add(c, c.x, c.z);
    return true;
  });
}

const outside = (x, z, ring) => {
  let hit = false;
  let gap = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, az], [bx, bz]] = [ring[i], ring[j]];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
    gap = Math.min(gap, segmentGap(x, z, ax, az, bx, bz).gap);
  }
  return hit ? -gap : gap;
};

function segmentGap(x, z, ax, az, bx, bz) {
  const [ex, ez] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1e-9)));
  return { t, gap: Math.hypot(x - ax - ex * t, z - az - ez * t) };
}

export function hides({ x, z, height, crown }, { x: sx, z: sz, h, top }) {
  const [dx, dz] = [Math.cos(h), Math.sin(h)];
  for (const far of SIGHT)
    for (const side of [-LANE, LANE]) {
      const [ex, ez] = [sx - dx * far + dz * side, sz - dz * far - dx * side];
      const { t, gap } = segmentGap(x, z, ex, ez, sx, sz);
      if (t < 0.03) continue;
      if (gap < TRUNK) return true;
      if (gap < crown / 2 && EYE + (top - EYE) * t > height * FOOT - 0.3) return true;
    }
  return false;
}

const spread = (list, cells, boxOf) => {
  for (const item of list) {
    const [xs, zs, reach] = boxOf(item);
    for (let i = Math.floor((Math.min(...xs) - reach) / CELL); i <= (Math.max(...xs) + reach) / CELL; i++)
      for (let j = Math.floor((Math.min(...zs) - reach) / CELL); j <= (Math.max(...zs) + reach) / CELL; j++)
        cells.add(item, (i + 0.5) * CELL, (j + 0.5) * CELL);
  }
  return cells;
};

const pairsOf = (flat) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]]);
const treesOf = ({ ground }) => (ground ? pairsOf(ground.trees) : []);

function obstacles(M, tiles, points, roofs) {
  const props = [false, true].map((lampProps) => streetProps(M, { has: () => true, lampProps }));
  const faces = [
    ...props[0].signs.map((s) => ({ x: s.x, z: s.z, h: s.h, top: s.height + s.hh })),
    ...props[0].lights.flatMap(({ heads }) => heads.map((q) => ({ x: q.x, z: q.z, h: q.h, top: q.hgt + 0.6 }))),
  ];
  const posts = props.flatMap(({ poles }) => poles);
  const lamps = tiles.flatMap(({ ground }) => (ground ? pairsOf(ground.lamps) : []));
  const ways = tiles.flatMap(({ ground }) =>
    ['service', 'lane'].flatMap((kind) =>
      (ground?.[kind] || []).flatMap((flat) =>
        pairsOf(flat)
          .slice(1)
          .map((b, i) => ({ a: [flat[2 * i], flat[2 * i + 1]], b, half: kind === 'service' ? 2.6 : 1.8 })),
      ),
    ),
  );
  const areas = tiles.flatMap(({ ground }) =>
    ['wood', 'water', 'pitch'].flatMap((kind) => (ground?.[kind] || []).map(pairsOf)),
  );
  const cells = () => grid();
  const put = (list, reach) => spread(list, cells(), (p) => [[p.x ?? p[0]], [p.z ?? p[1]], reach]);
  const ringBox = (ring) => [ring.map((p) => p[0]), ring.map((p) => p[1]), 3];
  return {
    faces: put(faces, SIGHT.at(-1) + LANE + MOST + 1),
    posts: put([...posts.map((p) => [p.x, p.z]), ...lamps], 2),
    crossings: put(
      points.filter(([kind]) => kind === 'crossing').map(([, x, z]) => [x, z]),
      7,
    ),
    stops: put(
      points.filter(([kind]) => kind === 'bus').map(([, x, z]) => [x, z]),
      6,
    ),
    corners: put(
      M.nodeList
        .filter((n) => n.arms.length > 2)
        .map((n) => ({
          x: n.x,
          z: n.z,
          reach: Math.max(n.type === 'roundabout' ? (n.rb?.outer ?? 13) : 0, ...n.arms.map((a) => a.trim || 0)) + 5,
        })),
      40,
    ),
    ways: spread(ways, cells(), ({ a, b }) => [[a[0], b[0]], [a[1], b[1]], 3]),
    areas: spread(areas, cells(), ringBox),
    roofs: spread(roofs, cells(), ringBox),
    roads: roadIndex(M),
  };
}

const here = (cells, x, z) => cells.near(x, z, 0);
const some = (cells, x, z, test) => {
  for (const item of here(cells, x, z)) if (test(item)) return true;
  return false;
};

function refusal(tree, O, e) {
  const { x, z } = tree;
  const far = (reach) => (p) => Math.hypot((p.x ?? p[0]) - x, (p.z ?? p[1]) - z) < reach;
  if (LEVELS.some((y) => O.roads.gap(x, z, y).gap < KERB - 0.05)) return 'road';
  if (some(O.corners, x, z, (n) => far(n.reach)(n))) return 'junction';
  if (some(O.crossings, x, z, far(7))) return 'crossing';
  if (e.zebra != null && Math.abs(e.poly.project(x, z).s - e.zebra) < 7) return 'crossing';
  if (some(O.stops, x, z, far(6))) return 'bus stop';
  if (e.bus && Math.abs(e.poly.project(x, z).s - e.bus.s) < 14) return 'bus stop';
  if (some(O.ways, x, z, ({ a, b, half }) => segmentGap(x, z, ...a, ...b).gap < half)) return 'path';
  if (some(O.posts, x, z, far(1.5))) return 'post';
  if (some(O.faces, x, z, (face) => hides(tree, face))) return 'sign or light';
  if (some(O.roofs, x, z, (ring) => outside(x, z, ring) < 1.2)) return 'house';
  if (some(O.areas, x, z, (ring) => outside(x, z, ring) < 0)) return 'area';
  return null;
}

export function sizeOf(r) {
  const crown = 2 * r + 0.8;
  return { crown, height: 1.5 * crown - 1 };
}

export function streetTrees({ photo, M, tiles, points = [], summer = () => true }) {
  const streets = streetsOf(M);
  const roofs = roofsOf(tiles);
  const O = obstacles(M, tiles, points, roofs);
  const known = grid();
  for (const [x, z] of tiles.flatMap(treesOf)) known.add({ x, z }, x, z);
  const lines = spread(streets, grid(), ({ p, hw }) => [p.map((q) => q.x), p.map((q) => q.z), hw + REACH + 1]);
  const trees = [];
  const left = {};
  const drop = (why) => (left[why] = (left[why] || 0) + 1);
  const crowns = findCrowns(photo, streets, roofs);
  for (const c of crowns) {
    if (!summer(c.x, c.z)) {
      drop('season');
      continue;
    }
    let near = null;
    for (const { e, hw } of here(lines, c.x, c.z)) {
      const q = e.poly.project(c.x, c.z);
      if (!near || q.dist - hw < near.gap) near = { e, gap: q.dist - hw, q };
    }
    if (!near) continue;
    const { e, q, gap } = near;
    const push = Math.max(0, KERB - gap);
    if (push > PUSH) {
      drop('road');
      continue;
    }
    const on = e.poly.at(q.s);
    const k = push / (q.dist || 1);
    const at = (v, o) => Math.round((v + (v - o) * k) * 10) / 10;
    const tree = { x: at(c.x, on.x), z: at(c.z, on.z), r: c.r, leaves: c.leaves, ...sizeOf(c.r) };
    const why = refusal(tree, O, e);
    if (why) {
      drop(why);
      continue;
    }
    let twin = false;
    for (const t of known.near(tree.x, tree.z, 8))
      if (Math.hypot(t.x - tree.x, t.z - tree.z) < Math.max(5, c.r + 2)) twin = true;
    if (twin) {
      drop('mapped');
      continue;
    }
    known.add(tree, tree.x, tree.z);
    tree.kind = rowModel(e.street) < 4 ? 0 : 4;
    trees.push(tree);
  }
  return { trees, left, crowns };
}
