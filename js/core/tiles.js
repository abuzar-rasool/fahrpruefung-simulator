import { cutPart } from './house-cuts.js';
import { addAll } from './util.js';

export const BUILDING_TILE = { magic: 0x31424c47, version: 2, size: 512, uses: ['r', 'c', 'i', 'a', 'p', 'o', 's'] };

export const GROUND = {
  polys: ['parking', 'yard', 'green', 'pitch', 'wood', 'water'],
  lines: ['service', 'lane', 'fence', 'wall', 'hedge'],
  points: ['trees', 'lamps', 'stops'],
};

export const ON_ROAD = 1;

export function facadeFlags(levels, colour) {
  const rows = Number.isInteger(levels) && levels > 0 && levels <= 63 ? levels : 0;
  return rows * 2 + (colour == null ? 0 : (colour + 1) * 128);
}
export const facadeLevels = (flags) => (flags >>> 1) & 63;
export const facadeColour = (flags) => (flags >>> 7 ? (flags >>> 7) - 1 : null);
export const facadeGroup = (flags) => Math.floor(flags / 2 ** 32);
export const groupFlags = (group) => group * 2 ** 32;

const STREAMS = 6;
const GROUND_STREAMS = 3;
const LOOK_STREAM = STREAMS + GROUND_STREAMS;
const SOURCE_STREAM = LOOK_STREAM + 1;
const CODE_STREAM = LOOK_STREAM + 2;
const headSize = (n) => 20 + 4 * n;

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
    more: () => at < bytes.length,
  };
}

export function encodeBuildingTile(i, j, parts, flags = [], ground = null, look = null, sources = null) {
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
  const streams = [head, vx, vy, vz, lens, ids, ...encodeGround(i, j, ground), ...encodeLook(i, j, look)];
  const lists = streams.map((w) => w.out);
  if (look && sources) lists.push(packSources(sources));
  const bytes = pack(i, j, parts.length, lists);
  return parts.some((rec) => rec[4])
    ? withCodes(
        bytes,
        parts.map((rec) => rec[4] || 0),
      )
    : bytes;
}

function pack(i, j, count, streams) {
  const HEAD = headSize(streams.length);
  const bytes = new Uint8Array(HEAD + streams.reduce((s, a) => s + a.length, 0));
  const view = new DataView(bytes.buffer);
  view.setUint32(0, BUILDING_TILE.magic, true);
  view.setUint16(4, BUILDING_TILE.version, true);
  view.setUint16(6, streams.length, true);
  view.setInt32(8, i, true);
  view.setInt32(12, j, true);
  view.setUint32(16, count, true);
  let at = HEAD;
  streams.forEach((a, k) => {
    view.setUint32(20 + 4 * k, a.length, true);
    bytes.set(a, at);
    at += a.length;
  });
  return bytes;
}

export const hasLooks = (bytes) => unpack(bytes).streams[LOOK_STREAM]?.length > 0;

const packSources = (sources) => [...new TextEncoder().encode(JSON.stringify(sources))];
const readSources = (list) => (list?.length ? JSON.parse(new TextDecoder().decode(list)) : []);

export const tileSources = (bytes) => readSources(unpack(bytes).streams[SOURCE_STREAM]);

function unpack(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < headSize(STREAMS) || view.getUint32(0, true) !== BUILDING_TILE.magic)
    throw new Error('not a building tile');
  const version = view.getUint16(4, true);
  if (version < 1 || version > BUILDING_TILE.version) throw new Error('building tile version ' + version);
  const n = view.getUint16(6, true);
  let at = headSize(n);
  const streams = Array.from({ length: n }, (_, k) => {
    const from = at;
    at += view.getUint32(20 + 4 * k, true);
    return bytes.subarray(from, at);
  });
  return { i: view.getInt32(8, true), j: view.getInt32(12, true), count: view.getUint32(16, true), streams };
}

export function withGround(bytes, ground) {
  const { i, j, count, streams } = unpack(bytes);
  const own = encodeGround(i, j, ground).map((w) => w.out);
  return pack(i, j, count, [...streams.slice(0, STREAMS), ...own, ...streams.slice(LOOK_STREAM)]);
}

export function withCodes(bytes, codes, credit = '') {
  const { i, j, count, streams } = unpack(bytes);
  if (codes.length !== count) throw new Error(`${codes.length} codes for ${count} houses`);
  if (streams.length < LOOK_STREAM) throw new Error('building tile without ground');
  const out = writer();
  if (codes.some(Boolean)) for (const code of codes) out.put(code);
  const named = readSources(streams[SOURCE_STREAM]);
  const others = named.filter(([table]) => table !== 'ages');
  const sources = out.out.length && credit ? [...others, ['ages', credit]] : others;
  const own = [
    ...streams.slice(0, LOOK_STREAM),
    streams[LOOK_STREAM] || [],
    named.length ? packSources(sources) : [],
    out.out,
  ];
  while (own.length > LOOK_STREAM && !own.at(-1).length) own.pop();
  return pack(i, j, count, own);
}

function encodeLook(i, j, look) {
  if (!look) return [];
  const out = writer();
  const size = BUILDING_TILE.size;
  out.put(look.length);
  let last = 0;
  for (const { k, flag = 0, strips = [] } of look) {
    out.put(k - last);
    last = k;
    out.put(flag);
    out.put(strips.length);
    for (const [ax, az, bx, bz, reach] of strips) {
      for (const [v, o] of [
        [ax, i],
        [az, j],
        [bx, i],
        [bz, j],
      ])
        out.put(Math.round((v - o * size) * 10));
      out.put(Math.round(reach * 10));
    }
  }
  return [out];
}

function withLook(tile, look) {
  const size = BUILDING_TILE.size;
  const place = (o) => o * size + look.get() / 10;
  const gone = new Set();
  let k = 0;
  for (let n = look.get(); n > 0; n--) {
    k += look.get();
    tile.flags[k] = look.get();
    const strips = Array.from({ length: look.get() }, () => [
      place(tile.i),
      place(tile.j),
      place(tile.i),
      place(tile.j),
      look.get() / 10,
    ]);
    if (!strips.length) continue;
    tile.parts[k] = cutPart(tile.parts[k], strips);
    if (!tile.parts[k]) gone.add(k);
  }
  if (!gone.size) return tile;
  const stays = (_, q) => !gone.has(q);
  const left = tile.parts.map((_, q) => q).filter(stays);
  return { ...tile, parts: tile.parts.filter(stays), flags: tile.flags.filter(stays), left, whole: tile.parts.length };
}

function encodeGround(i, j, ground) {
  const [count, xy, shop] = Array.from({ length: GROUND_STREAMS }, writer);
  const size = BUILDING_TILE.size;
  const g = ground || {};
  const dm = (v, o) => Math.round((v - o) * 10);
  const line = (flat) => {
    count.put(flat.length / 2);
    let px = 0;
    let pz = 0;
    for (let k = 0; k + 1 < flat.length; k += 2) {
      const x = dm(flat[k], i * size);
      const z = dm(flat[k + 1], j * size);
      xy.put(x - px);
      xy.put(z - pz);
      px = x;
      pz = z;
    }
  };
  for (const kind of [...GROUND.polys, ...GROUND.lines]) {
    const list = g[kind] || [];
    count.put(list.length);
    for (const flat of list) line(flat);
  }
  for (const kind of GROUND.points) line(g[kind] || []);
  const shops = g.shops || [];
  const pts = [];
  for (let k = 0; k + 2 < shops.length; k += 3) {
    pts.push(shops[k], shops[k + 1]);
    shop.put(shops[k + 2]);
  }
  line(pts);
  if (g.decks?.length) {
    count.put(g.decks.length);
    for (const flat of g.decks) line(flat);
  }
  return [count, xy, shop];
}

function decodeGround(i, j, count, xy, shop) {
  const size = BUILDING_TILE.size;
  const r1 = (v) => Math.round(v * 10) / 10;
  const line = () => {
    const n = count.get();
    const out = [];
    let x = 0;
    let z = 0;
    for (let k = 0; k < n; k++) {
      x += xy.get();
      z += xy.get();
      out.push(r1(i * size + x / 10), r1(j * size + z / 10));
    }
    return out;
  };
  const ground = {};
  for (const kind of [...GROUND.polys, ...GROUND.lines]) {
    const n = count.get();
    ground[kind] = [];
    for (let k = 0; k < n; k++) ground[kind].push(line());
  }
  for (const kind of GROUND.points) ground[kind] = line();
  const pts = line();
  ground.shops = [];
  for (let k = 0; k + 1 < pts.length; k += 2) ground.shops.push(pts[k], pts[k + 1], shop.get());
  if (count.more()) ground.decks = Array.from({ length: count.get() }, line);
  return ground;
}

export function decodeBuildingTile(bytes, { looks = true } = {}) {
  const { i, j, count, streams } = unpack(bytes);
  const [head, vx, vy, vz, lens, ids, ...rest] = streams.map((stream) => reader(stream, 0));
  const size = BUILDING_TILE.size;
  const r1 = (v) => Math.round(v * 10) / 10;
  const parts = [];
  const flags = [];
  const codes = streams[CODE_STREAM]?.length ? rest[CODE_STREAM - STREAMS] : null;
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
        addAll(ring, verts[last]);
      }
      rings.push(ring);
    }
    const code = codes?.get();
    parts.push([use, [cx, cz, hl, hw, ang], rings.slice(0, nWalls), rings.slice(nWalls), ...(code ? [code] : [])]);
  }
  const ground = rest.length >= GROUND_STREAMS ? decodeGround(i, j, ...rest) : null;
  const tile = { i, j, parts, flags, ground };
  return looks && streams[LOOK_STREAM]?.length ? withLook(tile, rest[GROUND_STREAMS]) : tile;
}
