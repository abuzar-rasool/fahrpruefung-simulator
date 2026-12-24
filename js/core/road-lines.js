import { clamp } from './util.js';

export const HALF = { thin: 0.06, motorway: 0.075, broad: 0.125 };
const DOUBLE = 0.12;
const TOWN = { dash: [3, 6], close: [3, 3], warn: [3, 1.5], warnFor: 18, solidFor: 20 };
const COUNTRY = { dash: [4, 8], close: [4, 4], warn: [4, 2], warnFor: 72, solidFor: 40 };
const MOTORWAY = { ...COUNTRY, dash: [6, 12], close: [6, 6] };
const BEND = { radius: 350, window: 60, step: 5, apart: 60 };
const NARROW = 16;
const SHORT = 0.3;
const BAR = 0.5;
const ROOM = { change: 31, lane: 28, share: 1 / 3, most: 30, least: 8 };
const LINK = 25;
const POCKET = { solid: 20, end: 0.8 };
const CAR_HALF = 1;

const isMotorway = (e) => e.kind === 'motorway';
export const sizesOf = (e) => (e.town ? TOWN : isMotorway(e) ? MOTORWAY : COUNTRY);
const stopsAt = (e, n) => n.type === 'light' || !!n.stop?.includes(e.id);

function piecesBefore(e, idx) {
  const out = [{ e, idx }];
  let n = idx ? e.nb : e.na;
  let last = e;
  while (n?.type === 'pass' && out.length < 20) {
    const arm = n.arms.find((a) => a.e !== last);
    if (!arm?.canIn || out.some((q) => q.e === arm.e)) break;
    last = arm.e;
    out.push({ e: last, idx: arm.inIdx });
    n = arm.end === 0 ? last.nb : last.na;
  }
  return out;
}

const metres = (way) => way.reduce((sum, { e }) => sum + e.core.len, 0);

function solidLane(e, idx) {
  const room = e.core.len - ROOM.change - ROOM.lane * ((e.nl?.[idx] || 1) - 2);
  const run = Math.min(sizesOf(e).solidFor, e.core.len * ROOM.share, ROOM.most, room);
  return run < ROOM.least ? 0 : run;
}

const known = new WeakMap();

export function markSolids(edges) {
  for (const e of edges) {
    e.solids = undefined;
    e.gaps = undefined;
    known.delete(e);
  }
  for (const e of edges)
    for (const idx of e.oneway ? [0] : [0, 1]) {
      if (!stopsAt(e, idx ? e.na : e.nb)) continue;
      const way = piecesBefore(e, idx);
      let centre = Math.min(sizesOf(e).solidFor, metres(way) / 3);
      for (const q of way) {
        if (centre <= 0) break;
        const own = q.e === e;
        (q.e.solids ??= [null, null])[q.idx] = { centre, lane: own ? solidLane(e, idx) : 0, bar: own };
        centre -= q.e.core.len;
      }
    }
}

export function dividerOffset(e, idx, k) {
  const outer = e.oneway ? (e.lw * e.nl[0]) / 2 : e.cs / 2 + e.band;
  return (idx ? -1 : 1) * (outer - k * e.lw);
}

function centreStyle(e) {
  const both = e.nl || [1, 1];
  if (Math.min(...both) > 1) return 'double';
  return Math.max(...both) > 1 ? 'solid' : 'dash';
}

function join(spans, gap) {
  const out = [];
  for (const [a, b] of [...spans].sort((p, q) => p[0] - q[0])) {
    const last = out.at(-1);
    if (last && a - last[1] < gap) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

const without = (spans, from, to) =>
  spans.flatMap(([a, b]) =>
    [
      [a, Math.min(b, from)],
      [Math.max(a, to), b],
    ].filter(([c, d]) => d > c),
  );

function bends(e, core) {
  const spans = [];
  if (e.town || core.len < BEND.window) return spans;
  const half = BEND.window / 2;
  for (let s = half; s <= core.len - half; s += BEND.step)
    if (Math.abs(core.turn(s - half, s + half)) > BEND.window / BEND.radius) spans.push([s - half, s + half]);
  return join(spans, BEND.apart);
}

function beforeStops(e, L, what, ways) {
  const spans = [];
  for (const idx of ways) {
    const metres = Math.min(L, e.solids?.[idx]?.[what] || 0);
    if (metres > 0) spans.push(idx ? [0, metres] : [L - metres, L]);
  }
  return spans;
}

const openAtNarrow = (e, spans) =>
  e.narrow && !e.narrow.live ? without(spans, e.narrow.s0 - e.trimA - NARROW, e.narrow.s1 - e.trimA + NARROW) : spans;

function pieces(from, to, solid, warn) {
  const inside = (spans, s) => spans.some(([a, b]) => s > a && s < b);
  const cuts = [from, to, ...[...solid, ...warn].flat().filter((s) => s > from && s < to)].sort((a, b) => a - b);
  const out = [];
  for (let i = 1; i < cuts.length; i++) {
    const [a, b] = [cuts[i - 1], cuts[i]];
    if (b - a < 0.01) continue;
    const middle = (a + b) / 2;
    const style = inside(solid, middle) ? 'solid' : inside(warn, middle) ? 'warn' : 'dash';
    if (out.at(-1)?.style === style) out.at(-1).to = b;
    else out.push({ from: a, to: b, style });
  }
  return out;
}

function sections(e, L) {
  const out = [];
  const low = e.solids?.[1]?.bar ? BAR : 0;
  const high = e.solids?.[0]?.bar ? L - BAR : L;
  let start = low;
  const add = (from, to, span) => to - from >= 0.01 && out.push({ from, to, span });
  for (const span of e.markings || []) {
    if (!span.lines && !span.dividers?.some(Boolean)) continue;
    const a = clamp(span.start * e.len - e.trimA, low, high);
    const b = clamp(span.end * e.len - e.trimA, low, high);
    add(start, a, null);
    add(a, b, span);
    start = b;
  }
  add(start, high, null);
  return out.filter(({ span }) => span?.lines !== 'no');
}

function withGaps(e, lines) {
  if (!e.gaps) return lines;
  const { dash } = sizesOf(e);
  return lines.flatMap((line) => {
    const gaps = line.dash ? [] : e.gaps.filter(({ off }) => isAt(line, off));
    const left = gaps.reduce((spans, { from, to }) => without(spans, from, to), [[line.from, line.to]]);
    const open = gaps.map(({ from, to }) => [Math.max(from, line.from), Math.min(to, line.to)]);
    return [
      ...left.filter(([from, to]) => to - from > SHORT).map(([from, to]) => ({ ...line, from, to })),
      ...join(open, 0)
        .filter(([from, to]) => to > from)
        .map(([from, to]) => ({ ...line, from, to, dash })),
    ];
  });
}

export function roadLines(e, core = e.core) {
  const { dash, warn, warnFor } = sizesOf(e);
  const lines = [];
  if (e.pairLink && core.len < LINK) return lines;
  const solidCentre = openAtNarrow(
    e,
    join([...bends(e, core), ...beforeStops(e, core.len, 'centre', [0, 1])], BEND.apart / 2),
  );
  const warnCentre = solidCentre.map(([a, b]) => [a - warnFor, b + warnFor]);
  const ownStops = [0, 1].map((idx) => beforeStops(e, core.len, 'lane', [idx]));
  const rhythm = { dash, warn, solid: null };
  const put = (kind, off, from, to, style, half = isMotorway(e) ? HALF.motorway : HALF.thin) =>
    lines.push({ kind, off, from, to, half, dash: rhythm[style] });
  for (const { from, to, span } of sections(e, core.len)) {
    if (!e.cs && !e.oneway && (span?.lines || e.center)) {
      const off = e.mid || 0;
      const style = span?.lines === 'double' ? 'double' : centreStyle(e);
      if (style === 'double') for (const side of [-DOUBLE, DOUBLE]) put('centre', off + side, from, to, 'solid');
      else if (style === 'solid') put('centre', off, from, to, 'solid');
      else for (const p of pieces(from, to, solidCentre, warnCentre)) put('centre', off, p.from, p.to, p.style);
    }
    if (!e.nl) continue;
    for (const idx of e.oneway ? [0] : [0, 1])
      for (let k = 1; k < e.nl[idx]; k++) {
        const marks = span?.dividers?.[idx];
        const mark = marks?.length === e.nl[idx] - 1 ? marks[k - 1] : null;
        const off = dividerOffset(e, idx, k);
        if (mark === 'B' && e.carSlots?.[idx]) put('bus', off, from, to, 'solid', HALF.broad);
        else if (mark === '|') put('lane', off, from, to, 'solid');
        else for (const p of pieces(from, to, ownStops[idx], [])) put('lane', off, p.from, p.to, p.style);
      }
  }
  return withGaps(e, lines);
}

const isAt = (line, off) => Math.abs(line.off - off) < 0.01;
const isLaneLine = ({ kind }) => kind === 'lane' || kind === 'bus';

export function pocketLine(e, idx) {
  const tl = e.cs && e.tl?.[idx];
  if (!tl) return null;
  const metres = Math.min(POCKET.solid, tl.len);
  const [from, to] = idx ? [POCKET.end, metres] : [e.core.len - metres, e.core.len - POCKET.end];
  return { kind: 'pocket', off: ((idx ? -1 : 1) * e.cs) / 2, from, to, half: HALF.thin, dash: null };
}

function wholeLines(lines) {
  const out = [];
  for (const line of [...lines].sort((p, q) => p.from - q.from)) {
    const before = out.find((q) => q.kind === line.kind && isAt(q, line.off) && line.from - q.to < 0.01);
    if (before) before.to = Math.max(before.to, line.to);
    else out.push({ ...line });
  }
  return out;
}

function solidsOf(e) {
  if (!known.has(e)) known.set(e, { lines: wholeLines(roadLines(e).filter(({ dash }) => !dash)), before: new Map() });
  return known.get(e);
}

export function solidLines(e) {
  const { lines } = solidsOf(e);
  return e.cs ? [...lines, ...[0, 1].map((idx) => pocketLine(e, idx)).filter(Boolean)] : lines;
}

export function solidBefore(e, idx, k) {
  const { lines, before } = solidsOf(e);
  const key = `${idx}/${k}`;
  if (!before.has(key)) {
    const own = lines.filter((line) => isLaneLine(line) && isAt(line, dividerOffset(e, idx, k)));
    const L = e.core.len;
    before.set(
      key,
      own.map(({ from, to }) => (idx ? { far: to, near: from } : { far: L - from, near: L - to })),
    );
  }
  return before.get(key);
}

function gapsFor(e, way) {
  const at = way.p.map(({ x, z }) => e.core.project(x, z));
  const gaps = [];
  for (const { off, from, to } of solidLines(e).filter(isLaneLine))
    for (let i = 1; i < at.length; i++) {
      const [a, b] = [at[i - 1], at[i]];
      if (a.d < off === b.d < off || Math.max(a.s, b.s) < from || Math.min(a.s, b.s) > to) continue;
      const near = (q) => q && Math.abs(q.d - off) < CAR_HALF;
      let [first, last] = [i - 1, i];
      while (near(at[first - 1])) first--;
      while (near(at[last + 1])) last++;
      gaps.push({ off, from: Math.min(at[first].s, at[last].s), to: Math.max(at[first].s, at[last].s) });
    }
  return gaps;
}

export function openForWays(edges) {
  for (const e of edges) {
    if (!e.lanes || !solidLines(e).some(isLaneLine)) continue;
    const leads = [e.nb, e.na].flatMap((n) => n.armOf[e.id]?.leads || []);
    const gaps = [...e.lanes.flat(), ...leads].filter(Boolean).flatMap((way) => gapsFor(e, way));
    if (!gaps.length) continue;
    e.gaps = gaps;
    known.delete(e);
  }
}

export function strokes({ from, to, dash }, L) {
  if (!dash) return [[from, to]];
  const [on, gap] = dash;
  const step = on + gap;
  const out = [];
  for (let s = 1 + Math.floor((from - 1) / step) * step; s < to; s += step) {
    const a = Math.max(from, s);
    const b = Math.min(s + on, to, L - 0.8);
    if (b - a > SHORT) out.push([a, b]);
  }
  return out;
}
