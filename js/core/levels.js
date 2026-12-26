import { gridAddSegment, gridNear, makeGrid } from './grid.js';
import { clamp, hyp } from './util.js';

export const LEVEL = { height: 6.5, grade: 0.05, round: 0.25, match: 4, along: 0.95, step: 2, shortest: 6 };
export const UNDERPASS = { grade: 0.1, round: 0.1, low: 0.3 };

const familyOf = (c) => (c === 'motorway' ? 'motorway' : c === 'motorway_link' ? 'ramp' : 'street');
const edgeFamily = (e) => (e.kind === 'motorway' || e.kind === 'ramp' ? e.kind : 'street');

function wayLevel(w) {
  if (w.tunnel === 'building_passage') return 0;
  if (w.layer) return w.layer;
  if (w.bridge) return 1;
  if (w.tunnel) return -1;
  return 0;
}

function levelSegments(ways) {
  const g = makeGrid();
  for (const w of ways || []) {
    const level = wayLevel(w);
    if (!level) continue;
    for (let k = 0; k + 3 < w.p.length; k += 2) {
      const a = { x: w.p[k], z: w.p[k + 1] };
      const b = { x: w.p[k + 2], z: w.p[k + 3] };
      gridAddSegment(g, { a, b, level, family: familyOf(w.c), on: w.on }, a, b, LEVEL.match);
    }
  }
  return g;
}

function levelHere(g, q, near, reach, e) {
  const family = edgeFamily(e);
  const edge = +e.id.slice(1);
  let best = null;
  for (const i of gridNear(g, q.x, q.z, reach, near)) {
    const { a, b, level, on } = g.items[i];
    if (g.items[i].family !== family || (on && !on.includes(edge))) continue;
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const L = hyp(ex, ez) || 1;
    if (Math.abs((ex * q.dx + ez * q.dz) / L) < LEVEL.along) continue;
    const t = clamp(((q.x - a.x) * ex + (q.z - a.z) * ez) / (L * L), 0, 1);
    const d = hyp(q.x - a.x - ex * t, q.z - a.z - ez * t);
    if (d <= reach && (!best || d < best.d)) best = { d, level };
  }
  return best ? best.level : 0;
}

export function levelProfiles(edges, ways) {
  const g = levelSegments(ways);
  if (!g.items.length) return;
  const near = [];
  for (const e of edges) {
    const runs = [];
    const reach = hyp(LEVEL.match, e.leftEdge ? e.hw - e.leftEdge[1] : 0);
    for (let s = 0; s <= e.poly.len; s += LEVEL.step) {
      const level = levelHere(g, e.poly.at(s), near, reach, e);
      const last = runs[runs.length - 1];
      if (last && last[2] === level) last[1] = s;
      else runs.push([s, s, level]);
    }
    const kept = runs.filter(([a, b, level]) => level && b - a >= LEVEL.shortest);
    if (kept.length) e.levels = kept.map(([a, b, level]) => [a, Math.min(e.poly.len, b), level]);
  }
}

export function levelAt(e, s) {
  for (const [a, b, level] of (e && e.levels) || []) if (s >= a && s <= b) return level;
  return 0;
}

export function rampShape(w, t = LEVEL.round) {
  if (w <= 0) return 0;
  if (w >= 1) return 1;
  if (w < t) return (w * w) / (2 * t * (1 - t));
  if (w > 1 - t) return 1 - ((1 - w) * (1 - w)) / (2 * t * (1 - t));
  return (w - t / 2) / (1 - t);
}

export function heightAt(e, s) {
  let h = 0;
  const usual = LEVEL.height / LEVEL.grade;
  for (const [a, b, level, before = usual, after = usual] of (e && e.levels) || []) {
    const out = s < a ? a - s : s > b ? s - b : 0;
    const ramp = s < a ? before : after;
    const k = rampShape(1 - out / ramp, ramp < usual ? UNDERPASS.round : LEVEL.round) * level * LEVEL.height;
    if (Math.abs(k) > Math.abs(h)) h = k;
  }
  return h;
}
export function laneLevel(e, idx, s) {
  if (!e || !e.levels) return 0;
  return levelAt(e, idx === 0 ? e.trimA + s : e.len - e.trimB - s);
}
