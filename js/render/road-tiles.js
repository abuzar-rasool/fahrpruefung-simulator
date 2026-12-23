import * as THREE from 'three';
import { GeomBatch } from './road-geom.js';
import { STREAM_TILE } from './stream-mesh.js';

export const ROAD_LAYERS = {
  gravel: { flat: false },
  asph: { flat: true, worn: true },
  zone: { flat: true, worn: true },
  ab: { flat: true },
  bay: { flat: true },
  red: { flat: true },
  white: { flat: true },
  walk: { flat: true },
  kerb: { flat: true },
  kerbV: { flat: false },
  gutter: { flat: false },
  iron: { flat: false },
  green: { flat: true },
  ballast: { flat: true },
  steel: { flat: true },
  rail: { flat: false },
  front: { flat: false, sign: true },
  back: { flat: false, sign: true },
};
const TEXTURE_SCALE = 0.22;
const UP = [0, 127, 0, 0];
export const tileOf = (v) => Math.floor(v / STREAM_TILE);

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
    const { flat, worn } = ROAD_LAYERS[name];
    this.flat = flat;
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
    if (this.flat) facingUp(batch);
    const { pos, idx } = batch;
    const at = (v) => Math.fround(pos[v]);
    let normals = null;
    let ids = null;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3;
      const b = idx[t + 1] * 3;
      const c = idx[t + 2] * 3;
      if (tileOf((at(a) + at(b) + at(c)) / 3) !== this.i) continue;
      if (tileOf((at(a + 2) + at(b + 2) + at(c + 2)) / 3) !== this.j) continue;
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
      this.uv.push(pos[p] * TEXTURE_SCALE, pos[p + 2] * TEXTURE_SCALE);
      this.nrm.push(...UP);
    } else {
      this.uv.push(uv[v * 2], uv[v * 2 + 1]);
      for (let k = 0; k < 3; k++) this.nrm.push(Math.round(normals[p + k] * 127));
      this.nrm.push(0);
    }
    if (this.worn) {
      const shade = Math.round((wear?.[v] ?? 1) * 255);
      this.col.push(shade, shade, shade);
    }
    this.n++;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.nrm), 4, true));
    if (this.worn) g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.col), 3, true));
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

export function tileIndex(parts) {
  const index = new Map();
  for (const part of parts) {
    const [x0, z0, x1, z1] = part.box;
    for (let i = tileOf(x0); i <= tileOf(x1); i++)
      for (let j = tileOf(z0); j <= tileOf(z1); j++) {
        const key = i + ',' + j;
        if (!index.has(key)) index.set(key, []);
        index.get(key).push(part);
      }
  }
  return index;
}

const touches = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

function neighbours(index, box) {
  const near = new Set();
  for (let i = tileOf(box[0]); i <= tileOf(box[2]); i++)
    for (let j = tileOf(box[1]); j <= tileOf(box[3]); j++)
      for (const part of index.get(i + ',' + j) || []) if (touches(part.box, box)) near.add(part);
  return near;
}

export function roadTiles(works, plates = []) {
  const { parts, batches } = works;
  const roads = tileIndex(parts);
  const signs = tileIndex(plates);
  const front = new GeomBatch();
  const back = new GeomBatch();
  const sources = [...Object.entries(batches.B), ...Object.entries(batches.K), ['front', front], ['back', back]];

  function clear() {
    for (const [, batch] of sources) if (batch.n) batch.clear();
  }

  return {
    has: (key) => roads.has(key) || signs.has(key),
    keys: () => new Set([...roads.keys(), ...signs.keys()]),
    forget: works.forget,
    *build(key) {
      const [i, j] = key.split(',').map(Number);
      const layers = new Map();
      const collect = () => {
        for (const [name, batch] of sources) {
          if (!batch.n) continue;
          if (!layers.has(name)) layers.set(name, new TileLayer(name, i, j));
          layers.get(name).take(batch);
          batch.clear();
        }
      };
      const mine = roads.get(key) || [];
      const later = { node: [], kerb: [] };
      const around = new Set();
      for (const part of mine) {
        let open = false;
        works.lay(part, (job) => {
          later[job.when].push(job);
          open = true;
        });
        collect();
        if (open) for (const other of neighbours(roads, part.box)) around.add(other);
        yield;
      }
      for (const part of around) {
        if (works.isPaved(part)) continue;
        works.pave(part);
        clear();
        yield;
      }
      for (const job of [...later.node, ...later.kerb]) {
        works.finish(job);
        collect();
        yield;
      }
      for (const plate of signs.get(key) || []) plate.lay(front, back);
      collect();
      const made = [];
      for (const name of Object.keys(ROAD_LAYERS)) {
        const layer = layers.get(name);
        if (layer?.n) made.push({ name, geometry: layer.geometry() });
      }
      return made;
    },
  };
}
