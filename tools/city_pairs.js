import { boxOf, overlap } from '../js/render/river.js';

const PAIR = { step: 4, touch: 1.5, least: 8, apart: 3.8, against: -0.7, reach: 8, taper: 6, most: 3 };
const MOTORWAY = { lane: 3.75, median: 0.8, reach: 25, taper: 60, most: 1.5 };

const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const forward = (e) => (e.ow < 0 ? e.pts.toReversed() : e.pts);

function samples(pts) {
  const out = [];
  let s = 0;
  for (let k = 1; k < pts.length; k++) {
    const [a, b] = [pts[k - 1], pts[k]];
    const len = gap(a, b);
    if (!len) continue;
    const d = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
    const n = Math.max(1, Math.ceil(len / PAIR.step));
    for (let i = out.length ? 1 : 0; i <= n; i++)
      out.push({ x: a.x + (d.x * len * i) / n, z: a.z + (d.z * len * i) / n, d, s: s + (len * i) / n });
    s += len;
  }
  return { list: out, len: s };
}

function toTheRight(p, others, reach) {
  let best = null;
  for (const { line, room } of others)
    for (let k = 1; k < line.length; k++) {
      const [a, b] = [line[k - 1], line[k]];
      const len = gap(a, b);
      if (!len) continue;
      const d = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
      if (d.x * p.d.x + d.z * p.d.z > PAIR.against) continue;
      const t = Math.max(0, Math.min(len, (p.x - a.x) * d.x + (p.z - a.z) * d.z));
      const q = { x: a.x + d.x * t, z: a.z + d.z * t };
      const away = gap(p, q);
      if (away < reach && (!best || away < best.away)) best = { away, q, room };
    }
  if (!best) return null;
  const right = -p.d.z * (p.x - best.q.x) + p.d.x * (p.z - best.q.z);
  return { right, missing: best.room - right };
}

const shiftOf = (beside) => (beside ? Math.min(PAIR.most, Math.max(0, beside.missing / 2)) : 0);
const moved = (p, by) => ({ x: p.x - p.d.z * by, z: p.z + p.d.x * by });

const isMotorway = (e) => e.kind === 'motorway';

export function spreadPairs(net, lanesLeft = (_e) => 1) {
  const byName = new Map();
  for (const e of net.edges) {
    const key = isMotorway(e) ? isMotorway : e.name;
    if (e.ow && key && !e.fixA && !e.fixB && e.a !== e.b) (byName.get(key) || byName.set(key, []).get(key)).push(e);
  }
  const roomFor = (e, o) =>
    isMotorway(e) ? (lanesLeft(e) + lanesLeft(o)) * MOTORWAY.lane + MOTORWAY.median : PAIR.apart;
  const tooClose = (e, beside) => beside && (isMotorway(e) ? beside.missing > 0 : beside.right < PAIR.touch);
  const crosses = (e, besides) => isMotorway(e) && besides.some((beside) => beside?.missing > 2 * MOTORWAY.most);
  const arms = net.incidence();
  const wanted = new Map();
  for (const list of byName.values()) {
    if (list.length < 2) continue;
    const lines = new Map(list.map((e) => [e, forward(e)]));
    const boxes = new Map(list.map((e) => [e, boxOf(e.pts.map(({ x, z }) => [x, z]))]));
    const checked = list.map((e) => {
      const { list: points, len } = samples(lines.get(e));
      const { reach } = isMotorway(e) ? MOTORWAY : PAIR;
      const others = list
        .filter((o) => o !== e && overlap(boxes.get(e), boxes.get(o), reach))
        .map((o) => ({ line: lines.get(o), room: roomFor(e, o) }));
      const besides = points.map((p) => toTheRight(p, others, reach));
      const close = besides.filter((beside) => tooClose(e, beside)).length * PAIR.step;
      return { e, points, len, besides, close };
    });
    for (const { e, points, len, besides, close } of checked)
      if (close >= PAIR.least && !crosses(e, besides)) wanted.set(e, { points, len, besides });
  }
  const joined = (id) => {
    const list = arms.get(id).filter((e) => e.kind !== 'ramp');
    return list.length === 2 && list.every((e) => wanted.has(e)) && !net.nodes.get(id).sig;
  };
  const nodes = new Map();
  for (const [e, { points, len, besides }] of wanted) {
    const { taper } = isMotorway(e) ? MOTORWAY : PAIR;
    const [from, to] = e.ow < 0 ? [e.b, e.a] : [e.a, e.b];
    const [open, close] = [joined(from), joined(to)];
    const made = points.map((p, i) => {
      const ease = Math.min(1, open ? 1 : p.s / taper, close ? 1 : (len - p.s) / taper);
      return moved(p, shiftOf(besides[i]) * ease);
    });
    for (const [id, free, at] of [
      [from, open, 0],
      [to, close, made.length - 1],
    ]) {
      if (!free) made[at] = { x: points[at].x, z: points[at].z };
      else if (nodes.has(id)) made[at] = nodes.get(id);
      else nodes.set(id, made[at]);
    }
    e.pts = e.ow < 0 ? made.reverse() : made;
  }
  for (const [id, { x, z }] of nodes) {
    Object.assign(net.nodes.get(id), { x, z });
    for (const e of arms.get(id)) if (!wanted.has(e)) e.pts[e.a === id ? 0 : e.pts.length - 1] = { x, z };
  }
  return wanted.size;
}
