import { Color, DataUtils } from 'three';
import { heightAt } from '../core/levels.js';
import { bridgeFaces, bridgeSections } from './bridges.js';
import { profileLine, roadProfiles } from './road-height.js';
import { BUILDING_TILE, ON_ROAD } from '../core/tiles.js';
import { GLOW_KINDS, GeoB, LOD2_KINDS, LOOKS, ROOF_COLOURS, WALL_COLOURS, lod2Set, meshPart } from './lod2mesh.js';
import { farTrees, nearRoadFor, tileDetail, tileGround } from './stream-detail.js';

export const STREAM_TILE = 256;
export const ROAD = { walkY: 0.13, kerbTop: 0.135, kerbW: 0.18, markY: 0.02, uv: 0.22 };
const LANE_W = { zone: 2.75, town: 3.0, main: 3.25, land: 3.5, ramp: 4.5, motorway: 3.75 };
const WALK_W = { zone: 2.0, town: 2.0, main: 2.2 };
const SURFACE = { zone: 'zone', town: 'asph', main: 'asph', land: 'asph', ramp: 'ab', motorway: 'ab' };
export const ROAD_COLOURS = {
  asph: 0x4a4d53,
  zone: 0x595c62,
  ab: 0x42454a,
  walk: 0xb4b0a8,
  kerb: 0xd4d0c7,
  kerbV: 0xa9a59c,
  white: 0xf0f0ee,
};

const hyp = Math.hypot;

export function graphRoads(graph) {
  const lanes = new Map(graph.lanes.map(([i, f, b]) => [i, [f, b]]));
  const gaps = new Map(graph.duals.map(([i, g]) => [i, g]));
  const medians = new Map((graph.medians || []).map(([i, side]) => [i, side]));
  const nodes = graph.nodes.map(([x, z, f]) => ({ x, z, sig: !!(f & 1), arms: [] }));
  const roads = graph.edges.map(([a, b, kind, f, , , sh], i) => {
    const pts = [{ x: graph.nodes[a][0], z: graph.nodes[a][1] }];
    for (let k = 0; k + 1 < sh.length; k += 2) pts.push({ x: sh[k], z: sh[k + 1] });
    pts.push({ x: graph.nodes[b][0], z: graph.nodes[b][1] });
    const oneway = !!(f & 1);
    const vb = !!(f & 2);
    const lw = vb ? 2.75 : LANE_W[kind] || 3;
    const nl = lanes.get(i) || [1, 1];
    const gap = gaps.get(i) || 0;
    const cs = gap ? Math.min(12, Math.max(0, gap - (nl[0] + nl[1]) * lw * 0.5)) : 0;
    const width = oneway ? Math.max(4, nl[0] * lw) : (nl[0] + nl[1]) * lw + cs;
    const hw = width / 2 + (kind === 'motorway' ? 0.75 : 0);
    const sw = vb || f & 32 ? 0 : WALK_W[kind] || 0;
    const road = {
      i,
      a,
      b,
      pts,
      kind,
      hw,
      sw,
      med: medians.get(i) || 0,
      cs,
      lw,
      nl,
      oneway,
      vb,
      lot: !!(f & 32),
      dead: !!(f & 8),
      surface: vb ? 'zone' : SURFACE[kind] || 'asph',
      center: !oneway && !vb && kind !== 'zone' && kind !== 'ramp' && kind !== 'motorway',
      edgeLine: kind === 'land' || kind === 'ramp' || kind === 'motorway',
      len: lengthOf(pts),
      trimA: 0,
      trimB: 0,
    };
    nodes[a].arms.push({ r: i, end: 0 });
    nodes[b].arms.push({ r: i, end: 1 });
    return road;
  });
  junctionTrims(roads, nodes);
  return { roads, nodes };
}

function lengthOf(pts) {
  let L = 0;
  for (let k = 1; k < pts.length; k++) L += hyp(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z);
  return L;
}

function armDir(road, end) {
  const p = road.pts;
  const [a, b] = end === 0 ? [p[0], p[1]] : [p[p.length - 1], p[p.length - 2]];
  const L = hyp(b.x - a.x, b.z - a.z) || 1;
  return { x: (b.x - a.x) / L, z: (b.z - a.z) / L };
}

export function mapRoads(M) {
  const profiles = roadProfiles(M);
  const edges = M.edgeList;
  const nodeIds = M.nodeList.map((n) => n.id);
  const nodeAt = new Map(nodeIds.map((id, i) => [id, i]));
  const nodes = M.nodeList.map((n) => ({ x: n.x, z: n.z, sig: n.type === 'light', arms: [] }));
  const roads = edges.map((e, i) => {
    const profile = profiles?.get(e);
    const line = profile ? profileLine(e, profile) : e.poly;
    const pts = line.p.map(({ x, z }, k) => (profile ? { x, z, y: heightAt(profile, line.cum[k]) } : { x, z }));
    const a = nodeAt.get(e.na.id);
    const b = nodeAt.get(e.nb.id);
    const kind = e.kind;
    const vb = !!e.vb;
    nodes[a].arms.push({ r: i, end: 0 });
    nodes[b].arms.push({ r: i, end: 1 });
    return {
      i,
      a,
      b,
      pts,
      kind,
      spans: profile && e.levels,
      sections: profile ? bridgeSections(e, line, pts) : null,
      hw: e.hw,
      sw: e.sw || 0,
      med: e.median ? e.median.sd : 0,
      cs: e.cs || 0,
      lw: e.lw,
      nl: e.nl || [1, 1],
      oneway: !!e.oneway,
      vb,
      lot: !!e.lot,
      dead: !!e.dead,
      surface: vb ? 'zone' : SURFACE[kind] || 'asph',
      center: !!e.center,
      edgeLine: !!e.edgeLine,
      len: e.poly.len,
      trimA: e.trimA || 0,
      trimB: e.trimB || 0,
      bay: e.bay ? { s0: e.bay.s0, s1: e.bay.s1, side: e.bay.side } : null,
      laneEnd: e.laneEnd || null,
    };
  });
  taperRoads(roads, nodes);
  return { roads, nodes };
}

const TAPER = 40;

export function taperRoads(roads, nodes) {
  for (const n of nodes) {
    if (n.arms.length !== 2) continue;
    const [p, q] = n.arms;
    const a = roads[p.r];
    const b = roads[q.r];
    if (a === b || a.kind !== 'motorway' || b.kind !== 'motorway' || a.oneway !== b.oneway) continue;
    for (const [r, end, o] of [
      [a, p.end, b],
      [b, q.end, a],
    ])
      if (r.hw > o.hw + 0.5) {
        r.taper = r.taper || [null, null];
        r.taper[end] = { hw: o.hw, nl: o.nl[0] };
      }
  }
}

export function junctionTrims(roads, nodes) {
  for (const n of nodes) {
    if (n.arms.length < 3) continue;
    const dirs = n.arms.map((a) => armDir(roads[a.r], a.end));
    n.arms.forEach((arm, k) => {
      const r = roads[arm.r];
      let t = 0;
      n.arms.forEach((o, m) => {
        if (m === k) return;
        const sn = Math.abs(dirs[k].x * dirs[m].z - dirs[k].z * dirs[m].x);
        if (sn > 0.3) t = Math.max(t, (roads[o.r].hw + 0.5) / sn);
      });
      t = Math.min(t + (r.kind === 'zone' ? 3.5 : 5), r.len * 0.45);
      if (arm.end === 0) r.trimA = t;
      else r.trimB = t;
    });
  }
}

export function slicePts(pts, s0, s1) {
  const out = [];
  let acc = 0;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    const L = hyp(b.x - a.x, b.z - a.z);
    const from = Math.max(s0, acc);
    const to = Math.min(s1, acc + L);
    if (to > from) {
      const at = (s) => {
        if (s === acc) return a;
        if (s === acc + L) return b;
        const t = (s - acc) / L;
        return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: (a.y || 0) + ((b.y || 0) - (a.y || 0)) * t };
      };
      if (!out.length) out.push(at(from));
      out.push(at(to));
    }
    if (acc + L >= s1) break;
    acc += L;
  }
  return out.length > 1 ? out : [];
}

export function offsetPts(pts, d) {
  return pts.map((p, k) => {
    const a = pts[Math.max(0, k - 1)];
    const b = pts[Math.min(pts.length - 1, k + 1)];
    const n1 = k > 0 ? norm(pts[k - 1], p) : norm(p, pts[k + 1]);
    const n2 = k < pts.length - 1 ? norm(p, pts[k + 1]) : n1;
    let nx = n1.x + n2.x;
    let nz = n1.z + n2.z;
    const L = hyp(nx, nz) || 1;
    nx /= L;
    nz /= L;
    const cos = Math.max(0.5, nx * n1.x + nz * n1.z);
    if (a === b) return { x: p.x + nx * d, z: p.z + nz * d };
    return { x: p.x + (nx * d) / cos, z: p.z + (nz * d) / cos, y: p.y };
  });
}

function norm(a, b) {
  const L = hyp(b.x - a.x, b.z - a.z) || 1;
  return { x: -(b.z - a.z) / L, z: (b.x - a.x) / L };
}

class Buf {
  constructor() {
    this.pos = [];
    this.col = [];
    this.idx = [];
    this.n = 0;
  }
  v(x, y, z, c) {
    this.pos.push(x, y, z);
    if (c) this.col.push(c.r, c.g, c.b);
    return this.n++;
  }
  tri(a, b, c) {
    this.idx.push(a, b, c);
  }
}

function strip(buf, line, oL, oR, y, keep, c) {
  if (line.length < 2) return;
  const A = offsetPts(line, oL);
  const B = offsetPts(line, oR);
  for (let k = 1; k < line.length; k++) {
    const mx = (line[k].x + line[k - 1].x) / 2;
    const mz = (line[k].z + line[k - 1].z) / 2;
    if (!keep(mx, mz)) continue;
    const a0 = buf.v(A[k - 1].x, y + (line[k - 1].y || 0), A[k - 1].z, c);
    const b0 = buf.v(B[k - 1].x, y + (line[k - 1].y || 0), B[k - 1].z, c);
    const b1 = buf.v(B[k].x, y + (line[k].y || 0), B[k].z, c);
    const a1 = buf.v(A[k].x, y + (line[k].y || 0), A[k].z, c);
    buf.tri(a0, b0, b1);
    buf.tri(a0, b1, a1);
  }
}

function wall(buf, line, off, y0, y1, keep) {
  if (line.length < 2) return;
  const A = offsetPts(line, off);
  for (let k = 1; k < line.length; k++) {
    const mx = (line[k].x + line[k - 1].x) / 2;
    const mz = (line[k].z + line[k - 1].z) / 2;
    if (!keep(mx, mz)) continue;
    const a = buf.v(A[k - 1].x, y0 + (line[k - 1].y || 0), A[k - 1].z);
    const b = buf.v(A[k].x, y0 + (line[k].y || 0), A[k].z);
    const c = buf.v(A[k].x, y1 + (line[k].y || 0), A[k].z);
    const d = buf.v(A[k - 1].x, y1 + (line[k - 1].y || 0), A[k - 1].z);
    buf.tri(a, b, c);
    buf.tri(a, c, d);
  }
}

function dashed(buf, line, off, w, on, gap, keep) {
  const L = lengthOf(line);
  for (let s = 1; s < L - 1.5; s += on + gap)
    strip(buf, slicePts(line, s, Math.min(s + on, L - 1)), off - w / 2, off + w / 2, ROAD.markY, keep);
}

function hull(points) {
  const p = points.slice().sort((a, b) => a.x - b.x || a.z - b.z);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lower = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper = [];
  for (const q of p.slice().reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function junctionPatch(buf, node, roads, y, c) {
  const arm = node.arms[0];
  const line = roads[arm.r].pts;
  const pts = [{ x: node.x, z: node.z, y: line[arm.end ? line.length - 1 : 0].y || 0 }];
  for (const arm of node.arms) {
    const r = roads[arm.r];
    const t = arm.end === 0 ? r.trimA : r.len - r.trimB;
    const seg = arm.end === 0 ? slicePts(r.pts, 0, t + 0.5) : slicePts(r.pts, t - 0.5, r.len);
    if (seg.length < 2) continue;
    for (const d of [-r.hw, r.hw]) for (const q of offsetPts(seg, d)) pts.push(q);
  }
  const ring = hull(pts);
  if (ring.length < 3) return;
  const cx = ring.reduce((s, q) => s + q.x, 0) / ring.length;
  const cz = ring.reduce((s, q) => s + q.z, 0) / ring.length;
  const o = buf.v(cx, y + ring.reduce((sum, q) => sum + (q.y || 0), 0) / ring.length, cz, c);
  const first = buf.n;
  for (const q of ring) buf.v(q.x, y + (q.y || 0), q.z, c);
  for (let k = 0; k < ring.length; k++) buf.tri(o, first + k, first + ((k + 1) % ring.length));
}

export function roadIndex(roads, nodes, size = STREAM_TILE) {
  const byTile = new Map();
  const at = (k) => {
    if (!byTile.has(k)) byTile.set(k, { roads: new Set(), nodes: [] });
    return byTile.get(k);
  };
  roads.forEach((r, i) => {
    const pad = r.hw + r.sw + 2;
    const xs = r.pts.map((p) => p.x);
    const zs = r.pts.map((p) => p.z);
    for (let a = Math.floor((Math.min(...xs) - pad) / size); a <= Math.floor((Math.max(...xs) + pad) / size); a++)
      for (let b = Math.floor((Math.min(...zs) - pad) / size); b <= Math.floor((Math.max(...zs) + pad) / size); b++)
        at(a + ',' + b).roads.add(i);
  });
  nodes.forEach((n, i) => {
    if (n.arms.length >= 3) at(Math.floor(n.x / size) + ',' + Math.floor(n.z / size)).nodes.push(i);
  });
  return byTile;
}

const linear = (hex) => new Color(hex);

function flatUp(buf) {
  const p = buf.pos;
  for (let k = 0; k < buf.idx.length; k += 3) {
    const [a, b, c] = [buf.idx[k] * 3, buf.idx[k + 1] * 3, buf.idx[k + 2] * 3];
    if ((p[b] - p[a]) * (p[c + 2] - p[a + 2]) > (p[b + 2] - p[a + 2]) * (p[c] - p[a])) {
      const t = buf.idx[k + 1];
      buf.idx[k + 1] = buf.idx[k + 2];
      buf.idx[k + 2] = t;
    }
  }
}

export function vertexNormals(pos, idx) {
  const n = new Float32Array(pos.length);
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k] * 3;
    const b = idx[k + 1] * 3;
    const c = idx[k + 2] * 3;
    const cbx = pos[c] - pos[b];
    const cby = pos[c + 1] - pos[b + 1];
    const cbz = pos[c + 2] - pos[b + 2];
    const abx = pos[a] - pos[b];
    const aby = pos[a + 1] - pos[b + 1];
    const abz = pos[a + 2] - pos[b + 2];
    const nx = cby * abz - cbz * aby;
    const ny = cbz * abx - cbx * abz;
    const nz = cbx * aby - cby * abx;
    for (const v of [a, b, c]) {
      n[v] += nx;
      n[v + 1] += ny;
      n[v + 2] += nz;
    }
  }
  for (let v = 0; v < n.length; v += 3) {
    const L = Math.hypot(n[v], n[v + 1], n[v + 2]) || 1;
    n[v] /= L;
    n[v + 1] /= L;
    n[v + 2] /= L;
  }
  return n;
}

function pack(src, ox, oz, opts = {}) {
  const count = src.pos.length / 3;
  const pos = new Float32Array(src.pos.length);
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let k = 0; k < src.pos.length; k += 3) {
    const x = src.pos[k] - ox;
    const y = src.pos[k + 1];
    const z = src.pos[k + 2] - oz;
    pos[k] = x;
    pos[k + 1] = y;
    pos[k + 2] = z;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  const idx = count > 65535 ? new Uint32Array(src.idx) : new Uint16Array(src.idx);
  const out = {
    pos,
    idx,
    sphere: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, hyp(x1 - x0, y1 - y0, z1 - z0) / 2],
  };
  out.nrm = new Int8Array(count * 4);
  if (opts.flat) for (let v = 0; v < count; v++) out.nrm[v * 4 + 1] = 127;
  else {
    const n = vertexNormals(pos, idx);
    for (let v = 0; v < count; v++) for (let q = 0; q < 3; q++) out.nrm[v * 4 + q] = Math.round(n[v * 3 + q] * 127);
  }
  if (opts.uvFlat) {
    out.uv = new Float32Array((src.pos.length / 3) * 2);
    for (let v = 0; v < count; v++) {
      out.uv[v * 2] = src.pos[v * 3] * ROAD.uv;
      out.uv[v * 2 + 1] = src.pos[v * 3 + 2] * ROAD.uv;
    }
  } else if (src.uv) out.uv = new Float32Array(src.uv);
  if (src.col && src.col.length) {
    out.col = new Uint16Array(count * 4);
    const one = DataUtils.toHalfFloat(1);
    for (let v = 0; v < count; v++) {
      for (let q = 0; q < 3; q++) out.col[v * 4 + q] = DataUtils.toHalfFloat(src.col[v * 3 + q]);
      out.col[v * 4 + 3] = one;
    }
  }
  if (opts.seed) out.seed = new Float32Array(src.sd);
  return out;
}

const bytesOf = (m) => ['pos', 'nrm', 'uv', 'col', 'seed', 'idx'].reduce((s, k) => s + (m[k] ? m[k].byteLength : 0), 0);

function roadTester(roads, keys) {
  const segs = [];
  for (const i of keys) {
    const r = roads[i];
    for (let k = 1; k < r.pts.length; k++) segs.push({ a: r.pts[k - 1], b: r.pts[k], w: r.hw });
  }
  return (x, z) =>
    segs.some(({ a, b, w }) => {
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      return hyp(a.x + dx * t - x, a.z + dz * t - z) < w;
    });
}

export function tileParts(decoded, i, j, size = STREAM_TILE) {
  const out = [];
  for (const tile of decoded)
    tile.parts.forEach((p, k) => {
      if (Math.floor(p[1][0] / size) === i && Math.floor(p[1][1] / size) === j)
        out.push({ rec: p, flag: tile.flags[k] });
    });
  return out;
}

export function buildingTilesFor(i, j, size = STREAM_TILE) {
  const s = BUILDING_TILE.size;
  const x0 = i * size;
  const z0 = j * size;
  const out = [];
  for (let a = Math.floor(x0 / s); a <= Math.floor((x0 + size - 1e-6) / s); a++)
    for (let b = Math.floor(z0 / s); b <= Math.floor((z0 + size - 1e-6) / s); b++) out.push([a, b]);
  return out;
}

export function meshTile(job) {
  const { i, j, parts, roads, nodes, keys, detail, size = STREAM_TILE } = job;
  const drawRoads = detail && !job.skipRoads;
  const wallC = job.walls || WALL_COLOURS;
  const roofC = job.roofs || ROOF_COLOURS;
  const ox = i * size;
  const oz = j * size;
  const inTile = (x, z) => x >= ox && x < ox + size && z >= oz && z < oz + size;
  const mine = keys ? [...keys.roads] : [];
  const onRoad = roadTester(roads, mine);
  const G = lod2Set();
  const sign = new GeoB();
  const look = job.look || LOOKS.vorstadt;
  let kept = 0;
  const keptParts = [];
  const realParts = [];
  for (const { rec, flag } of parts) {
    const [, [x, z, hl, hw]] = rec;
    if (flag & ON_ROAD && onRoad(x, z) && hl * hw < 400) continue;
    const part = meshPart(G, rec, wallC, roofC);
    if (part && part.fronts.length) realParts.push(part);
    keptParts.push(rec);
    kept++;
  }
  const decoded = job.decoded || [];
  const ground = tileGround(decoded, ox, oz, ox + size, oz + size);
  const extra = detail
    ? tileDetail({
        i,
        j,
        size,
        G,
        sign,
        parts: keptParts,
        realParts,
        ground,
        roads,
        keys,
        look,
        site: job.site,
        worldLamps: job.worldLamps,
      })
    : { props: {}, trees: new Float32Array(0), drives: [] };
  for (const ri of mine) if (roads[ri].sections) bridgeFaces(G.plain, roads[ri].sections, inTile);
  const meshes = [];
  const shell = new Buf();
  for (const k of LOD2_KINDS) {
    const g = G[k];
    if (!g.n) continue;
    if (detail) meshes.push({ mat: k, shadow: k !== 'wire', ...pack(g, ox, oz, { seed: !!GLOW_KINDS[k] }) });
    const base = shell.n;
    for (let v = 0; v < g.n; v++)
      shell.v(g.pos[v * 3], g.pos[v * 3 + 1], g.pos[v * 3 + 2], {
        r: g.col[v * 3],
        g: g.col[v * 3 + 1],
        b: g.col[v * 3 + 2],
      });
    for (const q of g.idx) shell.idx.push(base + q);
  }
  if (detail && sign.n) meshes.push({ mat: 'sign', shadow: false, ...pack(sign, ox, oz, { seed: true }) });
  if (detail && extra.yardSign && extra.yardSign.n)
    meshes.push({ mat: 'yardSign', shadow: false, ...pack(extra.yardSign, ox, oz) });
  const blobs = farTrees(ground, nearRoadFor(roads, keys));
  treeBlobs(shell, blobs);
  const surf = { asph: new Buf(), zone: new Buf(), ab: new Buf() };
  const walk = new Buf();
  const kerb = new Buf();
  const kerbV = new Buf();
  const white = new Buf();
  const shellRoad = new Buf();
  const tint = Object.fromEntries(Object.entries(ROAD_COLOURS).map(([k, h]) => [k, linear(h)]));
  for (const ri of mine) {
    const r = roads[ri];
    if (r.lot) continue;
    const core = slicePts(r.pts, r.trimA, r.len - r.trimB);
    if (core.length < 2) continue;
    strip(shellRoad, core, -r.hw, r.hw, 0, inTile, tint[r.surface]);
    if (r.sw) {
      if (r.med !== 1) strip(shellRoad, core, r.hw, r.hw + r.sw, ROAD.walkY, inTile, tint.walk);
      if (r.med !== -1) strip(shellRoad, core, -r.hw - r.sw, -r.hw, ROAD.walkY, inTile, tint.walk);
    }
    if (!drawRoads) continue;
    if (r.taper) taperSurface(surf[r.surface], core, r, inTile);
    else strip(surf[r.surface], core, -r.hw, r.hw, 0, inTile);
    if (r.sw)
      for (const side of [1, -1]) {
        const a = side * r.hw;
        const b = side * (r.hw + ROAD.kerbW);
        const c = side * (r.hw + r.sw);
        if (side !== r.med) strip(walk, core, Math.min(b, c), Math.max(b, c), ROAD.walkY, inTile);
        for (const [piece, top] of kerbPieces(core, r, ri, side, extra.drives)) {
          strip(kerb, piece, Math.min(a, b), Math.max(a, b), top, inTile);
          wall(kerbV, piece, a, -0.02, top, inTile);
        }
      }
    if (r.taper) taperMarks(white, core, r, inTile);
    else marks(white, r, core, inTile);
  }
  for (const ni of keys ? keys.nodes : []) {
    const n = nodes[ni];
    const wide = n.arms.map((a) => roads[a.r]).sort((p, q) => q.hw - p.hw)[0];
    junctionPatch(shellRoad, n, roads, 0.004, tint[wide.surface]);
    if (drawRoads) {
      junctionPatch(surf[wide.surface], n, roads, 0.004);
      corners(walk, kerb, kerbV, n, roads);
    }
  }
  if (detail) {
    for (const [k, b] of Object.entries(surf))
      if (b.n) {
        flatUp(b);
        meshes.push({ mat: k, shadow: false, ...pack(b, ox, oz, { flat: true, uvFlat: true }) });
      }
    if (walk.n) {
      flatUp(walk);
      meshes.push({ mat: 'walk', shadow: false, ...pack(walk, ox, oz, { flat: true, uvFlat: true }) });
    }
    if (kerb.n) {
      flatUp(kerb);
      meshes.push({ mat: 'kerb', shadow: false, ...pack(kerb, ox, oz, { flat: true, uvFlat: true }) });
    }
    if (kerbV.n) meshes.push({ mat: 'kerbV', shadow: false, ...pack(kerbV, ox, oz) });
    if (white.n) {
      flatUp(white);
      meshes.push({ mat: 'white', shadow: false, decal: true, ...pack(white, ox, oz, { flat: true, uvFlat: true }) });
    }
  }
  flatUp(shellRoad);
  const all = new Buf();
  for (const src of [shell, shellRoad]) {
    const base = all.n;
    for (const v of src.pos) all.pos.push(v);
    for (const v of src.col) all.col.push(v);
    all.n += src.n;
    for (const q of src.idx) all.idx.push(base + q);
  }
  const shellMesh = all.n ? { mat: 'shell', shadow: false, ...pack(all, ox, oz) } : null;
  const tris = meshes.reduce((s, m) => s + m.idx.length / 3, 0);
  return {
    i,
    j,
    props: extra.props,
    trees: extra.trees,
    detail: !!detail,
    ox,
    oz,
    parts: kept,
    meshes,
    shell: shellMesh,
    tris,
    shellTris: shellMesh ? shellMesh.idx.length / 3 : 0,
    bytes: meshes.reduce((s, m) => s + bytesOf(m), 0) + (shellMesh ? bytesOf(shellMesh) : 0),
  };
}

function densify(pts, step) {
  const out = [pts[0]];
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    const L = hyp(b.x - a.x, b.z - a.z);
    const m = Math.max(1, Math.ceil(L / step));
    for (let j = 1; j <= m; j++) {
      const t = j / m;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: (a.y || 0) + ((b.y || 0) - (a.y || 0)) * t });
    }
  }
  return out;
}

function varStrip(buf, line, off, y, keep, c) {
  if (line.length < 2) return;
  const O = offsetPts(line, 1);
  let s = 0;
  const at = (k, d) => ({ x: line[k].x + (O[k].x - line[k].x) * d, z: line[k].z + (O[k].z - line[k].z) * d });
  for (let k = 1; k < line.length; k++) {
    const s0 = s;
    s += hyp(line[k].x - line[k - 1].x, line[k].z - line[k - 1].z);
    const mx = (line[k].x + line[k - 1].x) / 2;
    const mz = (line[k].z + line[k - 1].z) / 2;
    if (!keep(mx, mz)) continue;
    const [l0, r0] = off(s0);
    const [l1, r1] = off(s);
    const a0 = at(k - 1, l0);
    const b0 = at(k - 1, r0);
    const b1 = at(k, r1);
    const a1 = at(k, l1);
    const y0 = y + (line[k - 1].y || 0);
    const y1 = y + (line[k].y || 0);
    const i0 = buf.v(a0.x, y0, a0.z, c);
    const i1 = buf.v(b0.x, y0, b0.z, c);
    const i2 = buf.v(b1.x, y1, b1.z, c);
    const i3 = buf.v(a1.x, y1, a1.z, c);
    buf.tri(i0, i1, i2);
    buf.tri(i0, i2, i3);
  }
}

function taperParts(core, r) {
  const L = lengthOf(core);
  const ta = r.taper[0] ? Math.min(TAPER, L / 2) : 0;
  const tb = r.taper[1] ? Math.min(TAPER, L / 2) : 0;
  const hwAt = (s) => {
    let w = r.hw;
    if (ta && s < ta) w = r.taper[0].hw + (r.hw - r.taper[0].hw) * (s / ta);
    if (tb && s > L - tb) w = Math.min(w, r.taper[1].hw + (r.hw - r.taper[1].hw) * ((L - s) / tb));
    return w;
  };
  return { L, ta, tb, hwAt };
}

function taperSurface(buf, core, r, keep) {
  const { L, ta, tb, hwAt } = taperParts(core, r);
  strip(buf, slicePts(core, ta, L - tb), -r.hw, r.hw, 0, keep);
  const fill = (s0, s1) => {
    if (s1 - s0 < 0.1) return;
    const line = densify(slicePts(core, s0, s1), 4);
    varStrip(buf, line, (s) => [-hwAt(s0 + s), hwAt(s0 + s)], 0, keep);
  };
  fill(0, ta);
  fill(L - tb, L);
}

function taperMarks(white, core, r, keep) {
  const { L, ta, tb, hwAt } = taperParts(core, r);
  const mid = slicePts(core, ta, L - tb);
  marks(white, { ...r, taper: null, trimA: r.trimA + ta }, mid, keep);
  const side = (s0, s1, tp) => {
    if (s1 - s0 < 0.1) return;
    const line = densify(slicePts(core, s0, s1), 4);
    const w = (s) => hwAt(s0 + s);
    varStrip(white, line, (s) => [-w(s) + 0.2, -w(s) + 0.38], ROAD.markY, keep);
    varStrip(white, line, (s) => [w(s) - 0.38, w(s) - 0.2], ROAD.markY, keep);
    for (let k = 1; k < tp.nl; k++) {
      const o = (s) => -w(s) + 0.75 + k * r.lw;
      for (let a = 1; a < s1 - s0 - 1.5; a += 18) {
        const part = densify(slicePts(line, a, Math.min(a + 6, s1 - s0 - 1)), 3);
        varStrip(white, part, (s) => [o(a + s) - 0.075, o(a + s) + 0.075], ROAD.markY, keep);
      }
    }
  };
  if (ta) side(0, ta, r.taper[0]);
  if (tb) side(L - tb, L, r.taper[1]);
}

function marks(white, r, core, keep) {
  if (r.kind === 'ramp' || r.kind === 'motorway') {
    strip(white, core, -r.hw + 0.2, -r.hw + 0.38, ROAD.markY, keep);
    strip(white, core, r.hw - 0.38, r.hw - 0.2, ROAD.markY, keep);
    if (r.kind === 'motorway')
      for (let k = 1; k < r.nl[0]; k++) {
        const off = -r.hw + 0.75 + k * r.lw;
        const le = r.laneEnd;
        if (le && le.k === k) {
          const a = Math.max(0, le.s0 - r.trimA);
          const b = Math.max(a, le.s1 - r.trimA);
          dashed(white, slicePts(core, 0, a), off, 0.15, 6, 12, keep);
          strip(white, slicePts(core, a, b), off - 0.15, off + 0.15, ROAD.markY, keep);
          dashed(white, slicePts(core, b, lengthOf(core)), off, 0.15, 6, 12, keep);
        } else dashed(white, core, off, 0.15, 6, 12, keep);
      }
    return;
  }
  if (r.cs) {
    strip(white, core, r.cs / 2 - 0.06, r.cs / 2 + 0.06, ROAD.markY, keep);
    strip(white, core, -r.cs / 2 - 0.06, -r.cs / 2 + 0.06, ROAD.markY, keep);
  } else if (r.center) dashed(white, core, 0, 0.12, r.kind === 'land' ? 4 : 3, r.kind === 'land' ? 8 : 6, keep);
  if (r.oneway) for (let k = 1; k < r.nl[0]; k++) dashed(white, core, -r.hw + k * r.lw, 0.12, 3, 6, keep);
  else
    for (const [idx, sg] of [
      [0, 1],
      [1, -1],
    ])
      for (let k = 1; k < r.nl[idx]; k++) dashed(white, core, sg * (r.cs / 2 + k * r.lw), 0.12, 3, 6, keep);
  if (r.edgeLine) {
    strip(white, core, -r.hw + 0.2, -r.hw + 0.34, ROAD.markY, keep);
    strip(white, core, r.hw - 0.34, r.hw - 0.2, ROAD.markY, keep);
  }
}

export function signalHeads(roads, nodes) {
  const out = [];
  for (const n of nodes) {
    if (!n.sig || n.arms.length < 3) continue;
    for (const arm of n.arms) {
      const r = roads[arm.r];
      if (r.oneway && arm.end === 0) continue;
      const t = arm.end === 0 ? r.trimA : r.len - r.trimB;
      const seg = slicePts(r.pts, Math.max(0, t - 1), Math.min(r.len, t + 1));
      if (seg.length < 2) continue;
      const [a, b] = arm.end === 0 ? [seg[1], seg[0]] : [seg[0], seg[1]];
      const L = hyp(b.x - a.x, b.z - a.z) || 1;
      const dx = (b.x - a.x) / L;
      const dz = (b.z - a.z) / L;
      const o = r.hw + Math.min(1.2, r.sw ? r.sw * 0.5 : 1);
      out.push({ x: b.x - dz * o, z: b.z + dx * o, h: Math.atan2(dz, dx) });
    }
  }
  return out;
}

function kerbPieces(core, r, ri, side, drives) {
  const cut = drives
    .filter((d) => d.ri === ri && d.side === side)
    .map((d) => [d.s0 - r.trimA, d.s1 - r.trimA])
    .sort((p, q) => p[0] - q[0]);
  const L = lengthOf(core);
  const out = [];
  let at = 0;
  for (const [a, b] of cut) {
    const s0 = Math.max(at, a);
    const s1 = Math.min(L, b);
    if (s1 <= s0) continue;
    if (s0 > at) out.push([slicePts(core, at, s0), ROAD.kerbTop]);
    out.push([slicePts(core, s0, s1), 0.03]);
    at = s1;
  }
  if (at < L) out.push([at > 0 ? slicePts(core, at, L) : core, ROAD.kerbTop]);
  return out.filter(([p]) => p.length > 1);
}

function corners(walk, kerb, kerbV, n, roads) {
  const arms = n.arms
    .map((arm) => {
      const r = roads[arm.r];
      const d = armDir(r, arm.end);
      const t = arm.end === 0 ? r.trimA : r.len - r.trimB;
      const seg = arm.end === 0 ? slicePts(r.pts, t, t + 1) : slicePts(r.pts, t - 1, t).reverse();
      return { r, d, at: seg[0], ang: Math.atan2(d.z, d.x) };
    })
    .filter((a) => a.at)
    .sort((p, q) => p.ang - q.ang);
  for (let k = 0; k < arms.length; k++) {
    const A = arms[k];
    const B = arms[(k + 1) % arms.length];
    let gap = B.ang - A.ang;
    if (gap <= 0) gap += Math.PI * 2;
    if (gap > 3.4 || !A.r.sw || !B.r.sw) continue;
    const right = (q) => ({ x: -q.d.z, z: q.d.x });
    const left = (q) => ({ x: q.d.z, z: -q.d.x });
    const curve = (oA, oB) => {
      const ra = right(A);
      const lb = left(B);
      const p0 = { x: A.at.x + ra.x * oA, z: A.at.z + ra.z * oA };
      const p2 = { x: B.at.x + lb.x * oB, z: B.at.z + lb.z * oB };
      const den = A.d.x * B.d.z - A.d.z * B.d.x;
      let c = { x: (p0.x + p2.x) / 2, z: (p0.z + p2.z) / 2 };
      if (Math.abs(den) > 0.2) {
        const t = ((p2.x - p0.x) * B.d.z - (p2.z - p0.z) * B.d.x) / den;
        const q = { x: p0.x + A.d.x * t, z: p0.z + A.d.z * t };
        if (hyp(q.x - n.x, q.z - n.z) < 40) c = q;
      }
      const out = [];
      for (let k2 = 0; k2 <= 8; k2++) {
        const t = k2 / 8;
        const u = 1 - t;
        out.push({
          x: u * u * p0.x + 2 * u * t * c.x + t * t * p2.x,
          y: (A.at.y || 0) * u + (B.at.y || 0) * t,
          z: u * u * p0.z + 2 * u * t * c.z + t * t * p2.z,
        });
      }
      return out;
    };
    const inner = curve(A.r.hw, B.r.hw);
    const edge = curve(A.r.hw + ROAD.kerbW, B.r.hw + ROAD.kerbW);
    const outer = curve(A.r.hw + A.r.sw, B.r.hw + B.r.sw);
    band(kerb, inner, edge, ROAD.kerbTop);
    band(walk, edge, outer, ROAD.walkY);
    for (let k2 = 1; k2 < inner.length; k2++) {
      const a = kerbV.v(inner[k2 - 1].x, -0.02 + inner[k2 - 1].y, inner[k2 - 1].z);
      const b = kerbV.v(inner[k2].x, -0.02 + inner[k2].y, inner[k2].z);
      const c = kerbV.v(inner[k2].x, ROAD.kerbTop + inner[k2].y, inner[k2].z);
      const d = kerbV.v(inner[k2 - 1].x, ROAD.kerbTop + inner[k2 - 1].y, inner[k2 - 1].z);
      kerbV.tri(a, b, c);
      kerbV.tri(a, c, d);
    }
  }
}

function band(buf, A, B, y) {
  for (let k = 1; k < A.length; k++) {
    const a0 = buf.v(A[k - 1].x, y + (A[k - 1].y || 0), A[k - 1].z);
    const b0 = buf.v(B[k - 1].x, y + (B[k - 1].y || 0), B[k - 1].z);
    const b1 = buf.v(B[k].x, y + (B[k].y || 0), B[k].z);
    const a1 = buf.v(A[k].x, y + (A[k].y || 0), A[k].z);
    buf.tri(a0, b0, b1);
    buf.tri(a0, b1, a1);
  }
}

const LEAF = [new Color(0x4d6b38), new Color(0x5b7a40), new Color(0x46603a)];
const TRUNK = new Color(0x5a4636);

function treeBlobs(buf, list) {
  for (let k = 0; k + 2 < list.length; k += 3) {
    const x = list[k];
    const z = list[k + 1];
    const s = list[k + 2] * (0.85 + ((((x * 7.3 + z * 3.1) % 1) + 1) % 1) * 0.4);
    const leaf = LEAF[Math.abs(Math.floor(x + z)) % LEAF.length];
    const r = 2.4 * s;
    const y0 = 2.2 * s;
    const y1 = 9 * s;
    const top = buf.v(x, y1, z, leaf);
    const low = buf.v(x, y0, z, leaf);
    const ring = [];
    for (let a = 0; a < 5; a++) {
      const t = (a / 5) * Math.PI * 2 + x;
      ring.push(buf.v(x + Math.cos(t) * r, (y0 + y1) * 0.48, z + Math.sin(t) * r, leaf));
    }
    for (let a = 0; a < 5; a++) {
      buf.tri(top, ring[a], ring[(a + 1) % 5]);
      buf.tri(low, ring[(a + 1) % 5], ring[a]);
    }
    const t0 = buf.v(x - 0.15, 0, z, TRUNK);
    const t1 = buf.v(x + 0.15, 0, z, TRUNK);
    const t2 = buf.v(x, y0 + 0.2, z, TRUNK);
    buf.tri(t0, t1, t2);
  }
}
