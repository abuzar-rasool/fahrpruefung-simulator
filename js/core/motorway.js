import { clamp } from './util.js';

export const VERGE = 3;
const CLOSE = {
  from: 0,
  to: Infinity,
  rows: [
    [0.4, 1],
    [0.4, 1],
  ],
};
const EASE = 60;
const STEP = 10;
const REACH = 30;
const FACING = -0.9;

const lanesOf = (e) => (e.nl ? e.nl[0] : 1);
export const motorwaysOf = (edges) => edges.filter((e) => e.kind === 'motorway' && e.oneway);

export function alignMotorways(edges, lanesLeft) {
  const roads = motorwaysOf(edges);
  const own = new Map(roads.map((e) => [e, e.lw * (lanesLeft.get(e) ?? lanesOf(e) / 2)]));
  const meeting = new Map();
  for (const e of roads)
    for (const [id, side] of [
      [e.a, 'out'],
      [e.b, 'in'],
    ]) {
      if (!meeting.has(id)) meeting.set(id, { in: [], out: [] });
      meeting.get(id)[side].push(own.get(e));
    }
  const leftAt = (id, e) => {
    const { in: before, out: after } = meeting.get(id);
    return before.length === 1 && after.length === 1 ? (before[0] + after[0]) / 2 : own.get(e);
  };
  for (const e of roads) e.leftEdge = [leftAt(e.a, e), own.get(e), leftAt(e.b, e)];
}

const eased = (w) => (w > 0 ? w * w * (3 - 2 * w) : 0);

export function middleOfLanes(line, e) {
  if (!e.leftEdge) return line;
  const [start, own, end] = e.leftEdge;
  const middle = (e.lw * lanesOf(e)) / 2;
  if ([start, own, end].every((left) => left === middle)) return line;
  const reach = Math.min(EASE, line.len / 2);
  const left = (s) => own + (start - own) * eased(1 - s / reach) + (end - own) * eased(1 - (line.len - s) / reach);
  return (start === end && start === own ? line : line.dense(STEP)).offset((s) => middle - left(s));
}

const near = (a, b) => a[0] < b[1] && b[0] < a[1] && a[2] < b[3] && b[2] < a[3];

export function oncoming(e, roads) {
  const others = roads.filter((o) => o !== e && near(e.bb, o.bb)).map((o) => ({ o, boxes: o.poly.boxes() }));
  return (s) => {
    const q = e.poly.at(s);
    let best = null;
    for (const { o, boxes } of others) {
      const at = o.poly.project(q.x, q.z, boxes, best?.apart ?? REACH);
      if (at.d >= 0 || at.dist * at.dist - at.d * at.d > 1 || at.dist >= (best?.apart ?? REACH)) continue;
      const w = o.poly.at(at.s);
      if (w.dx * q.dx + w.dz * q.dz < FACING) best = { o, s: at.s, apart: at.dist };
    }
    return best && { ...best, gap: best.apart - e.hw - best.o.hw };
  };
}

const meetsStreet = (node) => node.arms.some(({ e }) => !e.leftEdge && e.kind !== 'ramp');

function onBranch(e, s, room) {
  const { x, z, dx, dz } = e.poly.at(s);
  const off = e.hw + room;
  return [e.na, e.nb]
    .flatMap((node) => node.arms.map((arm) => arm.e))
    .some((o) => o !== e && o.leftEdge && o.poly.project(x + dz * off, z - dx * off).dist < o.hw);
}

export function placeBarriers(edges) {
  const roads = motorwaysOf(edges);
  for (const e of roads) {
    const beside = oncoming(e, roads);
    const parts = Math.max(1, Math.ceil(e.len / STEP));
    const others = Array.from({ length: parts + 1 }, (_, k) => beside((e.len * k) / parts));
    const drawsBeside = (o, k) => o.id < e.id && [k - 1, k + 1].every((i) => !others[i] || others[i].o === o);
    let last = null;
    const rows = others.map((other, k) => {
      if (!other || other.gap < 0) return last && [last[0], 1];
      const shared = other.gap < 2 * VERGE;
      const room = shared ? Math.round(other.gap * 50) / 100 : VERGE;
      last = [room, (shared && drawsBeside(other.o, k)) || onBranch(e, (e.len * k) / parts, room) ? 0 : 1];
      return last;
    });
    const first = rows.find(Boolean) || [VERGE];
    e.barrier = {
      from: meetsStreet(e.na) ? e.trimA : 0,
      to: meetsStreet(e.nb) ? e.len - e.trimB : e.len,
      rows: rows.map((row) => row || [first[0], 1]),
    };
  }
}

export function barrierAt({ barrier = CLOSE, len }, s) {
  const { from, to, rows } = barrier;
  const t = clamp(s / len, 0, 1) * (rows.length - 1);
  const k = Math.min(Math.floor(t), rows.length - 2);
  const [[room, one], [next, two]] = [rows[k], rows[k + 1]];
  const ended = s < from || s > to;
  return { room: room + (next - room) * (t - k), stands: !ended && !!(one || two), ended };
}
