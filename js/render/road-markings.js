import { isAdvisory } from '../core/cycle-lanes.js';
import { clamp } from '../core/util.js';
import { laneDividers, ribbon } from './road-geom.js';

const CROSSING_HALF = 2.2;
const SHORTEST_LINE = 1;
function besideCrossing(edge, from, to) {
  if (edge.zebra == null) return [[from, to]];
  const middle = edge.zebra - edge.trimA;
  return [
    [from, Math.min(to, middle - CROSSING_HALF)],
    [Math.max(from, middle + CROSSING_HALF), to],
  ].filter(([a, b]) => b - a > SHORTEST_LINE);
}

export function paintRoadLines(batch, edge, core) {
  function section(a, b, span = null) {
    if (b - a < 0.01 || span?.lines === 'no') return;
    const paint = (lo, hi, off, w) => {
      for (const [c, d] of besideCrossing(edge, lo, hi))
        ribbon(batch.white, c === 0 && d === core.len ? core : core.slice(c, d), off - w, off + w, 0.02);
    };
    const stripe = (off, type, length = 3) => {
      const w = type === 'B' ? 0.125 : 0.065;
      if (type && type !== '.') return paint(a, b, off, w);
      const step = length * 3;
      for (let d = 1 + Math.floor((a - 1) / step) * step; d < b; d += step) {
        const lo = Math.max(a, d);
        const hi = Math.min(d + length, b, core.len - 0.8);
        if (hi - lo > 0.08) paint(lo, hi, off, w);
      }
    };
    if (!edge.cs && !edge.oneway && (span?.lines || edge.center)) {
      const mid = edge.mid || 0;
      if (span?.lines === 'double') {
        for (const offset of [-0.14, 0.14]) stripe(mid + offset, '|');
      } else stripe(mid, '.', edge.town ? 3 : 4);
    }
    laneDividers(edge, (off, idx, k) => {
      const marks = span?.dividers?.[idx];
      const style = marks?.length === edge.nl[idx] - 1 ? marks[k - 1] : null;
      stripe(off, style === 'B' && !edge.carSlots?.[idx] ? null : style);
    });
  }
  let start = 0;
  for (const span of edge.markings || []) {
    if (!span.lines && !span.dividers?.some(Boolean)) continue;
    const a = clamp(span.start * edge.len - edge.trimA, 0, core.len);
    const b = clamp(span.end * edge.len - edge.trimA, 0, core.len);
    section(start, a);
    section(a, b, span);
    start = b;
  }
  section(start, core.len);
}

export function paintCycleLanes(batch, edge, core) {
  const { hw } = edge;
  const line = hw - edge.bike;
  const mouth = Math.min(18, core.len / 3);
  for (const idx of [0, 1]) {
    const side = idx ? -1 : 1;
    const along = (a, b) => (idx ? core.slice(core.len - b, core.len - a) : core.slice(a, b));
    const strip = (mesh, a, b, inner, outer, y) =>
      ribbon(mesh, along(a, b), Math.min(side * inner, side * outer), Math.max(side * inner, side * outer), y);
    for (const [a, b] of besideCrossing(edge, 0, core.len))
      for (const [c, d, half] of cycleLaneDashes(edge, idx, a, b))
        ribbon(batch.white, core.slice(c, d), side * line - half, side * line + half, 0.02);
    strip(batch.red, core.len - mouth, core.len, line + 0.14, hw - 0.1, 0.012);
    strip(batch.red, 0, 6, line + 0.14, hw - 0.1, 0.012);
  }
}

function cycleLaneDashes(edge, idx, from, to) {
  const lines = [];
  let solid = from;
  for (let s = from; s < to; s += 2) {
    if (!isAdvisory(edge, idx, s + edge.trimA)) continue;
    if (s - solid > 0.01) lines.push([solid, s, 0.12]);
    lines.push([s, Math.min(s + 1, to), 0.06]);
    solid = s + 2;
  }
  if (to - solid > 0.01) lines.push([solid, to, 0.12]);
  return lines;
}

export function paintArrows(edge, draw) {
  if (!edge.markings) return;
  const core = edge.core || edge.lane[0];
  const L = core.len;
  for (const idx of [0, 1]) {
    if (!edge.lane[idx]) continue;
    const count = edge.nl?.[idx] || 1;
    const sg = idx ? -1 : 1;
    const outer = edge.oneway
      ? ((count - 1) * edge.lw) / 2
      : (edge.cs || 0) / 2 + (edge.band || edge.lw || 0) - (edge.lw || 0) / 2;
    const spans = idx ? edge.markings : [...edge.markings].reverse();
    let last = -Infinity;
    for (const span of spans) {
      if (span.lines === 'no') continue;
      const spec = span.arrows[idx];
      if (!spec || spec.length !== count || spec.every((t) => t === '-')) continue;
      const start = clamp(edge.len * span.start - edge.trimA, 0, L);
      const end = clamp(edge.len * span.end - edge.trimA, 0, L);
      const near = idx ? start : L - end;
      const far = idx ? end : L - start;
      for (let d = Math.max(8, near + 5.6, last + 16); d < far - 0.5; d += 22) {
        const s = idx ? d : L - d;
        const mid = s + sg * 2.5;
        if (edge.zebra != null && Math.abs(mid + edge.trimA - edge.zebra) < 6) continue;
        const a = core.at(s);
        const b = core.at(s + sg * 5);
        const p = core.at(mid);
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        if (length < 4.96 || Math.hypot(p.x - (a.x + b.x) / 2, p.z - (a.z + b.z) / 2) > 0.15) continue;
        const dx = (b.x - a.x) / length;
        const dz = (b.z - a.z) / length;
        for (let k = 0; k < count; k++) {
          const kind = spec[k];
          if (kind === '-' || (kind === 'B' && !edge.carSlots?.[idx])) continue;
          const off = outer - k * (edge.lw || 0);
          draw(p.x - 2.5 * dx - dz * off, p.z - 2.5 * dz + dx * off, dx, dz, kind);
        }
        last = d;
      }
    }
  }
}

export function roadGlyph(batch, x, z, dx, dz, kind) {
  const v = (u, w) => batch.v(x + dx * u - dz * w, 0.021, z + dz * u + dx * w);
  function stroke(u, w, a, b, r) {
    const s = r / Math.hypot(a - u, b - w);
    const f = (b - w) * s;
    const g = (u - a) * s;
    batch.quad(v(u + f, w + g), v(u - f, w - g), v(a - f, b - g), v(a + f, b + g));
  }
  const tri = (a, b, c, d, e, f) => batch.idx.push(v(a, b), v(c, d), v(e, f));
  if (kind === 'B') {
    for (const [i, paths] of busLetters.entries())
      for (const path of paths) {
        let prev;
        for (const [w, u] of path) {
          const a = 0.78 + u * 3.44;
          const b = (i - 1) * 0.78 + w * 0.56;
          if (prev) stroke(prev[0], prev[1], a, b, 0.084);
          batch.quad(
            v(a - 0.084, b - 0.084),
            v(a + 0.084, b - 0.084),
            v(a + 0.084, b + 0.084),
            v(a - 0.084, b + 0.084),
          );
          prev = [a, b];
        }
      }
    return;
  }
  const straight = kind.includes('S');
  const bend = straight ? 2.45 : 3.64;
  stroke(0, 0, straight ? 3.56 : /[LR]/.test(kind) ? bend : 2.35, 0, 0.11);
  if (straight) tri(3.43, -0.43, 3.43, 0.43, 5, 0);
  for (const sign of [-1, 1]) {
    if (kind.includes(sign === 1 ? 'R' : 'L')) {
      stroke(bend, -0.11 * sign, bend, 0.79 * sign, 0.135);
      tri(bend - 0.82, 0.68 * sign, bend + 0.82, 0.68 * sign, bend, 1.22 * sign);
    } else if (kind.includes(sign === 1 ? 'r' : 'l')) {
      stroke(2.18, 0, 3.98, 0.74 * sign, 0.11);
      tri(3.89, 0.32 * sign, 3.58, 1.04 * sign, 4.96, 1.18 * sign);
    }
  }
}
const busLetters = [
  [
    [
      [-0.5, 0],
      [-0.5, 1],
      [0.25, 1],
      [0.5, 0.94],
      [0.5, 0.57],
      [0.25, 0.5],
      [-0.5, 0.5],
    ],
    [
      [0.25, 0.5],
      [0.5, 0.43],
      [0.5, 0.06],
      [0.25, 0],
      [-0.5, 0],
    ],
  ],
  [
    [
      [-0.5, 1],
      [-0.5, 0.07],
      [-0.23, 0],
      [0.23, 0],
      [0.5, 0.07],
      [0.5, 1],
    ],
  ],
  [
    [
      [0.5, 0.9],
      [0.5, 0.94],
      [0.22, 1],
      [-0.22, 1],
      [-0.5, 0.94],
      [-0.5, 0.58],
      [-0.24, 0.52],
      [0.24, 0.48],
      [0.5, 0.42],
      [0.5, 0.06],
      [0.23, 0],
      [-0.23, 0],
      [-0.5, 0.06],
      [-0.5, 0.1],
    ],
  ],
];

export function paintJunction(batch, e, core) {
  const edge = e.hw - (e.oneway ? 0 : e.bike || 0);
  for (const idx of e.oneway ? [0] : [0, 1]) {
    const n = idx ? e.na : e.nb;
    const stop = n.type === 'light' || n.stop.includes(e.id);
    const giveWay = n.type === 'roundabout' || (n.type === 'prio' && !n.quiet && !n.prio.includes(e.id));
    if (!stop && !giveWay) continue;
    const start = e.oneway ? -edge : (e.mid || 0) * (idx ? -1 : 1) + ((e.tl?.[idx] ? -1 : 1) * e.cs) / 2;
    const lo = start + 0.12;
    const hi = edge - 0.12;
    if (hi <= lo || core.len < 1) continue;
    const bar = idx ? core.slice(0.25, 0.75) : core.slice(core.len - 0.75, core.len - 0.25);
    const stripe = (a, b) => ribbon(batch.white, bar, idx ? -b : a, idx ? -a : b, 0.022);
    if (stop) stripe(lo, hi);
    else {
      const n = Math.max(1, Math.round((hi - lo) / 0.8));
      const step = (hi - lo) / n;
      for (let k = 0; k < n; k++) stripe(lo + (k + 0.16) * step, lo + (k + 0.84) * step);
    }
  }
}
