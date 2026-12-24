import { MAP } from './map.js';
import { hyp } from './util.js';

const RING = { edges: 8, shortest: 40, longest: 125, round: 0.9, spread: 1.4, sample: 1 };
const KNOWN = new WeakMap();

function loopFrom(first) {
  const walk = (e, path, metres) => {
    if (path.length > RING.edges || metres > RING.longest) return null;
    for (const c of e.nb.connMap?.[e.id] || []) {
      if (c.bike || !c.out.oneway) continue;
      if (c.out === first && path.length > 2) return path;
      if (path.includes(c.out)) continue;
      const loop = walk(c.out, [...path, c.out], metres + c.out.len);
      if (loop) return loop;
    }
    return null;
  };
  return first.len > RING.longest ? null : walk(first, [first], first.len);
}

function circular(loop) {
  const points = loop.flatMap((e) =>
    Array.from({ length: Math.ceil(e.len / RING.sample) }, (_, k) => e.poly.at(k * RING.sample)),
  );
  const metres = loop.reduce((sum, e) => sum + e.len, 0);
  const x = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const z = points.reduce((sum, p) => sum + p.z, 0) / points.length;
  let twice = 0;
  let near = Infinity;
  let far = 0;
  points.forEach((p, k) => {
    const q = points[(k + 1) % points.length];
    twice += p.x * q.z - q.x * p.z;
    const r = hyp(p.x - x, p.z - z);
    near = Math.min(near, r);
    far = Math.max(far, r);
  });
  const leftHanded = twice < 0;
  const roundness = (2 * Math.PI * Math.abs(twice)) / metres ** 2;
  return leftHanded && metres >= RING.shortest && roundness >= RING.round && far <= near * RING.spread;
}

export function ringsOf(M) {
  if (M.world) return M.world.rings;
  const known = KNOWN.get(M.edges);
  if (known) return known;
  const marked = M.edgeList.filter((e) => e.ring);
  const found = new Set(marked);
  if (!marked.length && M.info.city)
    for (const e of M.edgeList) {
      if (!e.oneway || found.has(e) || /motorway|ramp/.test(e.kind)) continue;
      const loop = loopFrom(e);
      const joined = loop?.every((q) => q.nb.type === 'prio' || q.nb.type === 'pass');
      if (joined && circular(loop)) for (const q of loop) found.add(q);
    }
  KNOWN.set(M.edges, found);
  return found;
}

export function giveRingsTheWay(M) {
  const rings = ringsOf(M);
  if (!rings.size) return;
  const first = new Set();
  for (const n of M.nodeList) {
    if (n.type !== 'prio') continue;
    const round = n.arms.filter((a) => rings.has(a.e)).map((a) => a.e);
    if (round.length !== 2) continue;
    n.prio = round.map((e) => e.id);
    n.stop = n.stop.filter((id) => !n.prio.includes(id));
    n.bend = undefined;
    for (const e of round) {
      first.add(n.id + e.id);
      e.realAt = e.realAt?.filter((id) => id !== n.id);
    }
  }
  for (const m of M.edgeList.flatMap((e) => e.msigns || []))
    if (['yield', 'stop'].includes(m.code) && first.has(m.node + m.arm)) Object.assign(m, { ok: false, draw: false });
}

export const onRing = (e) => !!e && ringsOf(MAP).has(e);

export function ringPart(c) {
  if (!c) return null;
  const from = onRing(c.in);
  const to = onRing(c.out);
  if (from) return to ? 'round' : 'leave';
  return to ? 'enter' : null;
}

export function signalSide(c) {
  if (!c || c.node.type === 'pass' || c.node.type === 'roundabout') return 0;
  const part = ringPart(c);
  if (part) return part === 'leave' ? 1 : 0;
  return c.turn === 'left' ? -1 : c.turn === 'right' ? 1 : 0;
}

export function ringExit(steps, inE) {
  let count = 0;
  let from = inE;
  for (const st of steps) {
    const n = MAP.nodes[st.node];
    const out = MAP.edges[st.out];
    if (!n || !out) return 0;
    const leaving = onRing(from) && !onRing(out);
    const passed = onRing(from) && (n.connMap[from.id] || []).some((c) => !c.bike && !onRing(c.out) && !c.out.private);
    if (leaving || passed) count++;
    if (leaving) return count;
    if (!onRing(out)) return 0;
    from = out;
  }
  return 0;
}
