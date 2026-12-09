import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { MAP, buildMap } from '../../js/core/map.js';
import { CW } from '../../js/core/carriageway.js';
import { SIM } from '../../js/core/state.js';
import { TOWNS as BUILT } from '../../js/data/towns.js';
import { TOWNS as SETUP, hasLeftLane, throughLanes } from '../../tools/build_towns.js';
import { BUILDINGS } from '../../js/data/buildings_offenbach.js';
import { decodeBuildingTile } from '../../js/core/tiles.js';

export const FIDELITY_DIR = path.join(import.meta.dirname, '..', 'fidelity');
export const REF_FILE = path.join(FIDELITY_DIR, 'offenbach-ref.json.gz');
export const BASELINE_FILE = path.join(FIDELITY_DIR, 'offenbach-baseline.json');

export const METRICS = {
  'streets.offsetMedian': { unit: 'm', better: 'lower', target: 0.5, what: 'game street centreline to OSM way' },
  'streets.offsetP95': { unit: 'm', better: 'lower', target: 1.5, what: 'game street centreline to OSM way' },
  'streets.coverageBox': { unit: '%', better: 'higher', target: 98, what: 'OSM street length in the game box' },
  'streets.coverageCity': { unit: '%', better: 'higher', target: 98, what: 'OSM street length in the city' },
  'junctions.offsetMedian': { unit: 'm', better: 'lower', target: 1, what: 'game junction to OSM junction' },
  'junctions.offsetP95': { unit: 'm', better: 'lower', target: 3, what: 'game junction to OSM junction' },
  'junctions.recallBox': { unit: '%', better: 'higher', target: 98, what: 'OSM junctions in the box found' },
  'speed.agreement': { unit: '%', better: 'higher', target: 98, what: 'street length with the OSM maxspeed' },
  'lanes.agreement': {
    unit: '%',
    better: 'higher',
    target: 95,
    what: 'street length with the OSM lanes per direction',
  },
  'turnLanes.recall': { unit: '%', better: 'higher', target: 90, what: 'OSM left-turn lanes found' },
  'turnLanes.precision': { unit: '%', better: 'higher', target: 90, what: 'game left-turn lanes that are real' },
  'signals.recall': { unit: '%', better: 'higher', target: 95, what: 'OSM signal sites found' },
  'signals.precision': { unit: '%', better: 'higher', target: 95, what: 'game signal junctions that are real' },
  'signals.offsetMedian': { unit: 'm', better: 'lower', target: 3, what: 'OSM signal to the game stop line' },
  'signs.recall': { unit: '%', better: 'higher', target: 90, what: 'OSM stop and give-way signs found' },
  'signs.precision': { unit: '%', better: 'higher', target: 90, what: 'game stop and give-way signs that are real' },
  'buildings.iouMedian': { unit: '', better: 'higher', target: 0.8, what: 'LoD2 footprint overlap (IoU)' },
  'buildings.coverage': { unit: '%', better: 'higher', target: 98, what: 'LoD2 buildings in the box with a match' },
  'buildings.heightErrMedian': { unit: 'm', better: 'lower', target: 1, what: 'game height minus LoD2 height' },
  'a3.coverage': { unit: '%', better: 'higher', target: 99, what: 'A 3 AS 52 to AS 53, both carriageways' },
  'a3.offsetP95': { unit: 'm', better: 'lower', target: 1, what: 'game Autobahn to the OSM A 3' },
  'a3.rampCoverage': { unit: '%', better: 'higher', target: 98, what: 'motorway_link length at AS 52 and AS 53' },
  'a3.bridges': { unit: '%', better: 'higher', target: 100, what: 'OSM bridges on that stretch on a level' },
};

const MATCH = 8;
const STEP = 5;

export function readRef(file = REF_FILE) {
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
}

export function offenbachShift() {
  const built = BUILT.find((t) => t.id === 'offenbach');
  const setup = SETUP.find((t) => t.id === 'offenbach');
  const kx = Math.cos((setup.lat * Math.PI) / 180) * 111320;
  const sx = (setup.start.lon - setup.lon) * kx;
  const sz = -(setup.start.lat - setup.lat) * 110540;
  const b = setup.box;
  const dx = built.geo ? built.geo[2] : built.start[0] - sx;
  const dz = built.geo ? built.geo[3] : built.start[1] - sz;
  return { dx, dz, box: { x0: -b.w0 + dx, x1: b.e + dx, z0: -b.n + dz, z1: b.s + dz } };
}

export function buildOffenbach(seed = 7) {
  const keep = SIM.opt.townStyle;
  SIM.opt.townStyle = 'auto';
  MAP.town = 'offenbach';
  MAP.seed = seed;
  MAP.built = false;
  try {
    buildMap();
  } finally {
    SIM.opt.townStyle = keep;
  }
  return MAP;
}

const quantile = (values, q) => {
  if (!values.length) return null;
  const s = values.toSorted((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const pct = (part, all) => (all ? (100 * part) / all : null);
const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);

function segIndex(lines, cell = 25) {
  const grid = new Map();
  const add = (k, item) => (grid.get(k) || grid.set(k, []).get(k)).push(item);
  for (const line of lines)
    for (let i = 0; i + 1 < line.p.length; i++) {
      const a = line.p[i];
      const b = line.p[i + 1];
      const gx0 = Math.floor(Math.min(a.x, b.x) / cell);
      const gx1 = Math.floor(Math.max(a.x, b.x) / cell);
      const gz0 = Math.floor(Math.min(a.z, b.z) / cell);
      const gz1 = Math.floor(Math.max(a.z, b.z) / cell);
      for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) add(gx + ',' + gz, { line, a, b });
    }
  return (x, z, radius, along) => {
    let best = null;
    let bestD = radius;
    const r = Math.ceil(radius / cell);
    const cx = Math.floor(x / cell);
    const cz = Math.floor(z / cell);
    for (let gx = cx - r; gx <= cx + r; gx++)
      for (let gz = cz - r; gz <= cz + r; gz++)
        for (const s of grid.get(gx + ',' + gz) || []) {
          const ex = s.b.x - s.a.x;
          const ez = s.b.z - s.a.z;
          const L2 = ex * ex + ez * ez || 1e-9;
          if (along && Math.abs(ex * along.dx + ez * along.dz) < 0.8 * Math.sqrt(L2)) continue;
          const t = Math.max(0, Math.min(1, ((x - s.a.x) * ex + (z - s.a.z) * ez) / L2));
          const d = Math.hypot(x - s.a.x - ex * t, z - s.a.z - ez * t);
          if (d < bestD) {
            bestD = d;
            best = { line: s.line, d, dir: { x: ex / Math.sqrt(L2), z: ez / Math.sqrt(L2) } };
          }
        }
    return best;
  };
}

function samples(points, step = STEP) {
  const out = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.round(L / step));
    for (let k = 0; k < n; k++)
      out.push({
        x: a.x + ((b.x - a.x) * (k + 0.5)) / n,
        z: a.z + ((b.z - a.z) * (k + 0.5)) / n,
        len: L / n,
        dx: (b.x - a.x) / (L || 1),
        dz: (b.z - a.z) / (L || 1),
      });
  }
  return out;
}

const nearestPoint = (list, x, z, radius) => {
  let best = null;
  let bestD = radius;
  for (const p of list) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best && { p: best, d: bestD };
};

function cluster(points, radius) {
  const sites = [];
  for (const p of points) {
    const s = sites.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < radius);
    if (s) {
      s.n++;
      s.x += (p.x - s.x) / s.n;
      s.z += (p.z - s.z) / s.n;
    } else sites.push({ ...p, n: 1 });
  }
  return sites;
}

export function speedOf(tag) {
  const m = String(tag || '');
  if (/^\d+$/.test(m)) return +m;
  if (/^DE:zone:?30$/.test(m)) return 30;
  if (m === 'DE:urban') return 50;
  if (m === 'DE:rural') return 100;
  if (m === 'walk' || m === 'DE:living_street') return 10;
  return null;
}

function referenceIn(ref, shift) {
  const at = (x, z) => ({ x: x + shift.dx, z: z + shift.dz });
  const line = (flat) => {
    const p = [];
    for (let i = 0; i + 1 < flat.length; i += 2) p.push(at(flat[i], flat[i + 1]));
    return p;
  };
  const ways = ref.ways.map((w) => ({ ...w, p: line(w.p) }));
  return {
    ways,
    junctions: ref.junctions.map(([x, z, degree, city]) => ({ ...at(x, z), degree, city })),
    signals: ref.signals.map(([x, z]) => at(x, z)),
    signs: ref.signs.map(([x, z, kind]) => ({ ...at(x, z), kind })),
    buildings: ref.buildings.map(([h, ...ring]) => ({ h, ring: line(ring) })),
    exits: Object.fromEntries(Object.entries(ref.exits).map(([k, [x, z]]) => [k, at(x, z)])),
  };
}

const inBox = (box, p) => p.x >= box.x0 && p.x <= box.x1 && p.z >= box.z0 && p.z <= box.z1;
const STREET = /^(trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$/;

const gameLanes = (e, idx) => (e.nl ? e.nl[idx] : 1);
const throughOf = (e, idx) => {
  const t = e.turns && e.turns[idx];
  return t ? Math.max(1, t.split('|').filter((q) => q.includes('S')).length) : e.nl[idx];
};

function osmLanes(hit, s) {
  const w = hit.line;
  const fwd = hit.dir.x * s.dx + hit.dir.z * s.dz > 0;
  if (w.ow) return [[fwd ? 0 : 1, throughLanes(w.ln, w.tf)]];
  const half = w.ln ? Math.max(1, Math.round(w.ln / 2)) : null;
  const ahead = throughLanes(w.lf || (w.ln && w.ln % 2 === 0) || w.ln === 1 ? w.lf || half : null, w.tf);
  const back = throughLanes(w.lb || (w.ln && w.ln % 2 === 0) || w.ln === 1 ? w.lb || half : null, w.tb);
  return fwd
    ? [
        [0, ahead],
        [1, back],
      ]
    : [
        [0, back],
        [1, ahead],
      ];
}

const turnCount = (t) => (t ? String(t).split('|').length : null);
function osmVisible(hit, s) {
  const w = hit.line;
  const fwd = hit.dir.x * s.dx + hit.dir.z * s.dz > 0;
  if (w.ow) return [[fwd ? 0 : 1, turnCount(w.tf) || w.ln]];
  let f = w.lf || null;
  let b = w.lb || turnCount(w.tb);
  if (!f && b && w.ln > b) f = w.ln - b;
  if (!b && f && w.ln > f) b = w.ln - f;
  if (!f && !b && w.ln && w.ln % 2 === 0) f = b = w.ln / 2;
  if (!f && !b && w.ln === 1) f = b = 1;
  return fwd
    ? [
        [0, f],
        [1, b],
      ]
    : [
        [0, b],
        [1, f],
      ];
}

export function carriageways(e) {
  if (!e.dual) return [{ p: e.poly.p }];
  const wide = Math.max(...(e.nl || [1, 1]));
  return [0, 1].map((idx) => {
    const n = e.nl ? e.nl[idx] : 1;
    const d = e.cs / 2 + e.lw * wide - (e.lw * n) / 2;
    return { p: (idx === 0 ? e.poly : e.poly.reversed()).offset(d).p };
  });
}

function streetMetrics(M, R, box) {
  const realEdges = M.edgeList.filter((e) => /^q/.test(e.id) && !e.lot);
  const refStreets = R.ways.filter((w) => STREET.test(w.c));
  const nearestRef = segIndex(refStreets);
  const offsets = [];
  let speedOk = 0;
  let speedAll = 0;
  let lanesOk = 0;
  let lanesAll = 0;
  for (const e of realEdges)
    for (const line of carriageways(e))
      for (const s of samples(line.p)) {
        const near = nearestRef(s.x, s.z, 40);
        offsets.push(near ? near.d : 40);
      }
  for (const e of realEdges)
    for (const s of samples(e.poly.p)) {
      const hit = nearestRef(s.x, s.z, MATCH, s);
      if (!hit) continue;
      const limit = speedOf(hit.line.ms);
      if (limit != null) {
        speedAll += s.len;
        if (limit === e.limit) speedOk += s.len;
      }
      for (const [idx, osm] of osmLanes(hit, s)) {
        if (!osm || (idx === 1 && e.oneway)) continue;
        lanesAll += s.len;
        if (osm === gameLanes(e, idx)) lanesOk += s.len;
      }
    }
  const nearestGame = segIndex(realEdges.flatMap(carriageways));
  const cover = (ways, keep) => {
    let all = 0;
    let hit = 0;
    for (const w of ways)
      for (const s of samples(w.p))
        if (keep(s)) {
          all += s.len;
          if (nearestGame(s.x, s.z, MATCH)) hit += s.len;
        }
    return pct(hit, all);
  };
  return {
    'streets.offsetMedian': quantile(offsets, 0.5),
    'streets.offsetP95': quantile(offsets, 0.95),
    'streets.coverageBox': cover(refStreets, (s) => inBox(box, s)),
    'streets.coverageCity': cover(
      R.ways.filter((w) => w.city),
      () => true,
    ),
    'speed.agreement': pct(speedOk, speedAll),
    'lanes.agreement': pct(lanesOk, lanesAll),
  };
}

function junctionMetrics(M, R, box) {
  const game = M.nodeList.filter((n) => /^Q/.test(n.id) && n.arms.length >= 3 && !n.arms.some((a) => a.e.lot));
  const ref = R.junctions.filter((j) => j.degree >= 3);
  const offsets = game.map((n) => {
    const hit = nearestPoint(ref, n.x, n.z, 60);
    return hit ? hit.d : 60;
  });
  const inside = ref.filter((j) => inBox(box, j));
  const found = inside.filter((j) => nearestPoint(game, j.x, j.z, 15)).length;
  return {
    'junctions.offsetMedian': quantile(offsets, 0.5),
    'junctions.offsetP95': quantile(offsets, 0.95),
    'junctions.recallBox': pct(found, inside.length),
  };
}

function armMouth(n, arm) {
  const e = arm.e;
  const trim = (arm.end === 0 ? e.trimA : e.trimB) || 8;
  const at = e.poly.at(arm.end === 0 ? trim : e.poly.len - trim);
  return { x: at.x, z: at.z };
}

function controlMetrics(M, R, box) {
  const real = M.nodeList.filter((n) => /^Q/.test(n.id));
  const lights = real.filter((n) => n.type === 'light');
  const sites = cluster(
    R.signals.filter((p) => inBox(box, p)),
    50,
  );
  const signalRecall = pct(sites.filter((s) => nearestPoint(lights, s.x, s.z, 40)).length, sites.length);
  const signalPrecision = pct(lights.filter((n) => nearestPoint(sites, n.x, n.z, 40)).length, lights.length);
  const stopLines = lights.flatMap((n) => n.arms.map((arm) => armMouth(n, arm)));
  const signalOffsets = R.signals
    .filter((p) => inBox(box, p) && nearestPoint(lights, p.x, p.z, 40))
    .map((p) => nearestPoint(stopLines, p.x, p.z, 60))
    .filter(Boolean);
  const yields = [];
  for (const n of real)
    for (const arm of n.arms)
      if ((n.prio && !n.prio.includes(arm.e.id)) || (n.stop || []).includes(arm.e.id)) yields.push(armMouth(n, arm));
  const signs = cluster(
    R.signs.filter((p) => inBox(box, p)),
    6,
  );
  const tlGame = [];
  for (const e of M.edgeList.filter((q) => /^q/.test(q.id)))
    for (const idx of [0, 1]) if (e.tl[idx]) tlGame.push(idx === 0 ? e.nb : e.na);
  const tlRef = [];
  for (const w of R.ways.filter((q) => STREET.test(q.c)))
    for (const [lanes, end] of [
      [w.tf, w.p[w.p.length - 1]],
      [w.tb, w.p[0]],
    ])
      if (hasLeftLane(lanes) && inBox(box, end)) tlRef.push(end);
  return {
    'signals.recall': signalRecall,
    'signals.precision': signalPrecision,
    'signals.offsetMedian': quantile(
      signalOffsets.map((hit) => hit.d),
      0.5,
    ),
    'signs.recall': pct(signs.filter((s) => nearestPoint(yields, s.x, s.z, 20)).length, signs.length),
    'signs.precision': pct(yields.filter((y) => nearestPoint(signs, y.x, y.z, 20)).length, yields.length),
    'turnLanes.recall': pct(tlRef.filter((p) => nearestPoint(tlGame, p.x, p.z, 25)).length, tlRef.length),
    'turnLanes.precision': pct(tlGame.filter((p) => nearestPoint(tlRef, p.x, p.z, 25)).length, tlGame.length),
  };
}

export function partFootprint([, [cx, cz, hl, hw, ang], walls, roofs]) {
  const key = (x, z) => Math.round(x) + ',' + Math.round(z);
  const next = new Map();
  let top = 0;
  for (const w of [...walls, ...roofs]) for (let i = 1; i < w.length; i += 3) top = Math.max(top, w[i] / 10);
  for (const w of walls) {
    const foot = [];
    for (let i = 0; i + 2 < w.length; i += 3) if (w[i + 1] < 0) foot.push([w[i], w[i + 2]]);
    if (foot.length === 2) next.set(key(...foot[0]), foot[1]);
  }
  const ring = [];
  let at = next.keys().next().value;
  for (let guard = 0; at && guard <= next.size; guard++) {
    const [x, z] = at.split(',').map(Number);
    ring.push({ x: cx + x / 10, z: cz + z / 10 });
    const to = next.get(at);
    at = to && key(...to);
    if (at === key((ring[0].x - cx) * 10, (ring[0].z - cz) * 10)) break;
  }
  if (ring.length >= 3) return { ring, h: top };
  const c = Math.cos(ang);
  const sn = Math.sin(ang);
  const corner = (u, v) => ({ x: cx + u * c - v * sn, z: cz + u * sn + v * c });
  return { ring: [corner(-hl, -hw), corner(hl, -hw), corner(hl, hw), corner(-hl, hw)], h: top };
}

export function gameBuildings() {
  return BUILDINGS.parts.map(partFootprint);
}

function buildingMetrics(R, box, game = gameBuildings()) {
  const ref = R.buildings.filter((b) => b.ring.some((p) => inBox(box, p)));
  if (!game.length) return { 'buildings.iouMedian': 0, 'buildings.coverage': 0, 'buildings.heightErrMedian': null };
  const iouOf = (a, b) => {
    let inside = 0;
    let all = 0;
    const xs = [...a.ring, ...b.ring].map((p) => p.x);
    const zs = [...a.ring, ...b.ring].map((p) => p.z);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    for (let x = x0 + 0.25; x < x1; x += 0.5)
      for (let z = z0 + 0.25; z < z1; z += 0.5) {
        const ia = pointIn(a.ring, x, z);
        const ib = pointIn(b.ring, x, z);
        if (ia || ib) all++;
        if (ia && ib) inside++;
      }
    return all ? inside / all : 0;
  };
  const ious = [];
  const heights = [];
  let matched = 0;
  for (const b of ref) {
    const c = centroid(b.ring);
    const near = game.filter((g) => Math.hypot(centroid(g.ring).x - c.x, centroid(g.ring).z - c.z) < 30);
    const best = near.map((g) => ({ g, iou: iouOf(b, g) })).sort((p, q) => q.iou - p.iou)[0];
    ious.push(best ? best.iou : 0);
    if (best && best.iou > 0.5) {
      matched++;
      heights.push(Math.abs(best.g.h - b.h));
    }
  }
  return {
    'buildings.iouMedian': quantile(ious, 0.5) ?? 0,
    'buildings.coverage': pct(matched, ref.length) ?? 0,
    'buildings.heightErrMedian': quantile(heights, 0.5),
  };
}

function pointIn(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function centroid(ring) {
  return {
    x: ring.reduce((s, p) => s + p.x, 0) / ring.length,
    z: ring.reduce((s, p) => s + p.z, 0) / ring.length,
  };
}

function autobahnMetrics(M, R) {
  const a = R.exits['52'];
  const b = R.exits['53'];
  const between = (p) => p.x >= Math.min(a.x, b.x) - 50 && p.x <= Math.max(a.x, b.x) + 50;
  const a3 = R.ways.filter((w) => w.c === 'motorway' && /(^|;)A 3($|;)/.test(w.ref || ''));
  const links = R.ways.filter(
    (w) => w.c === 'motorway_link' && [a, b].some((x) => w.p.some((p) => Math.hypot(p.x - x.x, p.z - x.z) < 900)),
  );
  const gameLines = [...CW.laneE, ...CW.laneW].map((d) => ({
    p: [CW.world(CW.s0, d), CW.world(CW.s1, d)],
  }));
  const nearestGame = segIndex(gameLines, 100);
  const nearestRamp = segIndex(
    M.edgeList.filter((e) => e.kind === 'ramp').map((e) => ({ p: e.poly.p })),
    100,
  );
  const cover = (ways, find) => {
    let all = 0;
    let hit = 0;
    for (const w of ways)
      for (const s of samples(w.p, 10))
        if (between(s)) {
          all += s.len;
          if (find(s.x, s.z, 5)) hit += s.len;
        }
    return pct(hit, all);
  };
  const nearestA3 = segIndex(a3, 100);
  const offsets = gameLines.flatMap((g) =>
    samples(g.p, 20).map((s) => {
      const hit = nearestA3(s.x, s.z, 1000);
      return hit ? hit.d : 1000;
    }),
  );
  const bridges = [...a3, ...links].filter((w) => w.br && w.p.some(between));
  return {
    'a3.coverage': cover(a3, nearestGame) ?? 0,
    'a3.offsetP95': quantile(offsets, 0.95),
    'a3.rampCoverage': cover(links, nearestRamp) ?? 0,
    'a3.bridges': bridges.length ? 0 : null,
  };
}

export function measureOffenbach(ref = readRef(), seed = 7) {
  const M = buildOffenbach(seed);
  const shift = offenbachShift();
  const R = referenceIn(ref, shift);
  const out = {
    ...streetMetrics(M, R, shift.box),
    ...junctionMetrics(M, R, shift.box),
    ...controlMetrics(M, R, shift.box),
    ...buildingMetrics(R, shift.box),
    ...autobahnMetrics(M, R),
  };
  return Object.fromEntries(Object.keys(METRICS).map((k) => [k, r2(out[k])]));
}

export function worse(name, now, base, metrics = METRICS) {
  if (base == null) return false;
  if (now == null) return true;
  return metrics[name].better === 'lower' ? now > base + 1e-9 : now < base - 1e-9;
}

export const CITY_DIR = path.join(import.meta.dirname, '..', '..', 'public', 'towns', 'offenbach', 'v1');
export const CITY_FILE = path.join(CITY_DIR, 'graph.json');
export const CITY_BASELINE_FILE = path.join(FIDELITY_DIR, 'offenbach-city-baseline.json');

export const CITY_METRICS = {
  'streets.offsetMedian': METRICS['streets.offsetMedian'],
  'streets.offsetP95': METRICS['streets.offsetP95'],
  'streets.coverageCity': METRICS['streets.coverageCity'],
  'junctions.offsetMedian': METRICS['junctions.offsetMedian'],
  'junctions.offsetP95': METRICS['junctions.offsetP95'],
  'junctions.recallCity': { unit: '%', better: 'higher', target: 98, what: 'OSM junctions in the city found' },
  'speed.agreement': METRICS['speed.agreement'],
  'lanes.agreement': METRICS['lanes.agreement'],
  'signals.recall': METRICS['signals.recall'],
  'signals.precision': METRICS['signals.precision'],
  'a3.coverage': METRICS['a3.coverage'],
  'a3.rampCoverage': METRICS['a3.rampCoverage'],
  'a3.bridges': { unit: '%', better: 'higher', target: 100, what: 'OSM bridges on that stretch kept with their level' },
  'buildings.iouMedian': METRICS['buildings.iouMedian'],
  'buildings.coverage': METRICS['buildings.coverage'],
  'buildings.heightErrMedian': METRICS['buildings.heightErrMedian'],
  'medians.free': {
    unit: '%',
    better: 'higher',
    target: 98,
    what: 'dual-carriageway medians with no OSM road inside them',
  },
  'lanes.structure': {
    unit: '%',
    better: 'higher',
    target: 95,
    what: 'street length with all OSM lanes per direction, turn lanes included',
  },
};

export function cityBuildingParts(dir = CITY_DIR) {
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  return index.buildings.tiles.flatMap(
    ([i, j]) => decodeBuildingTile(new Uint8Array(fs.readFileSync(path.join(dir, `t_${i}_${j}.bin`)))).parts,
  );
}

export function readCity(file = CITY_FILE) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function offsetLine(p, d) {
  return p.map((q, i) => {
    const a = p[Math.max(0, i - 1)];
    const b = p[Math.min(p.length - 1, i + 1)];
    const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: q.x - ((b.z - a.z) / L) * d, z: q.z + ((b.x - a.x) / L) * d };
  });
}

export function cityEdges(C) {
  const gap = new Map(C.duals.map(([i, g]) => [i, g]));
  const lanes = new Map(C.lanes.map(([i, f, b]) => [i, [f, b]]));
  const turns = new Map((C.turns || []).map(([i, f, b]) => [i, [f || null, b || null]]));
  const pockets = new Map();
  if (!C.turns)
    for (const [i, end] of C.lefts || [])
      pockets.set(
        i,
        [...(pockets.get(i) || [0, 0])].map((v, k) => (k === end ? 1 : v)),
      );
  return C.edges.map(([a, b, kind, f, limit, , sh], i) => {
    const p = [{ x: C.nodes[a][0], z: C.nodes[a][1] }];
    for (let k = 0; k + 1 < sh.length; k += 2) p.push({ x: sh[k], z: sh[k + 1] });
    p.push({ x: C.nodes[b][0], z: C.nodes[b][1] });
    const g = gap.get(i);
    return {
      i,
      a,
      b,
      kind,
      limit,
      oneway: !!(f & 1),
      lot: !!(f & 32),
      nl: lanes.get(i) || [1, 1],
      turns: turns.get(i) || [null, null],
      pocket: pockets.get(i) || [0, 0],
      p,
      lines: g ? [offsetLine(p, g / 2), offsetLine(p, -g / 2)] : [p],
    };
  });
}

export function measureCity(C = readCity(), ref = readRef()) {
  const R = referenceIn(ref, { dx: C.geo[2], dz: C.geo[3] });
  const outline = C.outline.map((flat) => {
    const ring = [];
    for (let i = 0; i + 1 < flat.length; i += 2) ring.push({ x: flat[i], z: flat[i + 1] });
    return ring;
  });
  const inCity = (p) => outline.some((ring) => pointIn(ring, p.x, p.z));
  const edges = cityEdges(C).filter((e) => !e.lot);
  const lines = edges.flatMap((e) => e.lines.map((p) => ({ p, e })));
  const nearestGame = segIndex(lines);
  const nearestRef = segIndex(R.ways);
  const offsets = [];
  for (const l of lines)
    for (const s of samples(l.p))
      if (inCity(s)) {
        const near = nearestRef(s.x, s.z, 40);
        offsets.push(near ? near.d : 40);
      }
  let all = 0;
  let hit = 0;
  for (const w of R.ways.filter((q) => q.city))
    for (const s of samples(w.p)) {
      all += s.len;
      if (nearestGame(s.x, s.z, MATCH)) hit += s.len;
    }
  let speedOk = 0;
  let speedAll = 0;
  let lanesOk = 0;
  let lanesAll = 0;
  let visOk = 0;
  let visAll = 0;
  for (const e of edges)
    for (const s of samples(e.p)) {
      if (!inCity(s)) continue;
      const near = nearestRef(s.x, s.z, MATCH, s);
      if (!near) continue;
      const limit = speedOf(near.line.ms);
      if (limit != null) {
        speedAll += s.len;
        if (limit === e.limit) speedOk += s.len;
      }
      for (const [idx, osm] of osmLanes(near, s)) {
        if (!osm || (idx === 1 && e.oneway)) continue;
        lanesAll += s.len;
        if (osm === Math.min(3, throughOf(e, idx))) lanesOk += s.len;
      }
      for (const [idx, osm] of osmVisible(near, s)) {
        if (!osm || (idx === 1 && e.oneway)) continue;
        visAll += s.len;
        if (osm === e.nl[idx] + e.pocket[idx]) visOk += s.len;
      }
    }
  const degree = new Array(C.nodes.length).fill(0);
  for (const e of edges) {
    degree[e.a]++;
    degree[e.b]++;
  }
  const game = C.nodes.map(([x, z, f], i) => ({ x, z, f, deg: degree[i] })).filter((n) => n.deg >= 3);
  const refJunctions = R.junctions.filter((j) => j.degree >= 3);
  const cityJunctions = refJunctions.filter((j) => j.city);
  const jOffsets = game.filter(inCity).map((n) => {
    const near = nearestPoint(refJunctions, n.x, n.z, 60);
    return near ? near.d : 60;
  });
  const lights = game.filter((n) => n.f & 1);
  const sites = cluster(R.signals.filter(inCity), 50);
  return Object.fromEntries(
    Object.entries({
      'streets.offsetMedian': quantile(offsets, 0.5),
      'streets.offsetP95': quantile(offsets, 0.95),
      'streets.coverageCity': pct(hit, all),
      'junctions.offsetMedian': quantile(jOffsets, 0.5),
      'junctions.offsetP95': quantile(jOffsets, 0.95),
      'junctions.recallCity': pct(
        cityJunctions.filter((j) => nearestPoint(game, j.x, j.z, 15)).length,
        cityJunctions.length,
      ),
      'speed.agreement': pct(speedOk, speedAll),
      'lanes.agreement': pct(lanesOk, lanesAll),
      'signals.recall': pct(sites.filter((s) => nearestPoint(lights, s.x, s.z, 40)).length, sites.length),
      'signals.precision': pct(
        lights.filter(inCity).filter((n) => nearestPoint(sites, n.x, n.z, 40)).length,
        lights.filter(inCity).length,
      ),
      'medians.free': medianFree(C, edges, nearestRef, inCity),
      'lanes.structure': pct(visOk, visAll),
      ...cityAutobahn(C, R, edges),
      ...cityBuildingMetrics(R),
    }).map(([k, v]) => [k, r2(v)]),
  );
}

function medianFree(C, edges, nearestRef, inCity) {
  let all = 0;
  let free = 0;
  for (const [i, side, , d] of C.medians || []) {
    const p = edges[i].p;
    let half = 0;
    for (let k = 1; k < p.length; k++) half += Math.hypot(p[k].x - p[k - 1].x, p[k].z - p[k - 1].z);
    half /= 2;
    for (let k = 1; k < p.length; k++) {
      const L = Math.hypot(p[k].x - p[k - 1].x, p[k].z - p[k - 1].z);
      if (half > L) {
        half -= L;
        continue;
      }
      const dx = (p[k].x - p[k - 1].x) / (L || 1);
      const dz = (p[k].z - p[k - 1].z) / (L || 1);
      const m = { x: p[k - 1].x + dx * half - dz * side * (d / 2), z: p[k - 1].z + dz * half + dx * side * (d / 2) };
      if (inCity(m)) {
        all++;
        const near = nearestRef(m.x, m.z, d / 2);
        if (!near || near.d >= d / 2 - 1.5) free++;
      }
      break;
    }
  }
  return pct(free, all);
}

function cityBuildingMetrics(R) {
  const box = offenbachShift().box;
  const near = { x0: box.x0 - 50, x1: box.x1 + 50, z0: box.z0 - 50, z1: box.z1 + 50 };
  const parts = cityBuildingParts().filter((p) => inBox(near, { x: p[1][0], z: p[1][1] }));
  return buildingMetrics(R, box, parts.map(partFootprint));
}

function cityAutobahn(C, R, edges) {
  const a = R.exits['52'];
  const b = R.exits['53'];
  const between = (p) => p.x >= Math.min(a.x, b.x) - 50 && p.x <= Math.max(a.x, b.x) + 50;
  const a3 = R.ways.filter((w) => w.c === 'motorway' && /(^|;)A 3($|;)/.test(w.ref || ''));
  const links = R.ways.filter(
    (w) => w.c === 'motorway_link' && [a, b].some((x) => w.p.some((p) => Math.hypot(p.x - x.x, p.z - x.z) < 900)),
  );
  const ofKind = (kind) => segIndex(edges.filter((e) => e.kind === kind).map((e) => ({ p: e.p })));
  const cover = (ways, find) => {
    let all = 0;
    let hit = 0;
    for (const w of ways)
      for (const s of samples(w.p, 10))
        if (between(s)) {
          all += s.len;
          if (find(s.x, s.z, 5)) hit += s.len;
        }
    return pct(hit, all);
  };
  const levelled = segIndex(
    C.ways
      .filter((w) => w.layer && w.bridge)
      .map((w) => {
        const p = [];
        for (let i = 0; i + 1 < w.p.length; i += 2) p.push({ x: w.p[i], z: w.p[i + 1] });
        return { p };
      }),
  );
  const bridges = [...a3, ...links].filter((w) => w.br && w.p.some(between));
  const kept = bridges.filter((w) => {
    const mid = w.p[Math.floor(w.p.length / 2)];
    return levelled(mid.x, mid.z, 2);
  });
  return {
    'a3.coverage': cover(a3, ofKind('motorway')) ?? 0,
    'a3.rampCoverage': cover(links, ofKind('ramp')) ?? 0,
    'a3.bridges': pct(kept.length, bridges.length),
  };
}
