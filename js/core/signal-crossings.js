import { hyp } from './util.js';
import { armKerb, junctionOutline } from './kerbs.js';
import { roadLines, strokes } from './road-lines.js';

const REACH = { node: 60, side: 3, along: 20 };
const SPAN = { room: 0.75, widths: [4, 3.5, 3, 2.5], open: 7, flares: [2, 0.5], least: 1 };
const DASH = [0.5, 0.2];
const ON_ARM = { width: 3, from: [2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 1.5, 0.75], rest: 2 };
const CLEAR = { road: 0.3, line: 0.3, arrow: 5, thing: 12 };

const isWalked = ({ e }) => !e.pairLink && !/^(ramp|motorway)$/.test(e.kind);

function armAt(lights, p) {
  let best = null;
  let least = Infinity;
  for (const n of lights) {
    if (hyp(n.x - p.x, n.z - p.z) > REACH.node) continue;
    for (const a of n.arms) {
      if (!isWalked(a)) continue;
      const { s, dist } = a.e.poly.project(p.x, p.z);
      const along = a.end === 0 ? s : a.e.len - s;
      if (dist > Math.min(least, a.e.hw + REACH.side) || along > a.trim + REACH.along || along < 1) continue;
      best = { n, a };
      least = dist;
    }
  }
  return best;
}

export function markSignalCrossings(nodes, points) {
  const lights = nodes.filter((n) => n.type === 'light');
  let unplaced = 0;
  for (const n of lights) n.crossings = undefined;
  for (const [x, z] of points) {
    const hit = armAt(lights, { x, z });
    if (!hit) unplaced++;
    else if (!hit.n.crossings?.includes(hit.a.e.id)) (hit.n.crossings ??= []).push(hit.a.e.id);
  }
  return { mapped: points.length - unplaced, unplaced };
}

const byRule = (a) => isWalked(a) && !!a.e.sw && a.e.kind !== 'land';
export const crossedArms = (n) =>
  n.type === 'light' ? n.arms.filter((a) => (n.crossings ? n.crossings.includes(a.e.id) : byRule(a))) : [];

function chord(outline, mouth, depth, reach) {
  const { d } = mouth;
  const p = { x: mouth.x - d.x * depth, z: mouth.z - d.z * depth };
  const side = { x: -d.z, z: d.x };
  let left = -Infinity;
  let right = Infinity;
  let onRoad = false;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    const da = (a.x - p.x) * d.x + (a.z - p.z) * d.z;
    const db = (b.x - p.x) * d.x + (b.z - p.z) * d.z;
    if (da > 0 === db > 0) continue;
    const t = da / (da - db);
    const o = (a.x + (b.x - a.x) * t - p.x) * side.x + (a.z + (b.z - a.z) * t - p.z) * side.z;
    if (o < 0) left = Math.max(left, o);
    else {
      right = Math.min(right, o);
      onRoad = !onRoad;
    }
  }
  const at = (o) => ({ x: p.x + side.x * o, z: p.z + side.z * o });
  return { onRoad, left, right, points: [at(Math.max(left, -reach)), at(Math.min(right, reach))] };
}

function crossingsOn(outline, a) {
  const mouth = armKerb(a, 0, 1);
  const { hw } = a.e;
  const fits = ({ onRoad, left, right }) =>
    onRoad && Math.max(-left, right) < hw + SPAN.open && Math.min(-left, right) > Math.min(hw, SPAN.least);
  const at = (depth, flare) => chord(outline, mouth, depth, hw + flare);
  if (!fits(at(SPAN.room, 0))) return [];
  return SPAN.flares.flatMap((flare) =>
    SPAN.widths
      .filter((width) => fits(at(SPAN.room + width, flare)))
      .map((width) => {
        const depth = SPAN.room + width;
        return {
          arm: a,
          mouth,
          width,
          depth,
          lines: [at(SPAN.room, flare).points, at(depth, flare).points],
          dash: DASH,
        };
      }),
  );
}

function inside(ring, p) {
  let odd = false;
  ring.forEach((a, i) => {
    const b = ring.at(i - 1);
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) odd = !odd;
  });
  return odd;
}

const strip = ({ lines: [[a, b], [c, d]] }) => [a, b, d, c];
const side = (a, b, p) => (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x) > 0;
const cross = (a, b, p, q) => side(a, b, p) !== side(a, b, q) && side(p, q, a) !== side(p, q, b);

function overlap(one, other) {
  const [a, b] = [strip(one), strip(other)];
  return (
    inside(a, b[0]) || inside(b, a[0]) || a.some((p, i) => b.some((q, k) => cross(a.at(i - 1), p, b.at(k - 1), q)))
  );
}

const leadsAwayOnly = ({ e, canIn }) => !!e.oneway && !canIn;

function hasRoom(e, from, to) {
  const { core, trimA, len } = e;
  if (from < 0 || to > core.len || e.bike || e.edgeLine) return false;
  const near = (s, clear) => s != null && s - trimA > from - clear && s - trimA < to + clear;
  if ([e.zebra, e.rail, e.bus?.s].some((s) => near(s, CLEAR.thing))) return false;
  const arrows = (e.markings || []).filter((span) => span.arrows?.some(Boolean));
  if (arrows.some(({ start, end }) => end * len - trimA > from - CLEAR.arrow && start * len - trimA < to + CLEAR.arrow))
    return false;
  return !roadLines(e)
    .flatMap((line) => strokes(line, core.len))
    .some(([a, b]) => b > from - CLEAR.line && a < to + CLEAR.line);
}

function crossingAfter(n, outline, a) {
  if (!n.crossings || !leadsAwayOnly(a)) return null;
  const { hw, core } = a.e;
  const taken = (p) =>
    inside(outline, p) || n.arms.some(({ e }) => e !== a.e && e.poly.project(p.x, p.z).dist < e.hw + CLEAR.road);
  for (const from of ON_ARM.from) {
    const to = from + ON_ARM.width;
    if (core.len - to < ON_ARM.rest || !hasRoom(a.e, ...(a.end ? [core.len - to, core.len - from] : [from, to])))
      continue;
    const lines = [from, to].map((s) => [-1, 1].map((side) => armKerb(a, hw, side, s)));
    if (lines.flat().some(taken)) continue;
    return { arm: a, mouth: armKerb(a, 0, 1), width: ON_ARM.width, depth: 0, onArm: true, lines, dash: DASH };
  }
  return null;
}

function mostWithoutOverlap(choices) {
  let best = [];
  function search(i, out) {
    if (out.length + choices.length - i <= best.length) return;
    if (i === choices.length) {
      best = out;
      return;
    }
    for (const crossing of choices[i])
      if (!out.some((other) => overlap(crossing, other))) search(i + 1, [...out, crossing]);
    search(i + 1, out);
  }
  search(0, []);
  return best;
}

export function signalCrossings(n) {
  const arms = crossedArms(n);
  if (!arms.length) return [];
  const outline = junctionOutline(n).flat();
  const after = new Map(arms.map((a) => [a, crossingAfter(n, outline, a)]));
  const canMove = (a) => (after.get(a) ? 1 : 0);
  const order = arms.toSorted((a, b) => canMove(a) - canMove(b) || b.e.hw - a.e.hw);
  return mostWithoutOverlap(order.map((a) => [...crossingsOn(outline, a), after.get(a)].filter(Boolean)));
}
