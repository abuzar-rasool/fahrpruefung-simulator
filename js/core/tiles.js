export const BUILDING_TILE = { magic: 0x31424c47, version: 1, size: 512, uses: ['r', 'c', 'i', 'a', 'p', 'o', 's'] };

export const ON_ROAD = 1;

const STREAMS = 6;
const HEAD = 20 + 4 * STREAMS;

export function tileOf(x, z, size = BUILDING_TILE.size) {
  return [Math.floor(x / size), Math.floor(z / size)];
}

function writer() {
  const out = [];
  return {
    out,
    put(v) {
      let u = v >= 0 ? v * 2 : -v * 2 - 1;
      while (u >= 128) {
        out.push((u % 128) + 128);
        u = Math.floor(u / 128);
      }
      out.push(u);
    },
  };
}

function reader(bytes, at) {
  return {
    get() {
      let u = 0;
      let scale = 1;
      for (;;) {
        const b = bytes[at++];
        u += (b & 127) * scale;
        if (b < 128) break;
        scale *= 128;
      }
      return u % 2 ? -(u + 1) / 2 : u / 2;
    },
  };
}

export function encodeBuildingTile(i, j, parts, flags = []) {
  const size = BUILDING_TILE.size;
  const [head, vx, vy, vz, lens, ids] = Array.from({ length: STREAMS }, writer);
  parts.forEach(([use, [cx, cz, hl, hw, ang], walls, roofs], k) => {
    const verts = [];
    const index = new Map();
    const ringOf = (ring) => {
      const list = [];
      for (let q = 0; q + 2 < ring.length; q += 3) {
        const key = ring[q] + ',' + ring[q + 1] + ',' + ring[q + 2];
        if (!index.has(key)) index.set(key, verts.push([ring[q], ring[q + 1], ring[q + 2]]) - 1);
        list.push(index.get(key));
      }
      return list;
    };
    const rings = [...walls, ...roofs].map(ringOf);
    for (const v of [
      BUILDING_TILE.uses.indexOf(use),
      flags[k] || 0,
      Math.round((cx - i * size) * 10),
      Math.round((cz - j * size) * 10),
      Math.round(hl * 10),
      Math.round(hw * 10),
      Math.round(ang * 1000),
      verts.length,
      walls.length,
      roofs.length,
    ])
      head.put(v);
    let prev = [0, 0, 0];
    for (const v of verts) {
      vx.put(v[0] - prev[0]);
      vy.put(v[1] - prev[1]);
      vz.put(v[2] - prev[2]);
      prev = v;
    }
    for (const ring of rings) {
      lens.put(ring.length);
      let last = 0;
      for (const id of ring) {
        ids.put(id - last);
        last = id;
      }
    }
  });
  const streams = [head, vx, vy, vz, lens, ids].map((w) => w.out);
  const bytes = new Uint8Array(HEAD + streams.reduce((s, a) => s + a.length, 0));
  const view = new DataView(bytes.buffer);
  view.setUint32(0, BUILDING_TILE.magic, true);
  view.setUint16(4, BUILDING_TILE.version, true);
  view.setUint16(6, STREAMS, true);
  view.setInt32(8, i, true);
  view.setInt32(12, j, true);
  view.setUint32(16, parts.length, true);
  let at = HEAD;
  streams.forEach((a, k) => {
    view.setUint32(20 + 4 * k, a.length, true);
    bytes.set(a, at);
    at += a.length;
  });
  return bytes;
}

export function decodeBuildingTile(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < HEAD || view.getUint32(0, true) !== BUILDING_TILE.magic)
    throw new Error('not a building tile');
  const version = view.getUint16(4, true);
  if (version !== BUILDING_TILE.version) throw new Error('building tile version ' + version);
  const i = view.getInt32(8, true);
  const j = view.getInt32(12, true);
  const count = view.getUint32(16, true);
  let at = HEAD;
  const [head, vx, vy, vz, lens, ids] = Array.from({ length: STREAMS }, (_, k) => {
    const r = reader(bytes, at);
    at += view.getUint32(20 + 4 * k, true);
    return r;
  });
  const size = BUILDING_TILE.size;
  const r1 = (v) => Math.round(v * 10) / 10;
  const parts = [];
  const flags = [];
  for (let k = 0; k < count; k++) {
    const use = BUILDING_TILE.uses[head.get()];
    flags.push(head.get());
    const cx = r1(i * size + head.get() / 10);
    const cz = r1(j * size + head.get() / 10);
    const hl = head.get() / 10;
    const hw = head.get() / 10;
    const ang = head.get() / 1000;
    const nv = head.get();
    const nWalls = head.get();
    const nRoofs = head.get();
    const verts = [];
    let prev = [0, 0, 0];
    for (let q = 0; q < nv; q++) {
      prev = [prev[0] + vx.get(), prev[1] + vy.get(), prev[2] + vz.get()];
      verts.push(prev);
    }
    const rings = [];
    for (let q = 0; q < nWalls + nRoofs; q++) {
      const n = lens.get();
      const ring = [];
      let last = 0;
      for (let p = 0; p < n; p++) {
        last += ids.get();
        ring.push(...verts[last]);
      }
      rings.push(ring);
    }
    parts.push([use, [cx, cz, hl, hw, ang], rings.slice(0, nWalls), rings.slice(nWalls)]);
  }
  return { i, j, parts, flags };
}
