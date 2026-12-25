import { LEVEL, UNDERPASS, heightAt, levelAt, rampShape } from '../core/levels.js';
import { gridAddSegment, gridNear, makeGrid, mapGrids } from '../core/grid.js';
import { Poly, addAll } from '../core/util.js';

const ramp = LEVEL.height / LEVEL.grade;
export const SPAN = { keep: 80, touch: 3, join: 2 * ramp };
const cache = new WeakMap();

function underpassRamp(e, atEnd, distance, level, inTunnel) {
  const shortest = (-level * LEVEL.height) / UNDERPASS.grade / (1 - UNDERPASS.round);
  if (level >= 0 || shortest >= ramp) return ramp;
  let road = e;
  let end = atEnd;
  let way = distance;
  while (way < ramp) {
    const node = end ? road.nb : road.na;
    if (inTunnel(node)) return ramp;
    if (node.arms.length > 2) {
      const low = -level * LEVEL.height * rampShape(1 - way / ramp);
      const trim = (end ? road.trimB : road.trimA) || 0;
      return low > UNDERPASS.low ? Math.min(ramp, Math.max(shortest, way - trim)) : ramp;
    }
    const next = node.arms.find((arm) => arm.e !== road);
    if (!next) return ramp;
    road = next.e;
    end = next.end ? 0 : 1;
    way += road.len;
  }
  return ramp;
}

function crossings(edges) {
  const grid = makeGrid(32);
  for (const e of edges) {
    const p = e.poly.p;
    for (let k = 1; k < p.length; k++) gridAddSegment(grid, { e, k }, p[k - 1], p[k]);
  }
  const near = [];
  return (e, a, b) => {
    const out = [];
    const p = e.poly.p;
    const cum = e.poly.cum;
    for (let k = 1; k < p.length; k++) {
      if (cum[k] < a || cum[k - 1] > b) continue;
      const A = p[k - 1];
      const B = p[k];
      const mx = (A.x + B.x) / 2;
      const mz = (A.z + B.z) / 2;
      for (const i of gridNear(grid, mx, mz, Math.hypot(B.x - A.x, B.z - A.z) / 2 + 1, near)) {
        const { e: o, k: m } = grid.items[i];
        if (o === e) continue;
        const C = o.poly.p[m - 1];
        const D = o.poly.p[m];
        const rx = B.x - A.x;
        const rz = B.z - A.z;
        const sx = D.x - C.x;
        const sz = D.z - C.z;
        const den = rx * sz - rz * sx;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((C.x - A.x) * sz - (C.z - A.z) * sx) / den;
        const u = ((C.x - A.x) * rz - (C.z - A.z) * rx) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const s = cum[k - 1] + t * (cum[k] - cum[k - 1]);
        if (s < a || s > b) continue;
        const so = o.poly.cum[m - 1] + u * (o.poly.cum[m] - o.poly.cum[m - 1]);
        const x = A.x + rx * t;
        const z = A.z + rz * t;
        const shared = [o.na, o.nb].some((n) => (n === e.na || n === e.nb) && Math.hypot(n.x - x, n.z - z) < 3);
        const sin = Math.abs(den) / Math.hypot(rx, rz) / Math.hypot(sx, sz);
        const w =
          (o.hw + (o.sw || 0) + 1) / Math.max(sin, 0.3) + (e.hw + (e.sw || 0)) * Math.sqrt(1 - Math.min(1, sin * sin));
        if (!shared) out.push({ o, s, so, w });
      }
    }
    return out;
  };
}

export function levelRuns(edges) {
  const cross = crossings(edges);
  const runs = [];
  for (const e of edges)
    for (const [a, b, level] of e.levels || []) {
      const hits = cross(e, a, b).filter(({ o, so }) => (level > 0 ? levelAt(o, so) < level : levelAt(o, so) > level));
      runs.push({ e, a, b, level, hits, crossed: hits.length > 0, group: null });
    }
  const parent = runs.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const atNode = new Map();
  runs.forEach((r, i) => {
    for (const [n, touch] of [
      [r.e.na, r.a <= SPAN.touch],
      [r.e.nb, r.b >= r.e.len - SPAN.touch],
    ]) {
      if (!touch) continue;
      if (!atNode.has(n)) atNode.set(n, []);
      atNode.get(n).push(i);
    }
  });
  for (const list of atNode.values())
    for (const i of list)
      for (const j of list) if (Math.sign(runs[i].level) === Math.sign(runs[j].level)) parent[find(i)] = find(j);
  const groups = new Map();
  runs.forEach((r, i) => {
    const g = find(i);
    if (!groups.has(g)) groups.set(g, { length: 0, crossed: false });
    const group = groups.get(g);
    group.length += r.b - r.a;
    group.crossed ||= r.crossed;
    r.group = group;
  });
  return runs.map((r) => ({ ...r, raised: r.group.crossed || (r.level > 0 && r.group.length >= SPAN.keep) }));
}

const rampsOf = (before = ramp, after = ramp) => (Math.min(before, after) < ramp ? [before, after] : []);

function joined(levels, len) {
  const inside = levels.filter(([a, b]) => a >= -SPAN.touch && b <= len + SPAN.touch).sort((p, q) => p[0] - q[0]);
  const out = levels.filter((l) => !inside.includes(l));
  let last = null;
  for (const l of inside) {
    if (last && last[2] === l[2] && l[0] - last[1] < SPAN.join) {
      if (l[1] > last[1]) {
        const ramps = rampsOf(last[3], l[4]);
        last.length = 1;
        addAll(last, [l[1], l[2], ...ramps]);
      }
    } else {
      last = [...l];
      out.push(last);
    }
  }
  return out;
}

export function roadProfiles(map) {
  if (!map.info?.city) return null;
  if (map.world) return map.world.profiles;
  if (cache.has(map.edgeList)) return cache.get(map.edgeList);
  const profiles = new Map();
  const ends = new Map();
  const queue = [];
  function approach(node, level, distance, length = ramp) {
    if (distance >= length) return;
    if (!ends.has(node)) ends.set(node, new Map());
    const seen = ends.get(node);
    const key = level + '|' + length;
    if (distance >= (seen.get(key)?.distance ?? Infinity)) return;
    const found = { level, distance, length };
    seen.set(key, found);
    queue.push([node, key, found]);
  }
  const profileOf = (e) => {
    if (!profiles.has(e)) profiles.set(e, { levels: [], spans: [], over: [] });
    return profiles.get(e);
  };
  const runs = levelRuns(map.edgeList);
  const raisedAt = new Map();
  for (const r of runs) {
    if (!r.raised) continue;
    if (r.a <= SPAN.touch) raisedAt.set(r.e.na, (raisedAt.get(r.e.na) || 0) + 1);
    if (r.b >= r.e.len - SPAN.touch) raisedAt.set(r.e.nb, (raisedAt.get(r.e.nb) || 0) + 1);
  }
  const inTunnel = (n) =>
    runs.some(
      (r) => r.level < 0 && ((r.e.na === n && r.a <= SPAN.touch) || (r.e.nb === n && r.b >= r.e.len - SPAN.touch)),
    );
  const street = (n) => n.arms.length > 2 && raisedAt.get(n) === 1;
  for (const r of runs) {
    const profile = profileOf(r.e);
    if (!r.raised) {
      if (r.level < 0) profile.over.push([r.a, r.b]);
      continue;
    }
    const first = Math.min(...r.hits.map((h) => h.s - h.w));
    const last = Math.max(...r.hits.map((h) => h.s + h.w));
    const a = r.a <= SPAN.touch && street(r.e.na) ? Math.max(r.a, Math.min(ramp, first)) : r.a;
    const b = r.b >= r.e.len - SPAN.touch && street(r.e.nb) ? Math.min(r.b, Math.max(r.e.len - ramp, last)) : r.b;
    if (b > a) {
      profile.levels.push([a, b, r.level]);
      const from = r.a <= SPAN.touch && raisedAt.get(r.e.na) > 1 ? 0 : a;
      const to = r.b >= r.e.len - SPAN.touch && raisedAt.get(r.e.nb) > 1 ? r.e.len : b;
      profile.spans.push([from, to, r.level]);
    } else profile.levels.push([(a + b) / 2, (a + b) / 2, r.level * Math.max(0, 1 - (a - b) / (2 * ramp))]);
  }
  for (const [e, profile] of profiles) {
    profile.levels = joined(profile.levels, e.len);
    for (const line of profile.levels) {
      const [a, b, level] = line;
      const before = underpassRamp(e, 0, Math.max(0, a), level, inTunnel);
      const after = underpassRamp(e, 1, Math.max(0, e.len - b), level, inTunnel);
      addAll(line, rampsOf(before, after));
      approach(e.na, level, Math.max(0, a), before);
      approach(e.nb, level, Math.max(0, e.len - b), after);
    }
  }
  for (const [node, key, found] of queue) {
    if (ends.get(node).get(key) !== found) continue;
    const { level, distance, length } = found;
    for (const { e, end } of node.arms) approach(end ? e.na : e.nb, level, distance + e.len, length);
  }
  for (const [node, distances] of ends)
    for (const { e, end } of node.arms) {
      const profile = profileOf(e);
      for (const { level, distance, length } of distances.values()) {
        const s = end ? e.len + distance : -distance;
        profile.levels.push([s, s, level, ...rampsOf(length, length)]);
      }
    }
  for (const [e, profile] of profiles) {
    profile.levels = joined(profile.levels, e.len);
    if (!profile.levels.length && !profile.over.length) profiles.delete(e);
  }
  cache.set(map.edgeList, profiles);
  return profiles;
}

export function profileLine(e, profile) {
  const stations = new Set([...e.poly.cum, e.trimA || 0, e.len - (e.trimB || 0)]);
  for (const [a, b, , before = ramp, after = ramp] of profile.levels) {
    for (let s = Math.max(0, a); s < Math.min(e.len, b); s += 24) stations.add(s);
    for (const [start, end] of [
      [a - before, a],
      [b, b + after],
    ]) {
      const lo = Math.max(0, start);
      const hi = Math.min(e.len, end);
      if (lo > hi) continue;
      for (let s = lo; s < hi; s += 4) stations.add(s);
      stations.add(hi);
    }
  }
  for (const [a, b] of [...profile.spans, ...profile.over])
    for (const s of [a, b]) if (s > 0 && s < e.len) stations.add(s);
  return new Poly([...stations].sort((a, b) => a - b).map((s) => e.poly.at(s)));
}

export function junctionHeight(arms, profiles, x, z) {
  if (!arms.some(({ e }) => profiles.has(e))) return 0;
  let nearest = Infinity;
  let height = 0;
  for (const { e } of arms) {
    const q = e.poly.project(x, z);
    if (q.dist < nearest) {
      nearest = q.dist;
      height = heightAt(profiles.get(e), q.s);
    }
  }
  return height;
}

export function groundHeight(map, profiles, x, z) {
  if (!profiles) return 0;
  const g = mapGrids(map);
  let best = null;
  let ground = false;
  for (const i of gridNear(g.segs, x, z, g.hwMax + 6)) {
    const { e, i: k } = g.segs.items[i];
    const a = e.poly.p[k];
    const b = e.poly.p[k + 1];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const L2 = ex * ex + ez * ez || 1;
    const t = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.z) * ez) / L2));
    const gap = Math.hypot(x - a.x - ex * t, z - a.z - ez * t) - e.hw - (e.sw || 0);
    if (gap > 2.5) continue;
    const y = profiles.has(e) ? heightAt(profiles.get(e), e.poly.cum[k] + t * Math.sqrt(L2)) : 0;
    if (Math.abs(y) < 0.5) ground ||= gap > -0.3;
    else if (!best || gap < best.gap) best = { gap, y };
  }
  return best && !ground ? best.y : 0;
}

const TRACK_NEAR = [];
export function trackHeight(M, x, z, dx, dz) {
  const profiles = roadProfiles(M);
  if (!profiles) return 0;
  const { segs } = mapGrids(M);
  let height = 0;
  let nearest = 6;
  for (const i of gridNear(segs, x, z, 16, TRACK_NEAR)) {
    const { e } = segs.items[i];
    const profile = profiles.get(e);
    if (!profile) continue;
    const q = e.poly.project(x, z);
    const a = e.poly.at(q.s);
    if (Math.abs(a.dx * dx + a.dz * dz) < 0.9 || q.dist - e.hw >= nearest) continue;
    nearest = q.dist - e.hw;
    height = Math.max(0, heightAt(profile, q.s));
  }
  return height;
}
