import fs from 'node:fs';
import zlib from 'node:zlib';
import { landmarkKind } from './landmarks.js';

const EXACT = 2 ** 32;
const STATION = /^(station|halt|subway_entrance|tram_stop|level_crossing|tram_level_crossing)$/;
const AREA = ['landuse', 'natural', 'leisure'];
const OLD = ['historic', 'heritage'];
const WAY = ['highway', 'building', 'landuse', 'natural', 'leisure', 'barrier', 'shop', 'amenity', ...OLD];
const CHUNK = 1 << 20;

function reader(buf) {
  let at = 0;
  const varint = () => {
    let low = 0;
    let shift = 0;
    for (; shift < 28; shift += 7) {
      const c = buf[at++];
      low |= (c & 127) << shift;
      if (c < 128) return low;
    }
    let value = low;
    let scale = 2 ** 28;
    for (;;) {
      const c = buf[at++];
      value += (c & 127) * scale;
      if (c < 128) return value;
      scale *= 128;
    }
  };
  return {
    varint,
    more: () => at < buf.length,
    field() {
      const key = varint();
      const kind = key & 7;
      const id = key >>> 3;
      if (kind === 0) return [id, varint()];
      if (kind === 2) {
        const size = varint();
        at += size;
        return [id, buf.subarray(at - size, at)];
      }
      at += kind === 5 ? 4 : 8;
      return [id, null];
    },
  };
}

const signed = (v) => (v < EXACT ? (v >>> 1) ^ -(v & 1) : v % 2 ? -(v + 1) / 2 : v / 2);

function* fields(buf) {
  const r = reader(buf);
  while (r.more()) yield r.field();
}

function packed(buf) {
  const out = [];
  if (!buf) return out;
  const r = reader(buf);
  while (r.more()) out.push(r.varint());
  return out;
}

function deltas(buf) {
  let sum = 0;
  return packed(buf).map((v) => (sum += signed(v)));
}

function* blobs({ size, read }) {
  for (let at = 0; at < size;) {
    const headSize = read(at, 4).readUInt32BE(0);
    const head = Object.fromEntries(fields(read(at + 4, headSize)));
    yield { at: at + 4 + headSize, size: head[3], type: head[1].toString() };
    at += 4 + headSize + head[3];
  }
}

function unpack({ read }, { at, size }) {
  const blob = Object.fromEntries(fields(read(at, size)));
  if (blob[3]) return zlib.inflateSync(blob[3]);
  if (blob[1]) return blob[1];
  throw new Error('Unknown compression in the OpenStreetMap extract');
}

function openBlock(buf) {
  const groups = [];
  let strings = [];
  for (const [id, value] of fields(buf)) {
    if (id === 1) strings = [...fields(value)].map(([, text]) => text);
    else if (id === 2) groups.push(value);
    else if (id === 17 && value !== 100) throw new Error('Unexpected granularity in the OpenStreetMap extract');
  }
  const text = new Array(strings.length);
  return { groups, text: (k) => (text[k] ??= strings[k].toString('utf8')) };
}

function tagsOf(keys, values, text) {
  const list = packed(values);
  return Object.fromEntries(packed(keys).map((k, i) => [text(k), text(list[i])]));
}

class Nodes {
  constructor() {
    this.count = 0;
    this.ids = [];
    this.lat = [];
    this.lon = [];
  }
  add(id, lat, lon) {
    const at = this.count % CHUNK;
    if (!at) {
      this.ids.push(new Float64Array(CHUNK));
      this.lat.push(new Int32Array(CHUNK));
      this.lon.push(new Int32Array(CHUNK));
    }
    this.ids.at(-1)[at] = id;
    this.lat.at(-1)[at] = lat;
    this.lon.at(-1)[at] = lon;
    this.count++;
  }
  get(id) {
    let lo = 0;
    let hi = this.count - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const [c, i] = [Math.floor(mid / CHUNK), mid % CHUNK];
      const found = this.ids[c][i];
      if (found === id) return { lat: this.lat[c][i] / 1e7, lon: this.lon[c][i] / 1e7 };
      if (found < id) lo = mid + 1;
      else hi = mid - 1;
    }
    return null;
  }
}

function readNodes(group, text, nodes, keep) {
  const dense = Object.fromEntries(fields(group));
  const ids = deltas(dense[1]);
  const lats = deltas(dense[8]);
  const lons = deltas(dense[9]);
  const pairs = packed(dense[10]);
  let p = 0;
  for (const [i, id] of ids.entries()) {
    nodes.add(id, lats[i], lons[i]);
    if (!pairs.length) continue;
    const tags = {};
    let tagged = false;
    for (; pairs[p]; p += 2) {
      tags[text(pairs[p])] = text(pairs[p + 1]);
      tagged = true;
    }
    p++;
    if (tagged && wantedNode(tags)) keep.push({ type: 'node', id, lat: lats[i] / 1e7, lon: lons[i] / 1e7, tags });
  }
}

const isDeck = (t) => t.man_made === 'bridge';

export const wantedNode = (t) =>
  t.natural === 'tree' ||
  STATION.test(t.railway || '') ||
  !!(t.highway || t.shop || t.amenity || t.place || t.traffic_sign || t.traffic_calming) ||
  t.leisure === 'playground' ||
  !!landmarkKind(t);

export const wantedWay = (t) =>
  WAY.some((k) => t[k]) ||
  /^(tram|platform)$/.test(t.railway || '') ||
  isDeck(t) ||
  /^(river|riverbank)$/.test(t.waterway || '') ||
  !!landmarkKind(t);

export const wantedRelation = (t) =>
  t.type === 'restriction' ||
  (t.type === 'multipolygon' &&
    (t.railway === 'platform' ||
      isDeck(t) ||
      [...AREA, ...OLD, 'building', 'shop', 'amenity'].some((k) => t[k]) ||
      !!landmarkKind(t)));

const MEMBER = ['node', 'way', 'relation'];

function readRelation(buf, text) {
  const r = Object.fromEntries(fields(buf));
  const roles = packed(r[8]);
  const types = packed(r[10]);
  const members = deltas(r[9]).map((ref, i) => ({ type: MEMBER[types[i]], ref, role: text(roles[i]) }));
  return { type: 'relation', id: r[1], tags: tagsOf(r[2], r[3], text), members };
}

function readWay(buf, text) {
  const w = Object.fromEntries(fields(buf));
  return { type: 'way', id: w[1], tags: tagsOf(w[2], w[3], text), nodes: deltas(w[8]) };
}

const middle = (points) => {
  const [lats, lons] = [points.map((p) => p.lat), points.map((p) => p.lon)];
  const half = (list) => (list.reduce((a, b) => Math.min(a, b)) + list.reduce((a, b) => Math.max(a, b))) / 2;
  return { lat: half(lats), lon: half(lons) };
};
const isSchool = (t) => /^(school|kindergarten)$/.test(t.amenity || '');
const byId = (a, b) => (a.type === b.type ? a.id - b.id : a.type < b.type ? -1 : 1);

export function readExtract(file, relation, regionOf, isRoad = (t) => !!t.highway, isOuterRoad = null) {
  const fd = fs.openSync(file, 'r');
  const read = (at, length) => {
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, at);
    return buf;
  };
  try {
    return collect({ size: fs.fstatSync(fd).size, read }, relation, regionOf, isRoad, isOuterRoad);
  } finally {
    fs.closeSync(fd);
  }
}

function collect(source, relation, regionOf, isRoad, isOuterRoad) {
  const nodes = new Nodes();
  const tagged = [];
  const relations = [];
  const wayBlobs = [];
  const wantedBorders = [relation].flat();
  const borders = new Map();
  let date = null;
  const eachWay = (visit) => {
    for (const blob of wayBlobs) {
      const { groups, text } = openBlock(unpack(source, blob));
      for (const group of groups) for (const [id, buf] of fields(group)) if (id === 3) visit(readWay(buf, text));
    }
  };
  for (const blob of blobs(source)) {
    const raw = unpack(source, blob);
    if (blob.type === 'OSMHeader') {
      const stamp = Object.fromEntries(fields(raw))[32];
      if (stamp) date = new Date(stamp * 1000).toISOString().replace('.000', '');
      continue;
    }
    const { groups, text } = openBlock(raw);
    let ways = false;
    for (const group of groups)
      for (const [id, buf] of fields(group)) {
        if (id === 1) throw new Error('Expected dense nodes in the OpenStreetMap extract');
        else if (id === 2) readNodes(buf, text, nodes, tagged);
        else if (id === 3) ways = true;
        else if (id === 4) {
          const r = readRelation(buf, text);
          if (wantedBorders.includes(r.id)) borders.set(r.id, r);
          else if (wantedRelation(r.tags)) relations.push(r);
        }
        if (ways) break;
      }
    if (ways) wayBlobs.push(blob);
  }
  for (const id of wantedBorders)
    if (!borders.has(id)) throw new Error(`Relation ${id} is not in the OpenStreetMap extract`);
  const boundaries = wantedBorders.map((id) => borders.get(id));
  const boundary = Array.isArray(relation) ? boundaries : boundaries[0];
  const shape = (refs) => refs.map((id) => nodes.get(id));
  const border = new Set(boundaries.flatMap((b) => b.members.filter((m) => m.type === 'way').map((m) => m.ref)));
  const lines = new Map();
  const outerRoads = [];
  eachWay((w) => {
    if (border.has(w.id)) lines.set(w.id, shape(w.nodes));
    if (!isOuterRoad?.(w.tags)) return;
    const geometry = shape(w.nodes);
    if (geometry.every(Boolean)) outerRoads.push({ ...w, geometry });
  });
  const joined = (r) => r.members.map((m) => (lines.has(m.ref) ? { ...m, geometry: lines.get(m.ref) } : m));
  for (const b of boundaries) b.members = joined(b);
  const inside = regionOf(boundary, outerRoads);
  const parts = new Set();
  for (const r of relations) if (r.tags.type !== 'restriction') for (const m of r.members) parts.add(m.ref);
  const elements = tagged.filter((n) => inside(n.lat, n.lon));
  const have = new Set(elements.map((n) => n.id));
  const kept = new Set();
  const near = new Set();
  eachWay((w) => {
    const wanted = wantedWay(w.tags);
    if (!wanted && !parts.has(w.id)) return;
    const geometry = shape(w.nodes);
    if (geometry.some((p) => !p)) return;
    if (parts.has(w.id)) lines.set(w.id, geometry);
    if (!geometry.some((p) => inside(p.lat, p.lon))) return;
    near.add(w.id);
    if (!wanted) return;
    kept.add(w.id);
    if (isSchool(w.tags)) w.center = middle(geometry);
    elements.push({ ...w, geometry });
    if (!isRoad(w.tags)) return;
    for (const [i, id] of w.nodes.entries())
      if (!have.has(id)) {
        have.add(id);
        elements.push({ type: 'node', id, ...geometry[i] });
      }
  });
  for (const r of relations) {
    const ways = r.members.filter((m) => m.type === 'way');
    if (r.tags.type === 'restriction') {
      if (ways.some((m) => kept.has(m.ref))) elements.push(r);
    } else if (ways.some((m) => near.has(m.ref))) {
      r.members = joined(r);
      const points = r.members.flatMap((m) => m.geometry || []);
      if (isSchool(r.tags)) r.center = middle(points);
      elements.push(r);
    }
  }
  return { boundary, elements: elements.sort(byId), osm3s: { timestamp_osm_base: date } };
}
