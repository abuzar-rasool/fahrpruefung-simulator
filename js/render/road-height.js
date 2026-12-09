import { LEVEL, heightAt } from '../core/levels.js';
import { Poly } from '../core/util.js';

const ramp = LEVEL.height / LEVEL.grade;
const cache = new WeakMap();

export function roadProfiles(map) {
  if (!map.info?.city) return null;
  if (cache.has(map.edgeList)) return cache.get(map.edgeList);
  const profiles = new Map();
  const ends = new Map();
  const queue = [];
  function approach(node, level, distance) {
    if (distance >= ramp) return;
    if (!ends.has(node)) ends.set(node, new Map());
    const seen = ends.get(node);
    if (distance >= (seen.get(level) ?? Infinity)) return;
    seen.set(level, distance);
    queue.push([node, level, distance]);
  }
  for (const e of map.edgeList) {
    if (!e.levels) continue;
    profiles.set(e, { levels: [...e.levels] });
    for (const [a, b, level] of e.levels) {
      approach(e.na, level, a);
      approach(e.nb, level, e.len - b);
    }
  }
  for (const [node, level, d] of queue) {
    if (ends.get(node).get(level) !== d) continue;
    for (const { e, end } of node.arms) approach(end ? e.na : e.nb, level, d + e.len);
  }
  for (const [node, distances] of ends)
    for (const { e, end } of node.arms) {
      if (!profiles.has(e)) profiles.set(e, { levels: [] });
      for (const [level, d] of distances) {
        const s = end ? e.len + d : -d;
        profiles.get(e).levels.push([s, s, level]);
      }
    }
  cache.set(map.edgeList, profiles);
  return profiles;
}

export function profileLine(e, profile) {
  const stations = new Set([...e.poly.cum, e.trimA || 0, e.len - (e.trimB || 0)]);
  for (const [a, b] of profile.levels) {
    for (let s = Math.max(0, a); s < Math.min(e.len, b); s += 24) stations.add(s);
    for (const [start, end] of [
      [a - ramp, a],
      [b, b + ramp],
    ]) {
      const lo = Math.max(0, start);
      const hi = Math.min(e.len, end);
      if (lo > hi) continue;
      for (let s = lo; s < hi; s += 4) stations.add(s);
      stations.add(hi);
    }
  }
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
