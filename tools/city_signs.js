import { flip, polyLen } from './build_towns.js';

const RULES = [
  [/^regulatory--yield--/, 'yield', 'yield', 205],
  [/^regulatory--stop--/, 'stop', 'stop', 206],
  [/^regulatory--priority-road--/, 'prio', 'prio', 306],
  [/^warning--crossroads--g1$/, 'vorfahrt', 'next', 301],
  [/^regulatory--end-of-priority-road--/, null, 'prioEnd', 307],
  [/^regulatory--maximum-speed-limit-(\d+)--/, null, 'speed', 274],
  [/^regulatory--end-of-maximum-speed-limit-(\d+)--/, null, 'speedEnd', 278],
  [/^regulatory--speed-limit-zone--/, null, 'zone', 274.1],
  [/^regulatory--end-of-speed-limit-zone--/, null, 'zoneEnd', 274.2],
  [/^information--living-street--/, null, 'zone', 325.1],
  [/^information--end-of-living-street--/, null, 'zoneEnd', 325.2],
  [/^regulatory--no-entry--/, 'noentry', 'draw', 267],
  [/^regulatory--one-way-left--/, 'ow_l', 'draw', 220],
  [/^regulatory--one-way-right--/, 'ow_r', 'draw', 220],
  [/^regulatory--one-way-straight--/, null, 'draw', 220],
  [/^regulatory--roundabout--/, 'round', 'draw', 215],
  [/^regulatory--(turn-left|turn-left-ahead)--/, 'mustL', 'draw', 209],
  [/^regulatory--(turn-right|turn-right-ahead)--/, 'mustR', 'draw', 209],
  [/^regulatory--go-straight--/, 'mustS', 'draw', 209],
  [/^regulatory--go-straight-or-turn-right--/, 'mustSR', 'draw', 214],
  [/^regulatory--go-straight-or-turn-left--/, 'mustSL', 'draw', 214],
  [/^regulatory--turn-left-or-right--/, null, 'draw', 214],
  [/^regulatory--keep-right--/, null, 'draw', 222],
  [/^regulatory--keep-left--/, null, 'draw', 222],
  [/^regulatory--pass-on-either-side--/, null, 'draw', 222],
  [/^regulatory--no-left-turn--/, null, 'draw', 0],
  [/^regulatory--no-right-turn--/, null, 'draw', 0],
  [/^regulatory--no-u-turn--/, null, 'draw', 0],
  [/^regulatory--no-overtaking--/, null, 'draw', 276],
  [/^regulatory--end-of-no-overtaking--/, null, 'draw', 280],
  [/^regulatory--end-of-prohibition--/, null, 'draw', 282],
  [/^regulatory--priority-over-oncoming-vehicles--/, 'gv308', 'draw', 308],
  [/^regulatory--(yield-to-oncoming-traffic|give-way-to-oncoming-traffic)--/, 'gv208', 'draw', 208],
  [/^regulatory--no-stopping--/, 'nostop', 'draw', 283],
  [/^regulatory--no-parking--/, 'nopark', 'draw', 286],
  [/^regulatory--no-heavy-goods-vehicles--/, 'nolkw', 'draw', 253],
  [/^regulatory--no-motor-vehicles--/, 'nokfz', 'draw', 260],
  [/^regulatory--road-closed-to-vehicles--/, 'noveh', 'draw', 250],
  [/^regulatory--height-limit--/, null, 'draw', 265],
  [/^regulatory--weight-limit--/, null, 'draw', 262],
  [/^regulatory--width-limit--/, null, 'draw', 264],
  [/^information--pedestrians-crossing--/, 'zebra', 'draw', 350],
  [/^information--dead-end--/, 'sack', 'draw', 357],
  [/^warning--pedestrians-crossing--/, 'peds', 'draw', 133],
  [/^warning--children--/, 'kinder', 'draw', 136],
  [/^warning--bicycles-crossing--/, 'bikewarn', 'draw', 138],
  [/^warning--other-danger--/, 'danger', 'draw', 101],
  [/^warning--traffic-signals--/, 'signals', 'draw', 131],
  [/^warning--slippery-road-surface--/, 'slip', 'draw', 114],
  [/^warning--(uneven-road|road-bump)--/, 'bumps', 'draw', 112],
  [/^warning--wild-animals--/, 'wild', 'draw', 142],
  [/^warning--roadworks--/, 'works', 'draw', 123],
  [/^warning--road-narrows-right--/, 'narrowR', 'draw', 121],
  [/^warning--road-narrows-left--/, null, 'draw', 121],
  [/^warning--railroad-crossing/, 'railwarn', 'draw', 151],
  [/^warning--two-way-traffic--/, null, 'draw', 125],
  [/^warning--crossroads--g3$/, null, 'draw', 102],
  [/^warning--(curve|double-curve)-/, null, 'draw', 103],
];

export const PRIORITY_KINDS = ['yield', 'stop', 'prio', 'next'];
const REACH = { yield: 50, stop: 50, prio: 60, next: 150 };
const NEAR = 20;
const NEAR_BIG = 30;
const MERGE = 12;
const PAST = 2;

export function classify(value) {
  for (const [re, code, kind, vz] of RULES) {
    const m = re.exec(value);
    if (!m) continue;
    const v = kind === 'speed' || kind === 'speedEnd' ? +m[1] : null;
    return { code, kind, vz, v, short: value.replace(/--g\d+$/, '') };
  }
  return null;
}

const BIG = (e) => e.kind === 'motorway' || e.kind === 'ramp';

function segIndex(oriented, cell) {
  const grid = new Map();
  oriented.forEach((f, ei) => {
    let cum = 0;
    for (let k = 1; k < f.pts.length; k++) {
      const a = f.pts[k - 1];
      const b = f.pts[k];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const seg = { ei, a, b, cum, len, first: k === 1, last: k === f.pts.length - 1 };
      cum += len;
      if (len < 1e-6) continue;
      const i0 = Math.floor(Math.min(a.x, b.x) / cell);
      const i1 = Math.floor(Math.max(a.x, b.x) / cell);
      const j0 = Math.floor(Math.min(a.z, b.z) / cell);
      const j1 = Math.floor(Math.max(a.z, b.z) / cell);
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const key = i + ',' + j;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(seg);
        }
    }
  });
  return (p, r) => {
    const out = new Set();
    for (let i = Math.floor((p.x - r) / cell); i <= Math.floor((p.x + r) / cell); i++)
      for (let j = Math.floor((p.z - r) / cell); j <= Math.floor((p.z + r) / cell); j++)
        for (const s of grid.get(i + ',' + j) || []) out.add(s);
    return out;
  };
}

export function travelOf(deg) {
  const th = (deg * Math.PI) / 180;
  return { x: -Math.sin(th), z: Math.cos(th) };
}

const SIGN_AHEAD = 60;

export function giveWaySigns(elements, ways, pts) {
  const onWays = new Map();
  for (const w of ways)
    w.nodes.forEach((p, i) => (onWays.get(p.id) || onWays.set(p.id, []).get(p.id)).push({ line: w.nodes, i }));
  const junction = (p) => onWays.get(p.id).reduce((n, { line, i }) => n + (i > 0) + (i < line.length - 1), 0) > 2;
  const ahead = ({ line, i }, step) => {
    let far = 0;
    for (let k = i + step; line[k] && far <= SIGN_AHEAD; k += step) {
      far += Math.hypot(line[k].x - line[k - step].x, line[k].z - line[k - step].z);
      if (junction(line[k])) return far;
    }
    return Infinity;
  };
  const signs = [];
  for (const el of elements) {
    const kind = { stop: 'stop', give_way: 'yield' }[el.tags?.highway];
    const at = el.type === 'node' && kind && onWays.get('o' + el.id);
    if (at?.length !== 1 || junction(pts.get(el.id))) continue;
    const [{ line, i }] = at;
    const both = [ahead(at[0], 1), ahead(at[0], -1)];
    const step = { forward: 1, backward: -1 }[el.tags.direction] || Math.sign(both[1] - both[0]);
    const [p, q] = [line[i], line[i + step] || line[i - step]];
    if (!step || !q) continue;
    const L = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    const sense = line[i + step] ? 1 : -1;
    signs.push({
      id: 'osm' + el.id,
      object_value: `regulatory--${kind}--osm`,
      geometry: { coordinates: [el.lon, el.lat] },
      last_seen_at: '9999',
      heading: { x: ((q.x - p.x) / L) * sense, z: ((q.z - p.z) / L) * sense },
      mapped: true,
    });
  }
  return signs;
}

function headingOf(f, turn) {
  if (f.heading) return f.heading;
  return typeof f.aligned_direction === 'number' ? travelOf(f.aligned_direction + turn) : null;
}

function snapOne(f, p, cls, oriented, near, turn) {
  const head = headingOf(f, turn);
  let best = null;
  for (const s of near(p, NEAR_BIG)) {
    const e = oriented[s.ei];
    const u = { x: (s.b.x - s.a.x) / s.len, z: (s.b.z - s.a.z) / s.len };
    const raw = (p.x - s.a.x) * u.x + (p.z - s.a.z) * u.z;
    if ((s.first && raw < -PAST) || (s.last && raw > s.len + PAST)) continue;
    const t = Math.max(0, Math.min(s.len, raw));
    const q = { x: s.a.x + u.x * t, z: s.a.z + u.z * t };
    const d = Math.hypot(p.x - q.x, p.z - q.z);
    if (d > (BIG(e) ? NEAR_BIG : NEAR)) continue;
    const across = (p.x - q.x) * -u.z + (p.z - q.z) * u.x;
    let dir;
    let score = d;
    if (head) {
      const c = head.x * u.x + head.z * u.z;
      if (Math.abs(c) < 0.7) continue;
      dir = c > 0 ? 1 : -1;
      score += 10 * (1 - Math.abs(c));
    } else dir = across >= 0 ? 1 : -1;
    if (e.ow && dir < 0 && cls.code !== 'noentry') continue;
    if (e.ow && dir > 0 && cls.code === 'noentry') continue;
    if (!best || score < best.score) {
      const side = across * dir >= 0 ? 1 : -1;
      best = { score, ei: s.ei, s: s.cum + t, d, dir, side, head: !!head };
    }
  }
  return best;
}

function junctionOf(oriented, inc, ei, s, dir, reach) {
  const e = oriented[ei];
  let len = polyLen(e.pts);
  let dist = dir > 0 ? len - s : s;
  let node = dir > 0 ? e.b : e.a;
  let arm = ei;
  for (let hop = 0; hop < 8 && dist <= reach; hop++) {
    const es = inc.get(node);
    if (es.length >= 3) return { node, arm, dist };
    if (es.length !== 2) return null;
    const next = es[0] === arm ? es[1] : es[0];
    if (next === arm) return null;
    const f = oriented[next];
    if (f.ow && f.a !== node) return null;
    len = polyLen(f.pts);
    dist += len;
    node = f.a === node ? f.b : f.a;
    arm = next;
  }
  return null;
}

export function snapCitySigns(features, proj, net, since = '2015-01-01', turn = 0) {
  const oriented = net.edges.map((e) => (e.ow < 0 ? flip(e) : e));
  const nodeIds = [...net.nodes.keys()];
  const nodeIdx = new Map(nodeIds.map((id, i) => [id, i]));
  const inc = new Map(nodeIds.map((id) => [id, []]));
  oriented.forEach((f, i) => {
    inc.get(f.a).push(i);
    if (f.b !== f.a) inc.get(f.b).push(i);
  });
  const near = segIndex(oriented, 40);
  const stats = { features: features.length, kept: 0, ignored: 0, old: 0, far: 0, dupes: 0, noHeading: 0 };
  const raw = [];
  for (const f of features) {
    const cls = classify(f.object_value);
    if (!cls) {
      stats.ignored++;
      continue;
    }
    if ((f.last_seen_at || '') < since) {
      stats.old++;
      continue;
    }
    const [lon, lat] = f.geometry.coordinates;
    const p = proj(lat, lon);
    const hit = snapOne(f, p, cls, oriented, near, turn);
    if (!hit) {
      stats.far++;
      continue;
    }
    if (!hit.head) stats.noHeading++;
    raw.push({ ...cls, ...hit, id: f.id, seen: f.last_seen_at || '', lat, lon, mapped: !!f.mapped });
  }
  raw.sort((a, b) => a.ei - b.ei || a.dir - b.dir || a.short.localeCompare(b.short) || a.s - b.s);
  const kept = [];
  for (const r of raw) {
    const prev = kept.at(-1);
    if (prev && prev.ei === r.ei && prev.dir === r.dir && prev.short === r.short && r.s - prev.s0 < MERGE) {
      stats.dupes++;
      if (r.seen > prev.seen) Object.assign(prev, { ...r, s0: prev.s0 });
      continue;
    }
    kept.push({ ...r, s0: r.s });
  }
  for (const k of kept) {
    const reach = REACH[k.kind] || 30;
    const j = reach ? junctionOf(oriented, inc, k.ei, k.s, k.dir, reach) : null;
    k.len = polyLen(oriented[k.ei].pts);
    if (j) Object.assign(k, { node: nodeIdx.get(j.node), arm: j.arm, nodeDist: j.dist });
  }
  const signs = onePerApproach(kept, stats);
  stats.kept = signs.length;
  return { signs, stats, oriented };
}

const GIVE_WAY = { stop: 2, yield: 1 };
const betterSign = (k, b) =>
  k.mapped !== b.mapped
    ? k.mapped
    : GIVE_WAY[k.kind] > GIVE_WAY[b.kind] || (k.kind === b.kind && k.nodeDist < b.nodeDist);
function onePerApproach(kept, stats) {
  const best = new Map();
  for (const k of kept) {
    if (!GIVE_WAY[k.kind] || k.node == null) continue;
    const key = k.node + '|' + k.arm;
    const b = best.get(key);
    if (!b || betterSign(k, b)) best.set(key, k);
  }
  stats.approachDupes = 0;
  for (const k of kept) if (PRIORITY_KINDS.includes(k.kind) && k.node != null) k.side = 1;
  return kept.filter((k) => {
    if (k.mapped && k.node == null) return false;
    const sign = k.node == null ? null : best.get(k.node + '|' + k.arm);
    const beaten = GIVE_WAY[k.kind] ? sign : sign?.mapped && PRIORITY_KINDS.includes(k.kind) && sign;
    if (!beaten || beaten === k) return true;
    stats.approachDupes++;
    return false;
  });
}

const r3 = (v) => Math.round(v * 1000);

export const GAME_SIGNS =
  /^(yield|stop|prio|vorfahrt|round|noentry|ow_r|ow_l|nostop|nopark|nolkw|kinder|peds|bikewarn|danger|signals|slip|bumps|wild|narrowR|railwarn)$/;

export function packSigns(signs) {
  const placed = signs.filter((k) => k.code && GAME_SIGNS.test(k.code));
  const types = [...new Set(placed.map((k) => k.code))].sort();
  const at = new Map(types.map((t, i) => [t, i]));
  const list = placed
    .map((k) => [
      at.get(k.code),
      k.ei,
      Math.min(1000, Math.max(0, r3(k.s / (k.len || 1)))),
      k.side,
      k.dir,
      k.node == null ? -1 : k.node,
      k.arm == null ? -1 : k.arm,
      ...(k.mapped ? [1] : []),
    ])
    .sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0] || a[4] - b[4]);
  return { types, list };
}
