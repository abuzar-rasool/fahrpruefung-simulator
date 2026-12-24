import { clamp, smooth01 } from '../core/util.js';

const EDGE = 0.11;
const PASSES = 3;
const SPLIT = 0.02;
const MIDDLE = 0.7;
const BONNET = { from: 1, to: 1.25 };
const ROOF = { from: 0.95, to: 1.5, share: 0.3 };

const zone = (dent) => dent.depth * 2 + 0.35;
const wave = (x, y, z) =>
  (Math.sin(x * 11.3 + z * 5.1) * Math.cos(z * 9.7 - y * 7.3) + Math.sin(x * 23.1 - z * 17.9 + y * 13.7) * 0.5) / 1.5;
const corner = (i, j, k) => {
  let n = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(k, 0x2c1b3c6d);
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  return ((n ^ (n >>> 13)) >>> 0) / 2147483648 - 1;
};
const mix = (a, b, t) => a + (b - a) * t;
function uneven(x, y, z) {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [u, v, w] = [smooth01(x - i), smooth01(y - j), smooth01(z - k)];
  const side = (n) =>
    mix(mix(corner(i, j, n), corner(i + 1, j, n), u), mix(corner(i, j + 1, n), corner(i + 1, j + 1, n), u), v);
  return mix(side(k), side(k + 1), w);
}

export function pressure(dent, x, y, z) {
  const dx = x - dent.x;
  const dz = z - dent.z;
  const deep = Math.max(0, dx * dent.nx + dz * dent.nz);
  const beside = Math.abs(dz * dent.nx - dx * dent.nz);
  const across = 1 - smooth01((beside - dent.width / 2) / (0.3 + dent.depth * 0.5));
  const centre = MIDDLE + (1 - MIDDLE) * Math.exp(-((beside / (dent.width * 0.3)) ** 2));
  const high = 1 - (1 - ROOF.share) * smooth01((y - ROOF.from) / (ROOF.to - ROOF.from));
  return across * centre * high * clamp(1 - deep / zone(dent), 0, 1);
}

export function bend(dents, p) {
  for (const dent of dents) {
    const [x, y, z] = p;
    const share = pressure(dent, x, y, z);
    if (share <= 0) continue;
    const bow = uneven(x * 2.3 + dent.z, y * 1.9, z * 2.3 + dent.x);
    const crease = uneven(x * 5.7, y * 4.1 + dent.depth, z * 5.7);
    const move = share * dent.depth * (1 + 0.3 * bow) + Math.sqrt(share) * dent.depth * 0.07 * crease;
    const sheet = smooth01((y - 0.55) / 0.3) * (1 - smooth01((y - BONNET.from) / (BONNET.to - BONNET.from)));
    const ridge = 1 - 2 * Math.abs(uneven(x * 1.9 + z * 0.8, y * 0.5, z * 1.6 - x * 0.7 + dent.width));
    const fold = Math.sin(Math.PI * share) * dent.depth * sheet * (0.2 + 0.3 * bow + 0.34 * ridge + 0.08 * crease);
    p[0] = x + dent.nx * move;
    p[1] = Math.max(0.06, y + fold);
    p[2] = z + dent.nz * move;
  }
  return p;
}

export const hurtAt = (dents, x, y, z) => dents.reduce((most, d) => Math.max(most, pressure(d, x, y, z) * d.depth), 0);

export function refine(attributes, index, dents, edge = EDGE) {
  const names = Object.keys(attributes);
  const { array: position } = attributes.position;
  const whole = position.length / 3;
  const added = Object.fromEntries(names.map((n) => [n, []]));
  const places = added.position;
  let count = whole;
  const at = (v, k) => (v < whole ? position[v * 3 + k] : places[(v - whole) * 3 + k]);
  const hurt = new Map();
  const soft = (v) => {
    let known = hurt.get(v);
    if (known === undefined) {
      known = hurtAt(dents, at(v, 0), at(v, 1), at(v, 2)) > SPLIT;
      hurt.set(v, known);
    }
    return known;
  };
  const long = (a, b) => {
    const [ax, ay, az] = [at(a, 0), at(a, 1), at(a, 2)];
    const [bx, by, bz] = [at(b, 0), at(b, 1), at(b, 2)];
    if ((ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2 < edge * edge) return false;
    return soft(a) || soft(b) || hurtAt(dents, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2) > SPLIT;
  };
  const split = (a, b) => {
    for (const n of names) {
      const { array, itemSize } = attributes[n];
      const more = added[n];
      for (let k = 0; k < itemSize; k++) {
        const from = a < whole ? array[a * itemSize + k] : more[(a - whole) * itemSize + k];
        const to = b < whole ? array[b * itemSize + k] : more[(b - whole) * itemSize + k];
        more.push((from + to) / 2);
      }
    }
    return count++;
  };
  const done = [];
  let open = index;
  for (let pass = 0; pass < PASSES && open.length; pass++) {
    const middles = new Map();
    const middle = (a, b) => {
      const key = a < b ? a * 1048576 + b : b * 1048576 + a;
      let m = middles.get(key);
      if (m === undefined) {
        m = long(a, b) ? split(a, b) : -1;
        middles.set(key, m);
      }
      return m;
    };
    const next = [];
    for (let i = 0; i < open.length; i += 3) {
      const [a, b, c] = [open[i], open[i + 1], open[i + 2]];
      const ab = middle(a, b);
      const bc = middle(b, c);
      const ca = middle(c, a);
      const cuts = Number(ab >= 0) + Number(bc >= 0) + Number(ca >= 0);
      if (!cuts) done.push(a, b, c);
      else if (cuts === 3) next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      else {
        const [p, q, r, pq, qr] = (cuts === 1 ? ab >= 0 : ca < 0)
          ? [a, b, c, ab, bc]
          : (cuts === 1 ? bc >= 0 : ab < 0)
            ? [b, c, a, bc, ca]
            : [c, a, b, ca, ab];
        if (cuts === 1) next.push(p, pq, r, pq, q, r);
        else next.push(pq, q, qr, p, pq, qr, p, qr, r);
      }
    }
    open = next;
  }
  const triangles = [...done, ...open];
  const joined = names.map((n) => {
    const { array } = attributes[n];
    const all = new array.constructor(array.length + added[n].length);
    all.set(array);
    all.set(added[n], array.length);
    return [n, { ...attributes[n], array: all }];
  });
  return {
    attributes: Object.fromEntries(joined),
    index: count > 65535 ? new Uint32Array(triangles) : new Uint16Array(triangles),
  };
}

const LAMP_BREAKS = 0.03;
const GLASS_BREAKS = 0.05;
const SHARDS = 0.55;
const FOLD = Math.cos(0.4);
const p = [0, 0, 0];

export function dentMesh(attributes, index, dents, { part = 'paint', scale = 1, sharp = false } = {}) {
  const local = scale === 1 ? dents : dents.map((d) => shrink(d, scale));
  const fine = part !== 'head' && part !== 'tail';
  const mesh = fine ? refine(attributes, index, local) : copy(attributes, index);
  const { position, normal, color } = mesh.attributes;
  const at = position.array;
  const count = at.length / 3;
  const hurt = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    p[0] = at[i * 3];
    p[1] = at[i * 3 + 1];
    p[2] = at[i * 3 + 2];
    hurt[i] = hurtAt(local, p[0], p[1], p[2]);
    if (!hurt[i]) continue;
    bend(local, p);
    at[i * 3] = p[0];
    at[i * 3 + 1] = p[1];
    at[i * 3 + 2] = p[2];
  }
  if (part === 'glass' && color)
    for (let i = 0; i < count; i++) {
      if (hurt[i] < GLASS_BREAKS) continue;
      const left = wave(at[i * 3] * 9, at[i * 3 + 1] * 9, at[i * 3 + 2] * 9) > SHARDS;
      for (let k = 0; k < 3; k++) color.array[i * color.itemSize + k] = left ? 0.28 : 0.015;
    }
  if (part === 'head' || part === 'tail') mesh.index = keptLamps(mesh.index, hurt);
  if (sharp) return withFolds(mesh, hurt);
  if (normal) turnNormals(at, normal, mesh.index, hurt);
  return mesh;
}

const shrink = (d, s) => ({ ...d, x: d.x / s, z: d.z / s, depth: d.depth / s, width: d.width / s });
const copy = (attributes, index) => ({
  attributes: Object.fromEntries(Object.entries(attributes).map(([n, a]) => [n, { ...a, array: a.array.slice(0) }])),
  index,
});

function keptLamps(index, hurt) {
  const kept = [];
  for (let i = 0; i < index.length; i += 3)
    if (Math.max(hurt[index[i]], hurt[index[i + 1]], hurt[index[i + 2]]) < LAMP_BREAKS)
      kept.push(index[i], index[i + 1], index[i + 2]);
  return index.constructor.from(kept);
}

function faceNormal(at, a, b, c) {
  const ux = at[b] - at[a];
  const uy = at[b + 1] - at[a + 1];
  const uz = at[b + 2] - at[a + 2];
  const vx = at[c] - at[a];
  const vy = at[c + 1] - at[a + 1];
  const vz = at[c + 2] - at[a + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

function withFolds({ attributes, index }, hurt) {
  const at = attributes.position.array;
  const sides = new Map();
  const from = [...hurt.keys()];
  const corners = Array.from(index);
  for (let i = 0; i < corners.length; i += 3) {
    const face = faceNormal(at, corners[i] * 3, corners[i + 1] * 3, corners[i + 2] * 3);
    const length = Math.hypot(...face);
    if (!length) continue;
    for (let k = i; k < i + 3; k++) {
      const v = corners[k];
      if (!hurt[v]) continue;
      if (!sides.has(v)) sides.set(v, []);
      const known = sides.get(v);
      let side = known.find(
        ({ n }) => (n[0] * face[0] + n[1] * face[1] + n[2] * face[2]) / length / Math.hypot(...n) > FOLD,
      );
      if (!side) {
        side = { n: face, v: known.length ? from.push(v) - 1 : v };
        known.push(side);
      }
      corners[k] = side.v;
    }
  }
  const more = Object.entries(attributes).map(([name, a]) => {
    const array = new a.array.constructor(from.length * a.itemSize);
    from.forEach((v, i) => {
      for (let k = 0; k < a.itemSize; k++) array[i * a.itemSize + k] = a.array[v * a.itemSize + k];
    });
    return [name, { ...a, array }];
  });
  const mesh = {
    attributes: Object.fromEntries(more),
    index: from.length > 65535 ? new Uint32Array(corners) : new Uint16Array(corners),
  };
  const { position, normal } = mesh.attributes;
  if (normal)
    turnNormals(
      position.array,
      normal,
      mesh.index,
      from.map((v) => hurt[v]),
    );
  return mesh;
}

function turnNormals(at, normal, index, hurt) {
  const sum = new Float32Array(at.length);
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    if (!hurt[a / 3] && !hurt[b / 3] && !hurt[c / 3]) continue;
    const n = faceNormal(at, a, b, c);
    for (const q of [a, b, c]) for (let k = 0; k < 3; k++) sum[q + k] += n[k];
  }
  const full = normal.array instanceof Int8Array ? 127 : 1;
  for (let i = 0; i < hurt.length; i++) {
    if (!hurt[i]) continue;
    const length = Math.hypot(sum[i * 3], sum[i * 3 + 1], sum[i * 3 + 2]);
    if (!length) continue;
    for (let k = 0; k < 3; k++) normal.array[i * normal.itemSize + k] = (sum[i * 3 + k] / length) * full;
  }
}
