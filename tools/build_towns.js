import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addAll, boundsOf } from '../js/core/util.js';

const ROOT = path.join(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'js/data/towns.js');
const UA = 'fahrsim-map-build/1.0 (street maps for a driving simulator)';
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const EXIT = { x: 150, z: -300 };

export const TOWNS = [
  {
    id: 'offenbach',
    de: 'Offenbach am Main',
    en: 'Offenbach am Main',
    centre: 'TÜV Hessen, Rowentastraße',
    style: 'vorstadt',
    lat: 50.0868,
    lon: 8.7713,
    start: { lat: 50.08685, lon: 8.77135 },
    box: { n: 1050, s: 330, e: 700, w0: 720 },
    shift: { dx: 972.7, dz: 886.4 },
    keep: ['Eberhard-von-Rochow-Straße'],
    lights: [{ lat: 50.085, lon: 8.77206 }],
    site: {
      origin: { lat: 50.086849, lon: 8.7713463 },
      street: { ways: [26644326, 770458686], end: [153.5, -62.2] },
      drive: [
        [8, 10.5],
        [29.2, 1.5],
        [52.1, -10.1],
        [64.9, -20.8],
      ],
      bay: 28,
      area: [
        [
          [-24, -21],
          [6, -21],
          [26, -4],
          [26, 16],
          [-16, 18],
          [-24, 4],
        ],
      ],
      model: {
        ground: 'asphalt',
        apron: [
          [
            [-37, -8],
            [-30, -22],
            [-12, -30],
            [20, -30],
            [28, -24],
            [50, -12],
            [64, -24],
            [70, -18],
            [58, -4],
            [40, 6],
            [8, 20],
            [-6, 26],
            [-22, 27],
            [-34, 18],
          ],
        ],
        bays: [{ from: [20, -26], to: [20, -6], depth: 5 }],
        signs: [
          { from: [2.6, -7.1], to: [-1.3, -14.7], y: 4.5 },
          { from: [-7, -16.5], to: [-17.7, -11], y: 4.5 },
        ],
        canopies: [
          {
            pts: [
              [-0.72, -13.57],
              [2.02, -8.23],
              [4.24, -9.37],
              [1.5, -14.71],
            ],
            h: 3,
          },
        ],
        flags: [
          [36, -24],
          [37.6, -23.2],
          [39.2, -22.4],
        ],
        trees: [
          [-48, -14],
          [-44, -6],
          [-40.5, 2],
          [-37, 10],
          [-33.5, 18],
          [-30, 26],
        ],
      },
    },
    buildings: { box: true },
  },
  {
    id: 'hanau',
    de: 'Hanau',
    en: 'Hanau',
    centre: 'TÜV Service-Center Hanau',
    style: 'klein',
    lat: 50.1492,
    lon: 8.9082,
    start: { lat: 50.1492, lon: 8.9082 },
    box: { n: 350, s: 1250, e: 1250, w0: 250 },
    shift: { dx: -410.8, dz: 200 },
    site: {
      origin: { lat: 50.1491659, lon: 8.9081655 },
      oneway: true,
      drive: [
        [-36, 23],
        [14.5, 23],
        [21.7, 18.5],
        [35.3, 16],
        [45, 13.2],
      ],
      bay: 20,
      area: [
        [
          [-36, -4],
          [24, -4],
          [24, 6],
          [-36, 6],
        ],
      ],
      drop: [
        [
          [-40, 6],
          [10, 6],
          [10, 27],
          [-40, 27],
        ],
      ],
      model: {
        ground: 'concrete',
        apron: [
          [
            [-48, -13],
            [36, -13],
            [36, 28],
            [-48, 28],
          ],
        ],
        blocks: [
          {
            pts: [
              [-14.5, 3.5],
              [6.5, 3.5],
              [6.5, 20.5],
              [-14.5, 20.5],
            ],
            h: 7,
          },
        ],
        doors: [
          { from: [6.5, 10], to: [6.5, 6], h: 4.2 },
          { from: [6.5, 17], to: [6.5, 13], h: 4.2 },
        ],
        bays: [
          { from: [-46, 18.5], to: [-37, 18.5], depth: -5 },
          { from: [29, -7], to: [29, 10], depth: 5 },
        ],
        signs: [
          { from: [22.9, 2.6], to: [22.9, -2.6], y: 6.6 },
          { from: [8, 3.4], to: [20, 3.4], y: 6.6 },
          { from: [-11, 20.5], to: [3, 20.5], y: 5.4 },
        ],
        fences: [
          [
            [36, -13],
            [36, -11],
          ],
          [
            [36, -5.5],
            [36, 12.5],
          ],
          [
            [36, 19.5],
            [36, 28],
          ],
        ],
        hedges: [
          [
            [-47, -13.6],
            [34, -13.6],
          ],
        ],
        flags: [
          [31, -4],
          [32.4, -4],
          [33.8, -4],
        ],
        trees: [
          [34.3, 2],
          [34.3, 25],
          [33, -25],
          [33, -38],
        ],
      },
    },
    buildings: { box: true },
  },
];

const ROADS = '^(primary|secondary|tertiary|unclassified|residential|living_street)$';
const KIND_OF = { primary: 'main', secondary: 'main', tertiary: 'town', unclassified: 'town', residential: 'zone' };
const RANK = { zone: 1, town: 2, main: 3, land: 3, ramp: 4, motorway: 5 };
const HW = { zone: 2.75, town: 3.0, main: 6.725, land: 3.5, ramp: 3.5, motorway: 7.5 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function overpass(query, cacheFile) {
  if (fs.existsSync(cacheFile)) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  for (let attempt = 0; attempt < 8; attempt++) {
    const url = SERVERS[attempt % SERVERS.length];
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(query),
      });
      const text = await res.text();
      if (res.ok && text.includes('"elements"')) {
        fs.writeFileSync(cacheFile, text);
        return JSON.parse(text);
      }
      console.log(`  ${url}: ${res.status}, retrying`);
    } catch (err) {
      console.log(`  ${url}: ${err.message}, retrying`);
    }
    await sleep(15000 * (attempt + 1));
  }
  throw new Error('Overpass did not answer');
}

function projector(lat0, lon0) {
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  const kz = 110540;
  return (lat, lon) => ({ x: (lon - lon0) * kx, z: -(lat - lat0) * kz });
}

export function limitOf(tags, kind) {
  const m = String(tags.maxspeed || '');
  if (/^\d+$/.test(m)) return +m;
  const both = [tags['maxspeed:forward'], tags['maxspeed:backward']].filter((v) => /^\d+$/.test(String(v || '')));
  if (!m && both.length) return Math.min(...both.map(Number));
  if (m === 'DE:zone30' || m === 'DE:zone:30') return 30;
  if (m === 'DE:urban') return 50;
  if (m === 'walk' || m === 'DE:living_street') return 10;
  return kind === 'zone' ? 30 : 50;
}

function attrsOf(tags) {
  const hw = tags.highway;
  const vb = hw === 'living_street';
  let kind = vb ? 'zone' : KIND_OF[hw];
  const limit = limitOf(tags, kind);
  if (kind === 'zone' && limit >= 50) kind = 'town';
  if (kind === 'town' && limit <= 30 && hw === 'unclassified') kind = 'zone';
  const ow = tags.oneway === 'yes' || tags.oneway === '1' ? 1 : tags.oneway === '-1' ? -1 : 0;
  const bl = ['cycleway', 'cycleway:both', 'cycleway:right', 'cycleway:left'].some((k) => /lane/.test(tags[k] || ''));
  return { kind, limit: vb ? 10 : limit, vb, name: tags.name || '', ow, cond: condOf(tags), nl: lanesOf(tags, ow), bl };
}

const lanesNum = (v) => (/^\d+$/.test(String(v || '')) ? +v : null);

export function throughLanes(n, turn) {
  if (!n) return null;
  const lanes = String(turn || '').split('|');
  if (!turn || lanes.length !== n) return Math.min(3, n);
  return Math.min(3, Math.max(1, lanes.filter((l) => !/^(slight_|sharp_)?(left|right)$/.test(l)).length));
}

export function lanesOf(tags, ow) {
  const n = lanesNum(tags.lanes);
  if (ow > 0) return [throughLanes(n, tags['turn:lanes'] || tags['turn:lanes:forward']) || 1, 0];
  if (ow < 0) return [0, throughLanes(n, tags['turn:lanes'] || tags['turn:lanes:backward']) || 1];
  const half = n && (n === 1 ? 1 : n % 2 === 0 ? n / 2 : null);
  const f = throughLanes(lanesNum(tags['lanes:forward']) || half, tags['turn:lanes:forward']) || 1;
  const b = throughLanes(lanesNum(tags['lanes:backward']) || half, tags['turn:lanes:backward']) || 1;
  return [f, b];
}

export const UNKNOWN = '-';
export const openWays = (lanes) =>
  lanes.map((lane, k) => (lane === UNKNOWN ? (k === 0 ? 'L' : '') + 'S' + (k === lanes.length - 1 ? 'R' : '') : lane));

const turnOf = (lane) => {
  if (['', 'none'].includes(lane.trim())) return UNKNOWN;
  const set = new Set();
  for (const p of lane.split(';'))
    set.add(/merge/.test(p) ? 'S' : /left|reverse/.test(p) ? 'L' : /right/.test(p) ? 'R' : 'S');
  return ['L', 'S', 'R'].filter((k) => set.has(k)).join('');
};
const MAX_LANES = 5;

function turnList(turn, bus) {
  if (!turn) return null;
  const all = String(turn).split('|');
  const ride = bus && bus.split('|').length === all.length ? bus.split('|') : null;
  const kept = all.filter((_, k) => !ride || !/designated/.test(ride[k]));
  return kept.length && kept.length <= MAX_LANES ? kept.map(turnOf) : null;
}

export function laneSpec(tags, ow) {
  const n = lanesNum(tags.lanes);
  const bus = (dir) => tags['bus:lanes' + dir] || tags['psv:lanes' + dir];
  if (ow) {
    const dir = ow > 0 ? ':forward' : ':backward';
    const t = turnList(tags['turn:lanes'] || tags['turn:lanes' + dir], bus('') || bus(dir));
    const k = Math.min(MAX_LANES, t ? t.length : n || 1);
    return { nl: ow > 0 ? [k, 0] : [0, k], tu: ow > 0 ? [t, null] : [null, t] };
  }
  const tf = turnList(tags['turn:lanes:forward'], bus(':forward'));
  const tb = turnList(tags['turn:lanes:backward'], bus(':backward'));
  let f = lanesNum(tags['lanes:forward']) || (tf && tf.length) || null;
  let b = lanesNum(tags['lanes:backward']) || (tb && tb.length) || null;
  if (!f && b && n > b) f = n - b;
  if (!b && f && n > f) b = n - f;
  if (!f && !b) [f, b] = n === 3 ? [2, 1] : n && n % 2 === 0 ? [n / 2, n / 2] : [1, 1];
  f = Math.min(MAX_LANES, f || 1);
  b = Math.min(MAX_LANES, b || 1);
  return { nl: [f, b], tu: [tf && tf.length === f ? tf : null, tb && tb.length === b ? tb : null] };
}

function joinLanes(p, q) {
  const nl = [0, 1].map((k) => Math.max(p.nl ? p.nl[k] : 1, q.nl ? q.nl[k] : 1));
  const pick = (e, k) => (e.tu && e.tu[k] && e.tu[k].length === nl[k] ? e.tu[k] : null);
  const tu = [pick(q, 0) || pick(p, 0), pick(p, 1) || pick(q, 1)];
  return { nl, tu: tu[0] || tu[1] ? tu : undefined };
}

const turnKey = (tu) => (tu ? tu.map((t) => (t ? t.join(',') : '')).join('/') : '');
const laneKey = (nl, tu) => (nl ? nl.join('/') : '1/1') + ':' + turnKey(tu);

export function condOf(tags) {
  const raw =
    tags['maxspeed:conditional'] || tags['maxspeed:forward:conditional'] || tags['maxspeed:backward:conditional'];
  const m = String(raw || '').match(/^(\d+)\s*@\s*\(?\s*(Mo-Fr|Mo-Sa)?\s*\(?\s*(\d\d):\d\d-(\d\d):\d\d\s*\)?\s*\)?$/);
  if (!m) return null;
  const from = +m[3];
  const to = +m[4];
  if (from < 5 || to > 22) return null;
  return { v: +m[1], plate: (m[2] ? m[2] + '|' : '') + from + '-' + to + ' h', late: to >= 20 };
}

const condKey = (c) => (c ? c.v + c.plate : '');

export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function projectOnSeg(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const L2 = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / L2));
  const q = { x: a.x + dx * t, z: a.z + dz * t };
  return { t, q, d: dist(p, q) };
}

export function polyLen(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
  return L;
}

export function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    let best = -1;
    let bd = tol;
    for (let k = i + 1; k < j; k++) {
      const d = projectOnSeg(pts[k], pts[i], pts[j]).d;
      if (d > bd) {
        bd = d;
        best = k;
      }
    }
    if (best >= 0) {
      keep[best] = true;
      stack.push([i, best], [best, j]);
    }
  }
  return pts.filter((p, k) => keep[k]);
}

function resample(pts, n) {
  const L = polyLen(pts);
  const out = [];
  let i = 0;
  let acc = 0;
  for (let k = 0; k <= n; k++) {
    const s = (L * k) / n;
    while (i < pts.length - 2 && acc + dist(pts[i], pts[i + 1]) < s) {
      acc += dist(pts[i], pts[i + 1]);
      i++;
    }
    const seg = dist(pts[i], pts[i + 1]) || 1e-9;
    const t = Math.max(0, Math.min(1, (s - acc) / seg));
    out.push({ x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, z: pts[i].z + (pts[i + 1].z - pts[i].z) * t });
  }
  return out;
}

export const ARC = { zone: 13, town: 22, main: 34, land: 60, ramp: 40, motorway: 400 };

export function filletCorners(pts, radius) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  let prev = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    const b = pts[i];
    const c = pts[i + 1];
    const la = dist(prev, b);
    const lc = dist(b, c);
    const ua = { x: (b.x - prev.x) / la, z: (b.z - prev.z) / la };
    const uc = { x: (c.x - b.x) / lc, z: (c.z - b.z) / lc };
    const th = Math.acos(Math.max(-1, Math.min(1, ua.x * uc.x + ua.z * uc.z)));
    if (th < 0.12 || la < 1 || lc < 1) {
      out.push(b);
      prev = b;
      continue;
    }
    const room = Math.min(la * (i === 1 ? 0.9 : 0.48), lc * (i === pts.length - 2 ? 0.9 : 0.48));
    const tl = Math.min(radius * Math.tan(th / 2), room);
    const p0 = { x: b.x - ua.x * tl, z: b.z - ua.z * tl };
    const p1 = { x: b.x + uc.x * tl, z: b.z + uc.z * tl };
    const n = Math.max(3, Math.ceil((th * 180) / Math.PI / 12));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const u = 1 - t;
      out.push({
        x: u * u * p0.x + 2 * u * t * b.x + t * t * p1.x,
        z: u * u * p0.z + 2 * u * t * b.z + t * t * p1.z,
      });
    }
    prev = p1;
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function readOsm(data, town) {
  const proj = projector(town.lat, town.lon);
  const pts = new Map();
  const ways = [];
  const lefts = [];
  const schools = [];
  for (const el of data.elements) {
    if (el.type === 'node' && el.lat != null) {
      const p = proj(el.lat, el.lon);
      pts.set(el.id, {
        id: 'o' + el.id,
        x: p.x,
        z: p.z,
        sig: !!(el.tags && el.tags.highway === 'traffic_signals'),
      });
    }
    if (el.tags && /^(school|kindergarten)$/.test(el.tags.amenity || '')) {
      const c = el.center || (el.lat != null ? el : null);
      if (c) schools.push(proj(c.lat, c.lon));
    }
  }
  for (const el of data.elements)
    if (el.type === 'way' && el.tags && el.tags.highway && new RegExp(ROADS).test(el.tags.highway)) {
      if (el.tags.area === 'yes' || el.tags.access === 'private' || el.tags.access === 'no') continue;
      ways.push({ nodes: el.nodes.map((id) => pts.get(id)).filter(Boolean), attr: attrsOf(el.tags) });
      addAll(lefts, leftApproaches(el.tags, ways[ways.length - 1].nodes));
    }
  const signals = [...pts.values()].filter((p) => p.sig);
  return { ways, schools, signals, lefts };
}

export const hasLeftLane = (turn) => {
  const lanes = String(turn || '').split('|');
  return lanes.length > 1 && lanes.some((l) => /^(slight_|sharp_)?left$/.test(l));
};

export function leftApproaches(tags, nodes) {
  if (nodes.length < 2) return [];
  const back = tags.oneway === '-1';
  const fwd = tags['turn:lanes:forward'] || (!back && tags['turn:lanes']);
  const bwd = tags['turn:lanes:backward'] || (back && tags['turn:lanes']);
  const out = [];
  const n = nodes.length;
  if (hasLeftLane(fwd)) out.push({ at: nodes[n - 1], from: nodes[n - 2] });
  if (hasLeftLane(bwd)) out.push({ at: nodes[0], from: nodes[1] });
  return out;
}

export function markLefts(net, lefts, within) {
  const arms = net.incidence();
  for (const e of net.edges) {
    if (e.dead) continue;
    for (const [end, id, last, prev] of [
      ['leftB', e.b, e.pts[e.pts.length - 1], e.pts[e.pts.length - 2]],
      ['leftA', e.a, e.pts[0], e.pts[1]],
    ]) {
      if (arms.get(id).length < 3 || (e.ow && (end === 'leftB') !== e.ow > 0)) continue;
      const L = dist(prev, last) || 1;
      const d = { x: (last.x - prev.x) / L, z: (last.z - prev.z) / L };
      e[end] = lefts.some((q) => {
        const M = dist(q.from, q.at) || 1;
        const cos = ((q.at.x - q.from.x) * d.x + (q.at.z - q.from.z) * d.z) / M;
        return dist(q.at, last) < within && cos > 0.8;
      });
    }
  }
}

export function segmentGraph(ways, box) {
  const nodes = new Map();
  const segs = [];
  let cut = 0;
  const inside = (p) => p.x >= -box.w0 && p.x <= box.e && p.z >= -box.n && p.z <= box.s;
  const addNode = (p) => {
    if (!nodes.has(p.id)) nodes.set(p.id, { ...p, segs: [] });
    return nodes.get(p.id);
  };
  const clipPoint = (a, b) => {
    let t = 1;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    if (b.x > box.e) t = Math.min(t, (box.e - a.x) / dx);
    if (b.x < -box.w0) t = Math.min(t, (-box.w0 - a.x) / dx);
    if (b.z > box.s) t = Math.min(t, (box.s - a.z) / dz);
    if (b.z < -box.n) t = Math.min(t, (-box.n - a.z) / dz);
    return { id: 'c' + cut++, x: a.x + dx * t, z: a.z + dz * t, edge: true };
  };
  for (const w of ways)
    for (let i = 1; i < w.nodes.length; i++) {
      let a = w.nodes[i - 1];
      let b = w.nodes[i];
      const ia = inside(a);
      const ib = inside(b);
      if (!ia && !ib) continue;
      if (!ib) b = clipPoint(a, b);
      if (!ia) a = clipPoint(b, a);
      const s = { a: addNode(a), b: addNode(b), attr: w.attr };
      s.a.segs.push(s);
      s.b.segs.push(s);
      segs.push(s);
    }
  return { nodes, segs };
}

export function splitDualJunctions(g) {
  const byName = new Map();
  for (const s of g.segs)
    if (s.attr.ow && s.attr.name) (byName.get(s.attr.name) || byName.set(s.attr.name, []).get(s.attr.name)).push(s);
  const dirOf = (s) => {
    const sg = s.attr.ow;
    const L = dist(s.a, s.b) || 1;
    return { x: ((s.b.x - s.a.x) / L) * sg, z: ((s.b.z - s.a.z) / L) * sg };
  };
  const links = [];
  let made = 0;
  for (const n of [...g.nodes.values()]) {
    if (n.segs.length < 3) continue;
    let best = null;
    for (const own of n.segs) {
      if (!own.attr.ow || !own.attr.name) continue;
      const d0 = dirOf(own);
      for (const s of byName.get(own.attr.name) || []) {
        if (s.a === n || s.b === n) continue;
        const d1 = dirOf(s);
        if (d0.x * d1.x + d0.z * d1.z > -0.7) continue;
        const pr = projectOnSeg(n, s.a, s.b);
        if (pr.d < 38 && (!best || pr.d < best.pr.d)) best = { s, pr, name: own.attr.name };
      }
    }
    if (!best) continue;
    const { s, pr } = best;
    let m;
    if (dist(pr.q, s.a) < 6) m = s.a;
    else if (dist(pr.q, s.b) < 6) m = s.b;
    if (m) m.split = true;
    else {
      m = { id: 'd' + made++, x: pr.q.x, z: pr.q.z, segs: [], split: true };
      g.nodes.set(m.id, m);
      const s2 = { a: m, b: s.b, attr: s.attr };
      s.b.segs.splice(s.b.segs.indexOf(s), 1, s2);
      s.b = m;
      m.segs.push(s, s2);
      g.segs.push(s2);
      byName.get(best.name).push(s2);
    }
    links.push([n.id, m.id]);
  }
  return links;
}

const allOf = (a = [], b = []) => [...new Set([...a, ...b])];

export function chains(g) {
  const same = (s, t) =>
    s.attr.kind === t.attr.kind &&
    s.attr.limit === t.attr.limit &&
    s.attr.vb === t.attr.vb &&
    s.attr.acc === t.attr.acc &&
    s.attr.link === t.attr.link &&
    s.attr.ring === t.attr.ring &&
    condKey(s.attr.cond) === condKey(t.attr.cond);
  const ori = (seg, from) => (seg.a === from ? seg.attr.nl : [seg.attr.nl[1], seg.attr.nl[0]]);
  const oriT = (seg, from) =>
    !seg.attr.tu ? undefined : seg.a === from ? seg.attr.tu : [seg.attr.tu[1], seg.attr.tu[0]];
  const isKey = (n) => {
    if (n.segs.length !== 2 || n.edge || n.sig || n.split) return true;
    const [s, t] = n.segs;
    if (!same(s, t)) return true;
    const far = s.a === n ? s.b : s.a;
    if (laneKey(ori(s, far), oriT(s, far)) !== laneKey(ori(t, n), oriT(t, n))) return true;
    if (!s.attr.ow && !t.attr.ow) return false;
    if (!s.attr.ow || !t.attr.ow) return true;
    const sOut = (s.a === n) === s.attr.ow > 0;
    const tOut = (t.a === n) === t.attr.ow > 0;
    return sOut === tOut;
  };
  const done = new Set();
  const edges = [];
  for (const n of g.nodes.values()) {
    if (!isKey(n)) continue;
    for (const s0 of n.segs) {
      if (done.has(s0)) continue;
      const pts = [n];
      const spans = new Map();
      let cur = n;
      let s = s0;
      const ids = new Set();
      let last;
      let fwd = 0;
      for (;;) {
        done.add(s);
        last = s;
        if (s.way != null) ids.add(s.way);
        if (s.attr.z30) spans.set(s.attr.z30, (spans.get(s.attr.z30) || 0) + Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z));
        const nx = s.a === cur ? s.b : s.a;
        if (s.attr.ow) fwd = (s.a === cur) === s.attr.ow > 0 ? 1 : -1;
        pts.push(nx);
        cur = nx;
        if (isKey(cur) || cur === n) break;
        s = cur.segs.find((t) => t !== s);
        if (!s || done.has(s)) break;
      }
      if (cur === n && pts.length < 4) continue;
      edges.push({
        a: n.id,
        b: cur.id,
        pts: pts.map((p) => ({ x: p.x, z: p.z })),
        ...s0.attr,
        endsA: [{ at: n.id, way: s0.way, next: pts[1].id }],
        endsB: [{ at: cur.id, way: last.way, next: pts.at(-2).id }],
        ways: [...ids],
        through: pts.slice(1, -1).map((p) => p.id),
        ...(spans.size ? { z30: [...spans].sort((p, q) => q[1] - p[1])[0][0] } : {}),
        ow: fwd,
        nl: ori(s0, n),
        tu: oriT(s0, n),
      });
    }
  }
  return edges;
}

function makeUF() {
  const parent = new Map();
  const find = (x) => {
    while (parent.has(x) && parent.get(x) !== x) {
      const p = parent.get(x);
      parent.set(x, parent.get(p) || p);
      x = p;
    }
    return x;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };
  return { find, union };
}

const RING_PIECE = 7;
const TURNING_PLACE = 64;
const SPECK = 10;

function areaOf(pts) {
  let twice = 0;
  for (let k = 0; k < pts.length; k++) {
    const [p, q] = [pts[k], pts[(k + 1) % pts.length]];
    twice += p.x * q.z - q.x * p.z;
  }
  return Math.abs(twice) / 2;
}

export class Net {
  constructor(nodes, edges, keep = [], opts = {}) {
    this.nodes = nodes;
    this.edges = edges;
    this.keep = new Set(keep);
    this.portals = !!opts.portals;
    this.fixed = opts.fixed || (() => false);
    this.loops = opts.loops || 0;
    this.duals = !!opts.duals;
    this.maxGap = opts.maxGap || 45;
    this.strictLimits = !!opts.strictLimits;
    this.apart = !!opts.apart;
    this.halves = !!opts.halves;
    this.laneJoin = opts.laneJoin || 0;
  }
  incidence() {
    const inc = new Map();
    for (const id of this.nodes.keys()) inc.set(id, []);
    for (const e of this.edges) {
      inc.get(e.a).push(e);
      inc.get(e.b).push(e);
    }
    return inc;
  }
  merge(pairs) {
    const uf = makeUF();
    for (const [a, b] of pairs) uf.union(a, b);
    const groups = new Map();
    for (const id of this.nodes.keys()) {
      const r = uf.find(id);
      (groups.get(r) || groups.set(r, []).get(r)).push(this.nodes.get(id));
    }
    const nodes = new Map();
    const arms = this.incidence();
    for (const [r, list] of groups) {
      const most = Math.max(...list.map((p) => Math.min(3, arms.get(p.id).length)));
      const at = list.filter((p) => Math.min(3, arms.get(p.id).length) === most);
      const n = {
        id: r,
        x: at.reduce((s, p) => s + p.x, 0) / at.length,
        z: at.reduce((s, p) => s + p.z, 0) / at.length,
        sig: list.some((p) => p.sig),
        edge: list.some((p) => p.edge),
        was: list.flatMap((p) => p.was || [p.id]),
      };
      nodes.set(r, n);
    }
    const edges = [];
    for (const e of this.edges) {
      const a = uf.find(e.a);
      const b = uf.find(e.b);
      if (a === b && !(this.loops && polyLen(e.pts) > this.loops && areaOf(e.pts) > TURNING_PLACE)) {
        addAll(nodes.get(a).was, e.through || []);
        continue;
      }
      const A = nodes.get(a);
      const B = nodes.get(b);
      const mid = e.pts.slice(1, -1).filter((p) => dist(p, A) > 5 && dist(p, B) > 5);
      edges.push({ ...e, a, b, pts: [{ x: A.x, z: A.z }, ...mid, { x: B.x, z: B.z }] });
    }
    this.nodes = nodes;
    this.edges = edges;
  }
  mergeParallel() {
    const groups = new Map();
    for (const e of this.edges) {
      const k = e.a < e.b ? e.a + '|' + e.b : e.b + '|' + e.a;
      (groups.get(k) || groups.set(k, []).get(k)).push(e);
    }
    const out = [];
    for (const list of groups.values()) {
      if (list.length === 1) {
        out.push(list[0]);
        continue;
      }
      const norm = list.map((e) => (e.a < e.b ? e : flip(e)));
      norm.sort((p, q) => RANK[q.kind] - RANK[p.kind] || polyLen(p.pts) - polyLen(q.pts));
      const base = norm[0];
      const kept = [base];
      for (const e of norm.slice(1)) {
        const A = resample(base.pts, 12);
        const B = resample(e.pts, 12);
        const gap = A.reduce((s, p, i) => s + dist(p, B[i]), 0) / A.length;
        const twin = !this.duals || (base.ow && e.ow && base.ow !== e.ow);
        if (gap > this.maxGap || this.fixed(e) || this.fixed(base) || !twin || (this.halves && base.ow && e.ow)) {
          kept.push(e);
          continue;
        }
        const avg = A.map((p, i) => ({ x: (p.x + B[i].x) / 2, z: (p.z + B[i].z) / 2 }));
        base.pts = simplify(avg, 0.6);
        if (base.ow && e.ow && base.ow !== e.ow) base.gap = Math.max(base.gap || 0, gap);
        if (base.ow && e.ow !== base.ow) base.ow = 0;
        if (!base.ow || !e.ow) base.ow = 0;
        base.dual = base.dual || (!!e.ow && !!base.ow) || e.ow === -base.ow;
        base.nl = [0, 1].map((k) => Math.max(base.nl ? base.nl[k] : 1, e.nl ? e.nl[k] : 1));
        base.tu = undefined;
        base.endsA = allOf(base.endsA, e.endsA);
        base.endsB = allOf(base.endsB, e.endsB);
        base.through = allOf(base.through, e.through);
        base.ways = allOf(base.ways, e.ways);
      }
      addAll(out, kept);
    }
    this.edges = out;
  }
  pruneDeadEnds() {
    for (let changed = true; changed;) {
      changed = false;
      const inc = this.incidence();
      for (const [id, list] of inc) {
        if (list.length === 0) {
          this.nodes.delete(id);
          continue;
        }
        const live = list.filter((e) => !e.dead);
        if (live.length !== 1) continue;
        const n = this.nodes.get(id);
        const e = live[0];
        if (n.edge && (this.portals || (!e.ow && (polyLen(e.pts) > 60 || this.keep.has(e.name))))) continue;
        if (n.edge) {
          this.edges.splice(this.edges.indexOf(e), 1);
          this.nodes.delete(id);
        } else e.dead = true;
        changed = true;
        break;
      }
    }
  }
  joinPasses() {
    for (let changed = true; changed;) {
      changed = false;
      const inc = this.incidence();
      for (const [id, list] of inc) {
        if (list.length !== 2 || this.nodes.get(id).edge) continue;
        let [p, q] = list;
        if (p === q) continue;
        if (p.b !== id) p = flip(p);
        if (q.a !== id) q = flip(q);
        if (!!p.ow !== !!q.ow || (p.ow && p.ow !== q.ow) || !!p.dead !== !!q.dead) continue;
        const lp = polyLen(p.pts);
        const lq = polyLen(q.pts);
        const speck = !!this.strictLimits && Math.min(lp, lq) < SPECK;
        const sameRule = p.kind === q.kind || this.strictLimits;
        if (sameRule && !speck && (p.limit !== q.limit || condKey(p.cond) !== condKey(q.cond))) continue;
        if (p.acc !== q.acc || p.link !== q.link || p.ring !== q.ring) continue;
        const sameLanes = laneKey(p.nl, p.tu) === laneKey(q.nl, q.tu);
        const joinable = this.laneJoin && Math.min(lp, lq) < this.laneJoin && !this.fixed(p) && !this.fixed(q);
        if (!sameLanes && !joinable) continue;
        const main = lp >= lq ? p : q;
        const joined = {
          ...main,
          a: p.a,
          b: q.b,
          pts: simplify([...p.pts, ...q.pts.slice(1)], 0.6),
          endsA: p.endsA,
          endsB: q.endsB,
          through: [...(p.through || []), ...(this.nodes.get(id).was || [id]), ...(q.through || [])],
          ways: allOf(p.ways, q.ways),
        };
        if (!sameLanes) Object.assign(joined, joinLanes(p, q));
        joined.limit = speck ? main.limit : Math.min(p.limit, q.limit);
        if (p.vb !== q.vb) joined.vb = false;
        if (joined.a === joined.b) continue;
        this.edges = this.edges.filter((e) => e !== list[0] && e !== list[1]);
        this.edges.push(joined);
        this.nodes.delete(id);
        changed = true;
        break;
      }
    }
  }
  trims() {
    const inc = this.incidence();
    for (const [id, list] of inc) {
      const n = this.nodes.get(id);
      const arms = list.map((e) => {
        const near = e.a === id ? e.pts[1] : e.pts[e.pts.length - 2];
        const L = dist(near, n) || 1;
        return { e, d: { x: (near.x - n.x) / L, z: (near.z - n.z) / L } };
      });
      for (const a of arms) {
        let t = 0;
        for (const o of arms)
          if (o !== a) {
            const sn = Math.abs(a.d.x * o.d.z - a.d.z * o.d.x);
            const hw = o.e.ow ? 2 : HW[o.e.kind];
            if (sn > 0.3) t = Math.max(t, hw / sn);
          }
        t = list.length < 3 ? 0.5 : t + (a.e.kind === 'zone' ? 3.5 : 5);
        if (a.e.a === id) a.e.tA = t;
        else a.e.tB = t;
      }
    }
  }
  contractShort(minCore) {
    this.trims();
    const pairs = [];
    const drop = [];
    const degree = new Map();
    const deadAt = new Map();
    for (const e of this.edges) {
      degree.set(e.a, (degree.get(e.a) || 0) + 1);
      if (e.b !== e.a) degree.set(e.b, (degree.get(e.b) || 0) + 1);
      if (e.dead) for (const id of new Set([e.a, e.b])) (deadAt.get(id) || deadAt.set(id, []).get(id)).push(e);
    }
    const between = new Map();
    const pairKey = (e) => (e.a < e.b ? e.a + '|' + e.b : e.b + '|' + e.a);
    if (this.apart)
      for (const e of this.edges) (between.get(pairKey(e)) || between.set(pairKey(e), []).get(pairKey(e))).push(e);
    const twins = (e) => (between.get(pairKey(e)) || []).filter((o) => o !== e);
    for (const e of this.edges) {
      const core = polyLen(e.pts) - (e.tA || 0) - (e.tB || 0);
      if (core >= minCore || this.fixed(e) || (this.loops && e.a === e.b)) continue;
      if (this.apart && e.ring && polyLen(e.pts) >= RING_PIECE) continue;
      const A = this.nodes.get(e.a);
      const B = this.nodes.get(e.b);
      const deadEnd = [...new Set([e.a, e.b])].some((id) => (deadAt.get(id) || []).some((o) => o !== e));
      if (A.edge || B.edge) drop.push(e);
      else if (e.link && twins(e).some((o) => !o.link)) e.apart = true;
      else if (twins(e).length && twins(e).every((o) => o.link) && degree.get(e.a) + degree.get(e.b) <= 8)
        pairs.push([e.a, e.b]);
      else if (degree.get(e.a) + degree.get(e.b) <= 6 || (!deadEnd && !this.apart) || core < minCore / 2)
        pairs.push([e.a, e.b]);
      else e.apart = true;
    }
    if (!pairs.length && !drop.length) return false;
    this.edges = this.edges.filter((e) => !drop.includes(e));
    if (pairs.length) this.merge(pairs.slice(0, 1));
    return true;
  }
  core(banned = () => false) {
    const inc = this.incidence();
    const states = [];
    for (const e of this.edges) {
      if (e.ow >= 0) states.push({ e, fwd: true });
      if (e.ow <= 0) states.push({ e, fwd: false });
    }
    const order = new Map(this.edges.map((e, i) => [e, i]));
    const key = (e, fwd) => order.get(e) * 2 + (fwd ? 0 : 1);
    const byKey = new Map(states.map((st) => [key(st.e, st.fwd), st]));
    const outside = { outside: true };
    const leaving = [];
    if (this.portals)
      for (const st of states) {
        const from = st.fwd ? st.e.a : st.e.b;
        if (this.nodes.get(from).edge) leaving.push(st);
      }
    const next = (st) => {
      if (st === outside) return leaving;
      const at = st.fwd ? st.e.b : st.e.a;
      const list = inc.get(at);
      const out = [];
      if (this.portals && this.nodes.get(at).edge) out.push(outside);
      if (list.length === 1) {
        const back = byKey.get(key(st.e, !st.fwd));
        if (back) out.push(back);
        return out;
      }
      for (const o of list) {
        if (o === st.e || banned(at, st.e, o)) continue;
        const fwd = o.a === at;
        const t = byKey.get(key(o, fwd));
        if (t) out.push(t);
        if (o.a === at && o.b === at) {
          const t2 = byKey.get(key(o, false));
          if (t2) out.push(t2);
        }
      }
      return out;
    };
    let index = 0;
    const idx = new Map();
    const low = new Map();
    const on = new Set();
    const stack = [];
    let best = [];
    for (const s0 of states) {
      if (idx.has(s0)) continue;
      const work = [[s0, next(s0), 0]];
      idx.set(s0, index);
      low.set(s0, index++);
      stack.push(s0);
      on.add(s0);
      while (work.length) {
        const top = work[work.length - 1];
        const [v, nb, i] = top;
        if (i < nb.length) {
          top[2]++;
          const w = nb[i];
          if (!idx.has(w)) {
            idx.set(w, index);
            low.set(w, index++);
            stack.push(w);
            on.add(w);
            work.push([w, next(w), 0]);
          } else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
          continue;
        }
        work.pop();
        if (work.length) {
          const u = work[work.length - 1][0];
          low.set(u, Math.min(low.get(u), low.get(v)));
        }
        if (low.get(v) === idx.get(v)) {
          const comp = [];
          let w;
          do {
            w = stack.pop();
            on.delete(w);
            comp.push(w);
          } while (w !== v);
          if (comp.length > best.length) best = comp;
        }
      }
    }
    const keep = new Set(best);
    return (e, fwd) => keep.has(byKey.get(key(e, fwd)));
  }
  markThrough(banned) {
    const inCore = this.core(banned);
    return this.edges.filter((e) => {
      const [f, r] = [inCore(e, true), inCore(e, false)];
      if (!e.ow) e.noThrough = f === r ? 0 : f ? -1 : 1;
      return f || r;
    });
  }
  strongest() {
    const edges = this.markThrough();
    this.edges = edges;
    const used = new Set(edges.flatMap((e) => [e.a, e.b]));
    for (const id of [...this.nodes.keys()]) if (!used.has(id)) this.nodes.delete(id);
  }
}

export function flip(e) {
  return {
    ...e,
    a: e.b,
    b: e.a,
    pts: e.pts.slice().reverse(),
    ow: -e.ow,
    noThrough: -e.noThrough || 0,
    endsA: e.endsB,
    endsB: e.endsA,
    tA: e.tB,
    tB: e.tA,
    leftA: e.leftB,
    leftB: e.leftA,
    nl: e.nl && [e.nl[1], e.nl[0]],
    tu: e.tu && [e.tu[1], e.tu[0]],
  };
}

export const noThroughList = (oriented) =>
  oriented.flatMap((f, i) => (f.noThrough && !f.ow ? [[i, f.noThrough > 0 ? 0 : 1]] : []));

export function clusterClose(net, r, canJoin = () => true) {
  const list = [...net.nodes.values()];
  const grid = new Map();
  const cell = (v) => Math.floor(v / r);
  list.forEach((n, i) => {
    const k = cell(n.x) + ',' + cell(n.z);
    (grid.get(k) || grid.set(k, []).get(k)).push(i);
  });
  const found = [];
  list.forEach((a, i) => {
    for (let gx = cell(a.x) - 1; gx <= cell(a.x) + 1; gx++)
      for (let gz = cell(a.z) - 1; gz <= cell(a.z) + 1; gz++)
        for (const j of grid.get(gx + ',' + gz) || []) {
          const b = list[j];
          if (j > i && !a.edge && !b.edge && dist(a, b) < r && canJoin(a, b)) found.push([i, j]);
        }
  });
  found.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const pairs = found.map(([i, j]) => [list[i].id, list[j].id]);
  if (pairs.length) net.merge(pairs);
}

export function markSignals(net, signals, within) {
  const arms = net.incidence();
  const junctions = [...net.nodes.values()].filter((n) => arms.get(n.id).length >= 3);
  for (const p of signals) {
    let best = null;
    for (const n of junctions) if (dist(n, p) < within && (!best || dist(n, p) < dist(best, p))) best = n;
    if (best) best.sig = true;
  }
}

export function tidy(net, minCore = 16) {
  for (;;) {
    net.mergeParallel();
    net.pruneDeadEnds();
    net.joinPasses();
    net.strongest();
    if (!net.contractShort(minCore)) break;
  }
  net.mergeParallel();
  net.pruneDeadEnds();
  net.joinPasses();
  net.strongest();
}

export function wayPoints(data, ids, proj) {
  const at = new Map();
  for (const el of data.elements) if (el.type === 'node' && el.lat != null) at.set(el.id, el);
  const pts = [];
  let tags = null;
  for (const id of ids) {
    const way = data.elements.find((el) => el.type === 'way' && el.id === id);
    if (!way) throw new Error('way ' + id + ' is not in the map data');
    tags = tags || way.tags;
    const list = way.nodes.map((k) => at.get(k)).map((n) => proj(n.lat, n.lon));
    addAll(pts, pts.length ? list.slice(1) : list);
  }
  return { pts, tags };
}

export function nearestNode(net, p, within) {
  let best = null;
  for (const n of net.nodes.values()) if (!best || dist(n, p) < dist(best, p)) best = n;
  if (!best || dist(best, p) > within) throw new Error('no junction within ' + within + ' m of ' + JSON.stringify(p));
  return best;
}

function pointAt(pts, s) {
  for (let i = 1; i < pts.length; i++) {
    const L = dist(pts[i - 1], pts[i]);
    if (s <= L || i === pts.length - 1) {
      const t = Math.min(1, s / (L || 1));
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t };
    }
    s -= L;
  }
  return pts[0];
}

export function dropDeadAlong(net, pts, within) {
  const near = (p) => pts.some((q, i) => i > 0 && projectOnSeg(p, pts[i - 1], q).d < within);
  net.edges = net.edges.filter((e) => !(e.dead && e.pts.every(near)));
  const used = new Set(net.edges.flatMap((e) => [e.a, e.b]));
  for (const id of [...net.nodes.keys()]) if (!used.has(id)) net.nodes.delete(id);
}

export function attachSite(net, town, data) {
  const site = town.site;
  const proj = projector(town.lat, town.lon);
  const o = proj(site.origin.lat, site.origin.lon);
  const local = ([x, z]) => ({ x: o.x + x, z: o.z + z });
  const drive = site.drive.map(local);
  const addNode = (id, p, extra) => net.nodes.set(id, { id, x: p.x, z: p.z, sig: false, edge: false, ...extra });
  let gate;
  if (site.street) {
    const { pts, tags } = wayPoints(data, site.street.ways, proj);
    const endAt = local(site.street.end);
    const last = pts.reduce((k, p, i) => (dist(p, endAt) < dist(pts[k], endAt) ? i : k), 0);
    const street = pts.slice(0, last + 1);
    const from = nearestNode(net, street[0], 25);
    let cut = { i: 1, d: 1e9, q: street[0] };
    for (let i = 1; i < street.length; i++) {
      const pr = projectOnSeg(drive[drive.length - 1], street[i - 1], street[i]);
      if (pr.d < cut.d) cut = { i, d: pr.d, q: pr.q };
    }
    addNode('siteGate', cut.q);
    addNode('siteEnd', street[street.length - 1], { dead: true });
    gate = net.nodes.get('siteGate');
    const attr = attrsOf(tags);
    const before = [{ x: from.x, z: from.z }, ...street.slice(1, cut.i), cut.q];
    const after = [cut.q, ...street.slice(cut.i)];
    net.edges.push({ ...attr, a: from.id, b: gate.id, pts: before, dead: true, exit: true });
    net.edges.push({ ...attr, a: gate.id, b: 'siteEnd', pts: after, dead: true });
  } else gate = nearestNode(net, drive[drive.length - 1], 15);
  addNode('siteLot', drive[0], { dead: true });
  net.edges.push({
    a: 'siteLot',
    b: gate.id,
    pts: [...drive.slice(0, -1), { x: gate.x, z: gate.z }],
    kind: 'zone',
    limit: 30,
    vb: false,
    name: '',
    ow: site.oneway ? 1 : 0,
    dead: true,
    exit: true,
    lot: true,
  });
  const toNet = (v) =>
    Array.isArray(v) && v.length === 2 && v.every((q) => typeof q === 'number')
      ? local(v)
      : Array.isArray(v)
        ? v.map(toNet)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, q]) => [k, toNet(q)]))
          : v;
  return { gate, start: pointAt(drive, site.bay), at: o, model: toNet(site.model || {}) };
}

export function siteOut(site, at) {
  const out = (v) =>
    v && typeof v === 'object' && 'x' in v && 'z' in v
      ? at(v)
      : Array.isArray(v)
        ? v.map(out)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, q]) => [k, out(q)]))
          : v;
  return { at: at(site.at), ...out(site.model) };
}

export function build(town, data) {
  const proj = projector(town.lat, town.lon);
  const { ways, schools, signals, lefts } = readOsm(data, town);
  const g = segmentGraph(ways, town.box);
  const links = splitDualJunctions(g);
  const net = new Net(
    new Map([...g.nodes.values()].map((n) => [n.id, { id: n.id, x: n.x, z: n.z, sig: n.sig, edge: !!n.edge }])),
    chains(g),
    town.keep,
  );
  const used = new Set(net.edges.flatMap((e) => [e.a, e.b]));
  for (const id of [...net.nodes.keys()]) if (!used.has(id)) net.nodes.delete(id);
  net.merge(links.filter(([a, b]) => net.nodes.has(a) && net.nodes.has(b)));
  clusterClose(net, 18);
  tidy(net);
  markSignals(net, signals, 30);
  for (const l of town.lights || []) nearestNode(net, proj(l.lat, l.lon), 20).sig = true;
  if (town.site && town.site.street) dropDeadAlong(net, wayPoints(data, town.site.street.ways, proj).pts, 8);
  const site = town.site ? attachSite(net, town, data) : null;
  markLefts(net, lefts, 35);

  const minZ = boundsOf([...net.nodes.values(), ...net.edges.flatMap((e) => e.pts)]).z0;
  const exits = [...net.nodes.values()]
    .filter((n) => n.edge)
    .map((n) => ({ n, e: net.edges.find((e) => e.a === n.id || e.b === n.id) }))
    .filter((q) => q.e && !q.e.ow && q.e.kind !== 'zone')
    .sort((p, q) => p.n.z - q.n.z);
  if (!exits.length) throw new Error(town.id + ': no road leaves the town');
  const ex = exits[0].n;
  const ee = exits[0].e;
  const inner = ee.a === ex.id ? ee.pts[1] : ee.pts[ee.pts.length - 2];
  const ol = dist(ex, inner) || 1;
  const out = { x: (ex.x - inner.x) / ol, z: (ex.z - inner.z) / ol };
  const top = town.shift
    ? { x: EXIT.x - town.shift.dx, z: EXIT.z - town.shift.dz }
    : { x: ex.x + out.x * 110, z: Math.min(minZ, ex.z) - 150 };
  const link = [];
  for (let i = 1; i < 16; i++) {
    const t = i / 16;
    const c = { x: ex.x + out.x * 55, z: ex.z + out.z * 55 };
    const u = 1 - t;
    link.push({
      x: u * u * ex.x + 2 * u * t * c.x + t * t * top.x,
      z: u * u * ex.z + 2 * u * t * c.z + t * t * top.z,
    });
  }
  const dx = EXIT.x - top.x;
  const dz = EXIT.z - top.z;
  const r1 = (v) => Math.round(v * 10) / 10;
  const ids = new Map();
  const arms = net.incidence();
  const deadEnd = (n) => arms.get(n.id).length === 1 && arms.get(n.id)[0].dead;
  const nodes = [...net.nodes.values()].map((n, i) => {
    ids.set(n.id, i);
    return [r1(n.x + dx), r1(n.z + dz), (n.sig ? 1 : 0) | (n.edge ? 2 : 0) | (deadEnd(n) || n.dead ? 4 : 0)];
  });
  const names = [];
  const nameIdx = (s) => {
    let k = names.indexOf(s);
    if (k < 0) k = names.push(s) - 1;
    return k;
  };
  const edges = net.edges.map((e) => {
    const f = e.ow < 0 ? flip(e) : e;
    const shape = filletCorners(simplify(f.pts, 0.8), ARC[f.kind])
      .slice(1, -1)
      .flatMap((p) => [r1(p.x + dx), r1(p.z + dz)]);
    return [
      ids.get(f.a),
      ids.get(f.b),
      f.kind,
      (f.ow ? 1 : 0) |
        (f.vb ? 2 : 0) |
        (f.dual ? 4 : 0) |
        (f.dead ? 8 : 0) |
        (f.exit ? 16 : 0) |
        (f.lot ? 32 : 0) |
        (f.apart ? 64 : 0),
      f.limit,
      nameIdx(f.name),
      shape,
    ];
  });
  const st = site ? site.start : proj(town.start.lat, town.start.lon);
  const at = (p) => [r1(p.x + dx), r1(p.z + dz)];
  return {
    id: town.id,
    de: town.de,
    en: town.en,
    centre: town.centre,
    style: town.style,
    attribution: '© OpenStreetMap contributors, ODbL',
    exit: ids.get(ex.id),
    link: simplify([ex, ...link, top], 0.4)
      .slice(1)
      .flatMap((p) => [r1(p.x + dx), r1(p.z + dz)]),
    start: at(st),
    ...(site ? { gate: at(site.gate), site: siteOut(site, at) } : {}),
    geo: [town.lat, town.lon, Math.round(dx * 1000) / 1000, Math.round(dz * 1000) / 1000],
    schools: schools.map((p) => [r1(p.x + dx), r1(p.z + dz)]),
    names,
    nodes,
    edges,
    noThrough: noThroughList(net.edges.map((e) => (e.ow < 0 ? flip(e) : e))),
    conds: net.edges.flatMap((e, i) => (e.cond ? [[i, e.cond.v, e.cond.plate, e.cond.late ? 1 : 0]] : [])),
    duals: net.edges.flatMap((e, i) => (!e.ow && e.gap ? [[i, r1(e.gap)]] : [])),
    lanes: net.edges.flatMap((e, i) => {
      const f = e.ow < 0 ? flip(e) : e;
      const nl = f.nl || [1, 1];
      const fwd = Math.max(1, nl[0]);
      const back = f.ow ? 1 : Math.max(1, nl[1]);
      return fwd === 1 && back === 1 ? [] : [[i, fwd, back, f.bl ? 1 : 0]];
    }),
    lefts: net.edges.flatMap((e, i) => {
      const f = e.ow < 0 ? flip(e) : e;
      return [f.leftB ? [i, 0] : null, f.leftA ? [i, 1] : null].filter(Boolean);
    }),
  };
}

function query(town) {
  const m = 60;
  const b = town.box;
  const lat = (z) => town.lat - z / 110540;
  const lon = (x) => town.lon + x / (Math.cos((town.lat * Math.PI) / 180) * 111320);
  const bbox = [lat(b.s + m), lon(-b.w0 - m), lat(-b.n - m), lon(b.e + m)].map((v) => v.toFixed(5)).join(',');
  return (
    `[out:json][timeout:90][bbox:${bbox}];` +
    `(way["highway"~"${ROADS}"];)->.r;(.r;>;)->.n;` +
    `nwr["amenity"~"^(school|kindergarten)$"]->.s;(.r;.n;);out body;.s out center;`
  );
}

async function main() {
  const want = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const cacheArg = process.argv.find((a) => a.startsWith('--cache='));
  const cache = cacheArg ? cacheArg.slice(8) : path.join(os.tmpdir(), 'fahrsim-osm');
  fs.mkdirSync(cache, { recursive: true });
  const out = [];
  for (const town of TOWNS) {
    if (!town.start) continue;
    console.log(town.id);
    const file = path.join(cache, town.id + '.json');
    if (want.includes(town.id)) fs.rmSync(file, { force: true });
    const data = await overpass(query(town), file);
    const t = build(town, data);
    console.log(`  ${t.nodes.length} junctions, ${t.edges.length} streets`);
    out.push(t);
  }
  const body = out.map((t) => '  ' + JSON.stringify(t)).join(',\n');
  fs.writeFileSync(OUT, 'export const TOWNS = [\n' + body + '\n];\n');
  console.log('wrote', path.relative(ROOT, OUT));
}

if (import.meta.url === 'file://' + process.argv[1]) await main();
