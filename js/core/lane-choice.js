import { leftish } from './map.js';
import { onRing, ringPart } from './roundabouts.js';
import { clamp, ms, wrapPi } from './util.js';

const FORK_AHEAD = 25;
export const CHANGE = { least: 6, seconds: 2, signalled: 1, finish: 3 };
export const UNHURRIED = { settle: 3, lane: 5 };
export const unhurriedSeconds = (changes) => UNHURRIED.settle + UNHURRIED.lane * changes;

export function headingAlong(c, metres = FORK_AHEAD) {
  const lane = c.out.lane[c.outIdx];
  const p = lane.at(Math.min(lane.len, metres));
  const q = c.poly.at(0);
  return wrapPi(Math.atan2(p.z - q.z, p.x - q.x) - Math.atan2(q.dz, q.dx));
}

export function lettersOf(c) {
  if (leftish(c)) return ['L'];
  if (c.turn === 'right') return ['R'];
  const ways = (c.node?.connMap?.[c.in.id] || []).filter((q) => !q.bike && !q.far);
  const forks = ways.filter((q) => q.turn === 'straight');
  if (forks.length < 2) return ['S'];
  const mine = headingAlong(c);
  const others = forks.filter((q) => q !== c).map((q) => headingAlong(q));
  const letters = ['S'];
  if (others.every((h) => h < mine) && !ways.some((q) => q.turn === 'right')) letters.push('R');
  if (others.every((h) => h > mine) && !ways.some((q) => q.turn === 'left')) letters.push('L');
  return letters;
}

export function arrowsAllow(spec, lane, c) {
  const letters = lettersOf(c);
  const shown = (arrows) => letters.some((letter) => arrows.includes(letter));
  return spec.some(shown) ? shown(spec[lane]) : null;
}

export const laneCount = (e, dir) => (e.tl?.[dir] ? 2 : e.lanes?.[dir]?.length || 1);

export function permits(e, dir, lane, c) {
  if (e.tl?.[dir]) return Number(leftish(c)) === lane;
  const count = laneCount(e, dir);
  const spec = e.turns?.[dir];
  const allowed = spec?.length === count && spec[lane] ? arrowsAllow(spec, lane, c) : null;
  if (allowed != null) return allowed;
  return leftish(c) ? lane === count - 1 : c.turn !== 'right' || lane === 0;
}

function crossingEnd(e, dir, k, start, metres) {
  const slots = e.carSlots?.[dir];
  const a = slots?.[k] ?? k;
  const b = slots?.[k + 1] ?? k + 1;
  const spans = e.markings || [];
  for (let i = 0; i < spans.length; i++) {
    const s = spans[dir ? spans.length - 1 - i : i];
    const marks = s.dividers?.[dir];
    if (s.lines === 'no' || !marks || marks.length !== e.nl[dir] - 1) continue;
    const divider = marks.slice(a, b);
    if (!divider.includes('|') && !(slots && divider.includes('B'))) continue;
    const near = dir ? e.trimA : e.len - e.trimB;
    const from = dir ? s.end * e.len - near : near - s.start * e.len;
    const to = dir ? s.start * e.len - near : near - s.end * e.len;
    if (start - metres >= from) break;
    start = Math.min(start, to);
  }
  return start - metres;
}

function roomLeft(e, dir, lane, target, apDist, v, ind) {
  const step = Math.sign(target - lane);
  let remaining = apDist;
  for (let i = lane; i !== target; i += step) {
    const seconds = i === lane && ind === -step ? CHANGE.signalled : CHANGE.seconds;
    remaining = crossingEnd(e, dir, Math.min(i, i + step), remaining, Math.max(CHANGE.least, v * seconds));
  }
  return remaining - CHANGE.finish;
}

export function lanesFor(e, dir, c) {
  return Array.from({ length: laneCount(e, dir) }, (_, lane) => lane).filter((lane) => permits(e, dir, lane, c));
}

export const canChange = (e, dir, lane, c, apDist, v, ind = 0) =>
  lanesFor(e, dir, c).some((target) => roomLeft(e, dir, lane, target, apDist, v, ind) >= 0);

const SEARCH = { from: 240, steps: 10 };
export function lastStart(e, dir, lane, target, v) {
  let late = 0;
  let early = SEARCH.from;
  for (let i = 0; i < SEARCH.steps; i++) {
    const middle = (late + early) / 2;
    if (roomLeft(e, dir, lane, target, middle, v, 0) < 0) late = middle;
    else early = middle;
  }
  return early;
}

export function laneChange(e, dir, lane, c, v) {
  if (laneCount(e, dir) < 2 || permits(e, dir, lane, c)) return null;
  const targets = lanesFor(e, dir, c);
  if (!targets.length) return null;
  const target = targets.reduce((a, b) => (Math.abs(b - lane) < Math.abs(a - lane) ? b : a));
  const side = target > lane ? -1 : 1;
  return {
    side,
    changes: Math.abs(target - lane),
    outer: targets.includes(side < 0 ? laneCount(e, dir) - 1 : 0),
    line: lastStart(e, dir, lane, target, v),
  };
}

const isJunction = (n) => n.type !== 'pass';
export const bends = (c) => isJunction(c.node) && (c.turn !== 'straight' || !!ringPart(c));
export function laneAfter(c, lane) {
  if (bends(c) || c.node.type === 'roundabout') return 0;
  const lead = c.lead ? Math.max(0, c.ai.leads?.indexOf(c.lead) ?? 0) : 0;
  return clamp(lane - lead, 0, laneCount(c.out, c.outIdx) - 1);
}

const PULL_AWAY = { from: 5.5, gain: 1.5, share: 0.93 };
export function pullAwaySeconds(metres, limit) {
  const { from, gain, share } = PULL_AWAY;
  const top = Math.max(from, ms(limit) * share);
  const speedingUp = (top * top - from * from) / (2 * gain);
  if (metres <= 0) return 0;
  if (metres < speedingUp) return (Math.sqrt(from * from + 2 * gain * metres) - from) / gain;
  return (top - from) / gain + (metres - speedingUp) / top;
}

const RUN_UP = 260;
export function laneTask(e, dir, c) {
  if (c.bike || onRing(e) || !isJunction(c.node) || c.node.type === 'roundabout') return null;
  if (e.tl?.[dir] || laneCount(e, dir) < 2) return null;
  return laneChange(e, dir, 0, c, ms(Math.min(e.limit, 50)));
}
export function hurried(task, limit, runUp) {
  return runUp < RUN_UP && pullAwaySeconds(runUp - task.line, limit) < unhurriedSeconds(task.changes);
}

const intoFarTurn = (c, next) =>
  next && next.turn !== 'straight'
    ? (c.node.connMap[c.in.id] || []).find((q) => q.far === next.turn && q.out === c.out)
    : null;

const laneLeadsOn = (lane, c) =>
  c.node.type === 'pass' || permits(c.in, c.inIdx, Math.min(lane, laneCount(c.in, c.inIdx) - 1), c);

function hurriedInto(c, task, earlier) {
  let runUp = c.in.core.len;
  for (let before = earlier(); before && runUp < RUN_UP; before = earlier()) {
    if (bends(before) || !laneLeadsOn(task.changes, before)) return hurried(task, c.in.limit, runUp);
    runUp += before.poly.len + before.in.core.len;
  }
  return false;
}

function rushedInto(tree, link, lanes) {
  let at = link;
  const earlier = () => {
    const before = tree.via[at.from];
    if (!before || before === at) return null;
    at = before;
    return at.c;
  };
  return !!lanes && hurriedInto(link.c, lanes, earlier);
}

export function rushed(tree, link) {
  if (rushedInto(tree, link, link.lanes)) return true;
  const before = tree.via[link.from];
  const far = before && before !== link && intoFarTurn(before.c, link.c);
  return !!far && rushedInto(tree, before, laneTask(far.in, far.inIdx, far));
}

const plannedConn = (M, e, st) =>
  st.ab || st.back ? null : (M.nodes[st.node].connMap?.[e.id] || []).find((q) => q.out.id === st.out && !q.far) || null;

export function countRushed(M, first, steps) {
  const way = steps.map((st, k) => plannedConn(M, k ? M.edges[steps[k - 1].out] : first, st));
  return way.filter((c, k) => {
    const wide = c && (intoFarTurn(c, way[k + 1]) || c);
    const task = c && laneTask(c.in, c.inIdx, wide);
    let i = k;
    return task && hurriedInto(c, task, () => way[--i]);
  }).length;
}
