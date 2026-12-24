const PAIR = { step: 4, touch: 1.5, least: 8, apart: 3.8, against: -0.7, reach: 8, taper: 6, most: 3 };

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

function toTheRight(p, lines) {
  let best = null;
  for (const line of lines)
    for (let k = 1; k < line.length; k++) {
      const [a, b] = [line[k - 1], line[k]];
      const len = gap(a, b);
      if (!len) continue;
      const d = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
      if (d.x * p.d.x + d.z * p.d.z > PAIR.against) continue;
      const t = Math.max(0, Math.min(len, (p.x - a.x) * d.x + (p.z - a.z) * d.z));
      const q = { x: a.x + d.x * t, z: a.z + d.z * t };
      const away = gap(p, q);
      if (away < PAIR.reach && (!best || away < best.away)) best = { away, q };
    }
  return best && -p.d.z * (p.x - best.q.x) + p.d.x * (p.z - best.q.z);
}

const shiftOf = (right) => (right == null ? 0 : Math.min(PAIR.most, Math.max(0, (PAIR.apart - right) / 2)));
const moved = (p, by) => ({ x: p.x - p.d.z * by, z: p.z + p.d.x * by });

export function spreadPairs(net) {
  const byName = new Map();
  for (const e of net.edges)
    if (e.ow && e.name && !e.fixA && !e.fixB && e.a !== e.b)
      (byName.get(e.name) || byName.set(e.name, []).get(e.name)).push(e);
  const arms = net.incidence();
  const wanted = new Map();
  for (const list of byName.values()) {
    if (list.length < 2) continue;
    const lines = new Map(list.map((e) => [e, forward(e)]));
    const checked = list.map((e) => {
      const { list: points, len } = samples(lines.get(e));
      const others = list.filter((o) => o !== e).map((o) => lines.get(o));
      const right = points.map((p) => toTheRight(p, others));
      const close = right.filter((r) => r != null && r < PAIR.touch).length * PAIR.step;
      return { e, points, len, right, close };
    });
    for (const { e, points, len, right, close } of checked)
      if (close >= PAIR.least) wanted.set(e, { points, len, right });
  }
  const joined = (id) => {
    const list = arms.get(id);
    return list.length === 2 && list.every((e) => wanted.has(e)) && !net.nodes.get(id).sig;
  };
  const nodes = new Map();
  for (const [e, { points, len, right }] of wanted) {
    const [from, to] = e.ow < 0 ? [e.b, e.a] : [e.a, e.b];
    const [open, close] = [joined(from), joined(to)];
    const made = points.map((p, i) => {
      const ease = Math.min(1, open ? 1 : p.s / PAIR.taper, close ? 1 : (len - p.s) / PAIR.taper);
      return moved(p, shiftOf(right[i]) * ease);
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
  for (const [id, p] of nodes) Object.assign(net.nodes.get(id), p);
  return wanted.size;
}
