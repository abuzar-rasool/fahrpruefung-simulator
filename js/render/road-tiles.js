import * as THREE from 'three';
import { GeomBatch, TEXTURE_SCALE } from './road-geom.js';
import { lineOf, placeOf, squareIndex, touching } from './squares.js';
import { addAll } from '../core/util.js';

export const ROAD_LAYERS = {
  gravel: { flat: false },
  asph: { flat: true, worn: true, wet: true },
  zone: { flat: true, worn: true, wet: true },
  ab: { flat: true, wet: true },
  cobbles: { flat: true, laid: true, wet: true },
  paving: { flat: true, laid: true, wet: true },
  bay: { flat: true, wet: true },
  red: { flat: true, wet: true },
  white: { flat: true, wet: true },
  walk: { flat: true },
  kerb: { flat: true },
  kerbV: { flat: false },
  gutter: { flat: false },
  iron: { flat: false },
  green: { flat: true },
  ballast: { flat: true },
  steel: { flat: true, laid: true, wet: true },
  rail: { flat: false },
  front: { flat: false, sign: true },
  back: { flat: false, sign: true },
};
const UP = [0, 127, 0, 0];
export const LONGEST = 100;

function longSide(pos, triangle) {
  let most = LONGEST * LONGEST;
  let side = -1;
  for (let k = 0; k < 3; k++) {
    const a = triangle[k] * 3;
    const b = triangle[(k + 1) % 3] * 3;
    const long = (pos[a] - pos[b]) ** 2 + (pos[a + 2] - pos[b + 2]) ** 2;
    if (long <= most) continue;
    most = long;
    side = k;
  }
  return side;
}

export function cutLong(batch) {
  const { pos, uv, wear, idx } = batch;
  const middles = new Map();
  const middle = (a, b) => {
    const key = a < b ? a + ',' + b : b + ',' + a;
    if (!middles.has(key)) {
      for (let k = 0; k < 3; k++) pos.push((pos[a * 3 + k] + pos[b * 3 + k]) / 2);
      for (let k = 0; k < 2; k++) uv.push((uv[a * 2 + k] + uv[b * 2 + k]) / 2);
      if (wear) wear[batch.n] = ((wear[a] ?? 1) + (wear[b] ?? 1)) / 2;
      middles.set(key, batch.n++);
    }
    return middles.get(key);
  };
  const cut = (triangle) => {
    const side = longSide(pos, triangle);
    if (side < 0) return triangle;
    const [a, b, c] = [0, 1, 2].map((k) => triangle[(side + k) % 3]);
    const m = middle(a, b);
    return [...cut([a, m, c]), ...cut([m, b, c])];
  };
  const triangle = [0, 0, 0];
  let kept = null;
  for (let t = 0; t < idx.length; t += 3) {
    for (let k = 0; k < 3; k++) triangle[k] = idx[t + k];
    if (!kept && longSide(pos, triangle) < 0) continue;
    kept ??= idx.slice(0, t);
    addAll(kept, cut(triangle));
  }
  if (kept) batch.idx = kept;
}

export function facingUp({ pos, idx }) {
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    const abx = pos[b] - pos[a];
    const abz = pos[b + 2] - pos[a + 2];
    const acx = pos[c] - pos[a];
    const acz = pos[c + 2] - pos[a + 2];
    if (abx * acz > abz * acx) {
      const second = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = second;
    }
  }
}

function normalsOf(batch) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(batch.pos, 3));
  g.setIndex(batch.idx);
  g.computeVertexNormals();
  return g.attributes.normal.array;
}

class TileLayer {
  constructor(name, i, j) {
    const { flat, worn, laid } = ROAD_LAYERS[name];
    this.flat = flat;
    this.laid = !!laid;
    this.worn = !!worn;
    this.i = i;
    this.j = j;
    this.pos = [];
    this.uv = [];
    this.nrm = [];
    this.col = [];
    this.idx = [];
    this.n = 0;
  }
  take(batch) {
    cutLong(batch);
    if (this.flat) facingUp(batch);
    const { pos, idx } = batch;
    const at = (v) => Math.fround(pos[v]);
    let normals = null;
    let ids = null;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3;
      const b = idx[t + 1] * 3;
      const c = idx[t + 2] * 3;
      if (lineOf((at(a) + at(b) + at(c)) / 3) !== this.i) continue;
      if (lineOf((at(a + 2) + at(b + 2) + at(c + 2)) / 3) !== this.j) continue;
      ids ??= new Int32Array(batch.n);
      if (!this.flat) normals ??= normalsOf(batch);
      for (let k = t; k < t + 3; k++) {
        const v = idx[k];
        if (!ids[v]) {
          this.vertex(batch, v, normals);
          ids[v] = this.n;
        }
        this.idx.push(ids[v] - 1);
      }
    }
  }
  vertex({ pos, uv, wear }, v, normals) {
    const p = v * 3;
    this.pos.push(pos[p], pos[p + 1], pos[p + 2]);
    if (this.flat) {
      if (this.laid) this.uv.push(uv[v * 2], uv[v * 2 + 1]);
      else this.uv.push(pos[p] * TEXTURE_SCALE, pos[p + 2] * TEXTURE_SCALE);
      addAll(this.nrm, UP);
    } else {
      this.uv.push(uv[v * 2], uv[v * 2 + 1]);
      for (let k = 0; k < 3; k++) this.nrm.push(Math.round(normals[p + k] * 127));
      this.nrm.push(0);
    }
    if (this.worn) {
      const shade = Math.round((wear?.[v] ?? 1) * 255);
      this.col.push(shade, shade, shade, 255);
    }
    this.n++;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.nrm), 4, true));
    if (this.worn) g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.col), 4, true));
    g.setIndex(new THREE.BufferAttribute(this.n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1));
    g.computeBoundingBox();
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    return g;
  }
}

export function sampleGeometry(name) {
  const dot = new GeomBatch();
  dot.quad(dot.v(0, -50, 0), dot.v(0, -50, 0.01), dot.v(0.01, -50, 0.01), dot.v(0.01, -50, 0));
  const layer = new TileLayer(name, 0, 0);
  layer.take(dot);
  return layer.geometry();
}

export function squareLayers(key, sources) {
  const [i, j] = placeOf(key);
  const layers = new Map();
  return {
    collect() {
      for (const [name, batch] of sources) {
        if (!batch.n) continue;
        if (!layers.has(name)) layers.set(name, new TileLayer(name, i, j));
        layers.get(name).take(batch);
        batch.clear();
      }
    },
    made: () =>
      Object.keys(ROAD_LAYERS)
        .filter((name) => layers.get(name)?.n)
        .map((name) => ({ name, geometry: layers.get(name).geometry() })),
  };
}

export function roadBuilder({ parts, batches, lay, pave, finish, isPaved, forget }) {
  const index = squareIndex(parts);
  const sources = [...Object.entries(batches.B), ...Object.entries(batches.K)];

  return {
    has: (key) => index.has(key),
    keys: () => index.keys(),
    forget,
    *build(key) {
      const square = squareLayers(key, sources);
      const later = { node: [], kerb: [] };
      const around = new Set();
      for (const part of index.get(key)) {
        let open = false;
        lay(part, (job) => {
          later[job.when].push(job);
          open = true;
        });
        square.collect();
        if (open) for (const other of touching(index, part.box)) around.add(other);
        yield;
      }
      for (const part of around) {
        if (isPaved(part)) continue;
        pave(part);
        for (const [, batch] of sources) if (batch.n) batch.clear();
        yield;
      }
      for (const job of [...later.node, ...later.kerb]) {
        finish(job);
        square.collect();
        yield;
      }
      return square.made();
    },
  };
}
