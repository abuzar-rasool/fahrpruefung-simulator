import { Poly, bezC, hyp } from './util.js';
import { armKerb } from './kerbs.js';
import { HALF, dividerOffset, roadLines, sizesOf } from './road-lines.js';
import { signalCrossings } from './signal-crossings.js';

const TWIST = 0.42;
const AXIS = -0.87;
const BESIDE = 1.2;
const CLEAR = 0.5;
const LEAST = 2;
const HAIR = 0.02;

const outward = (a, off) => (a.end === 0 ? off : -off);
const mouthAt = (a, off) => armKerb(a, outward(a, off), 1);
const hasCentre = ({ e }) => !e.oneway && !e.cs && !!e.center;

function across(a, offA, b, offB) {
  const p = mouthAt(a, offA);
  const q = mouthAt(b, offB);
  const k = hyp(q.x - p.x, q.z - p.z) * TWIST;
  if (k < HAIR) return null;
  return new Poly(
    bezC(p, { x: p.x - p.d.x * k, z: p.z - p.d.z * k }, { x: q.x - q.d.x * k, z: q.z - q.d.z * k }, q, 10),
  );
}

function solidsAt(a) {
  const { len } = a.e.core;
  return roadLines(a.e).filter(({ dash, from, to }) => !dash && (a.end === 0 ? from < HAIR : to > len - HAIR));
}

function joined(n) {
  const [a, b] = n.arms;
  const rest = solidsAt(b);
  const out = [];
  for (const { kind, off, half } of solidsAt(a)) {
    const p = mouthAt(a, off);
    const beside = (line) => {
      const q = mouthAt(b, line.off);
      return Math.abs((q.x - p.x) * p.d.z - (q.z - p.z) * p.d.x);
    };
    const same = rest.filter((line) => line.kind === kind && beside(line) < BESIDE);
    if (!same.length) continue;
    const other = same.reduce((u, v) => (beside(v) < beside(u) ? v : u));
    rest.splice(rest.indexOf(other), 1);
    const poly = across(a, off, b, other.off);
    if (poly) out.push({ kind, poly, half, dash: null });
  }
  if (!n.taper || out.some(({ kind }) => kind === 'centre') || !n.arms.every(hasCentre)) return out;
  const poly = across(a, a.e.mid || 0, b, b.e.mid || 0);
  if (poly) out.push({ kind: 'centre', poly, half: HALF.thin, dash: sizesOf(a.e).dash });
  return out;
}

const lanesOf = (a) => Math.max(a.canIn ? a.e.nl?.[a.inIdx] || 1 : 0, a.canOut ? a.e.nl?.[a.outIdx] || 1 : 0);
const opposite = (a, b) => a.d.x * b.d.x + a.d.z * b.d.z;

function mainAxis(n) {
  if (n.type === 'prio') {
    const arms = n.arms.filter((a) => n.prio.includes(a.e.id));
    return arms.length === 2 ? arms : null;
  }
  let best = null;
  let most = 2;
  n.arms.forEach((a, i) => {
    for (const b of n.arms.slice(i + 1)) {
      const lanes = lanesOf(a) + lanesOf(b);
      if (opposite(a, b) > AXIS || lanes <= most) continue;
      best = [a, b];
      most = lanes;
    }
  });
  return best;
}

function throughLanes(a) {
  const { e, inIdx } = a;
  const count = e.lanes?.[inIdx]?.length || 1;
  const slots = e.carSlots?.[inIdx];
  const spec = e.turns?.[inIdx];
  const lanes = Array.from({ length: count }, (_, k) => slots?.[k] ?? k);
  return spec?.length === count ? lanes.filter((_, k) => spec[k].includes('S')) : lanes;
}

function between(a, b) {
  if (!a.canIn || !b.canOut || !a.e.nl || !b.e.nl) return [];
  const from = throughLanes(a);
  const into = b.e.carSlots?.[b.outIdx] || Array.from({ length: b.e.nl[b.outIdx] }, (_, k) => k);
  const out = [];
  for (let k = 1; k < Math.min(from.length, into.length); k++) {
    if (from[k] !== from[k - 1] + 1 || into[k] !== into[k - 1] + 1) continue;
    const poly = across(a, dividerOffset(a.e, a.inIdx, from[k]), b, dividerOffset(b.e, b.outIdx, into[k]));
    if (poly) out.push(poly);
  }
  return out;
}

function guides(n, crossings) {
  const axis = mainAxis(n);
  if (!axis) return [];
  const [a, b] = axis;
  const dash = sizesOf(a.e).close;
  const room = (arm) => (crossings.find((c) => c.arm === arm)?.depth ?? 0) + CLEAR;
  const out = [];
  const add = (kind, poly, from, to) => {
    if (poly.len - from - to < LEAST) return;
    out.push({ kind, poly: poly.slice(from, poly.len - to), half: HALF.thin, dash });
  };
  if (n.type === 'prio' && axis.every(hasCentre)) {
    const poly = across(a, a.e.mid || 0, b, b.e.mid || 0);
    if (poly) add('centre', poly, room(a), room(b));
  }
  if (opposite(a, b) > AXIS) return out;
  for (const poly of between(a, b)) add('lane', poly, room(a), room(b));
  for (const poly of between(b, a)) add('lane', poly, room(b), room(a));
  return out;
}

export function junctionLines(n) {
  if (n.type === 'pass') return n.arms.length === 2 ? joined(n) : [];
  if (n.type !== 'light' && n.type !== 'prio') return [];
  const crossings = signalCrossings(n);
  const lines = guides(n, crossings);
  for (const { lines: pair, dash } of crossings)
    for (const points of pair) lines.push({ kind: 'crossing', poly: new Poly(points), half: HALF.thin, dash });
  return lines;
}
