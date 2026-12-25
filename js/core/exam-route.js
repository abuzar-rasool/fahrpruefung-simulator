import { BEND, secondsOver } from './bends.js';
import { roomToPark } from './bays.js';
import { knowsTown, planRound } from './exam-round.js';
import { countRushed, laneTask, rushed } from './lane-choice.js';
import { OpenList } from './open-list.js';
import { loopRoads } from './open-roads.js';
import { ringsOf } from './roundabouts.js';
import { liesOnOtherRoad, preferred } from './shared-lanes.js';
import { isOutside } from './town-limits.js';
import { hyp, ms, mulberry32 } from './util.js';

export const EXAM = {
  max: 30 * 60,
  shortest: 19 * 60,
  country: { target: [20.5 * 60, 25 * 60], fastBy: 20 * 60, latest: 26 * 60, sights: 6, town: 1950, detours: 0.6 },
  autobahn: {
    target: [24.5 * 60, 27 * 60],
    fastBy: 22 * 60,
    latest: 26.5 * 60,
    sights: 2,
    town: 900,
    straightThere: true,
    detours: 1.8,
  },
  autobahnShare: 0.4,
  fast: { limit: 70, enough: 55, plenty: 130 },
  zone: 400,
  gbLength: 110,
  areaReach: 500,
  tries: 40,
  districtTries: 20,
  choice: 8,
  turnShare: 0.65,
  revShare: 0.45,
};
export const TASK_S = { gb: 15, turn: 45, rev: 45, last: 45 };
const PACE = 0.93;
const TOP_KMH = 110;
const HAIRPIN = 1.5;
const REPEAT_S = 45;
const RUSHED_S = 600;
const RUSHED_WORTH = 2000;
const WAIT_S = {
  pass: { ahead: 1.5, turn: 1.5 },
  light: { ahead: 12, turn: 24 },
  roundabout: { ahead: 8, turn: 8 },
  rvl: { ahead: 4, turn: 5 },
  stop: { ahead: 23, turn: 23 },
  yield: { ahead: 7, turn: 7 },
  priority: { ahead: 2, turn: 5 },
};

const endOf = (e, i) => (i === 0 ? e.nb : e.na);
const blocked = (e) => !!(e.private || e.cut || e.dead || e.kind === 'motorway');

function junctionWait(n, inE, turn) {
  let kind = 'priority';
  if (WAIT_S[n.type]) kind = n.type;
  else if (n.stop.includes(inE.id)) kind = 'stop';
  else if (n.prio && !n.prio.includes(inE.id)) kind = 'yield';
  return WAIT_S[kind][turn === 'straight' ? 'ahead' : 'turn'];
}
export const roadSeconds = (e, metres = e.len) =>
  (metres / e.len) * secondsOver(e.poly, ms(Math.min(e.limit, TOP_KMH)) * PACE, BEND.careful);

const facing = (c) => c.ai.d.x * c.ao.d.x + c.ai.d.z * c.ao.d.z;
const behindAnotherTurn = (c, ways) =>
  c.turnsBack &&
  c.in.street === c.out.street &&
  ways.some((q) => q.turn === c.turn && !q.closed && !q.bike && facing(q) < facing(c));

const NETS = new WeakMap();
export function roadNet(M) {
  if (!NETS.has(M.edgeList)) NETS.set(M.edgeList, buildNet(M));
  return NETS.get(M.edgeList);
}
function buildNet(M) {
  const edges = M.edgeList;
  const index = new Map(edges.map((e, k) => [e, k]));
  const rings = ringsOf(M);
  const out = Array.from({ length: edges.length * 2 }, () => []);
  const into = Array.from({ length: edges.length * 2 }, () => []);
  for (let k = 0; k < out.length; k++) {
    const e = edges[k >> 1];
    const i = k & 1;
    const n = endOf(e, i);
    for (const c of preferred(n.connMap[e.id] || [], (q) => !q.bike && !liesOnOtherRoad(M, q.out, q.outIdx))) {
      const onward = endOf(c.out, c.outIdx).type;
      const leaving = e.exit && c.out.exit && !c.out.private && !c.out.cut;
      if (c.bike || (blocked(c.out) && !leaving) || onward === 'portal' || onward === 'deadend') continue;
      const bending = c.turn !== 'straight' && n.type !== 'pass';
      if (bending && (c.rmin < HAIRPIN || behindAnotherTurn(c, n.connMap[e.id]))) continue;
      const roomToLineUp =
        e.core.len >= 36 ||
        e.apart ||
        e.kind === 'ramp' ||
        rings.has(e) ||
        (n.type === 'light' && e.core.len >= 5 && (c.turn === 'right' || !e.nl || e.nl[i] <= 1));
      if (bending && !roomToLineUp) continue;
      const to = index.get(c.out) * 2 + c.outIdx;
      const link = {
        from: k,
        to,
        c,
        secs: junctionWait(n, e, c.turn) + roadSeconds(c.out),
        lanes: laneTask(e, i, c),
        forks: (n.connMap[e.id] || []).some((q) => q.far && q.out === c.out),
      };
      out[k].push(link);
      into[to].push(link);
    }
  }
  return { M, edges, index, out, into, state: (id, i) => index.get(M.edges[id]) * 2 + i };
}

export function reach(net, from, { cost = (link) => link.secs, back = false, until = -1 } = {}) {
  const size = net.edges.length * 2;
  const dist = new Float64Array(size).fill(Infinity);
  const secs = new Float64Array(size).fill(Infinity);
  const via = new Array(size).fill(null);
  const open = new OpenList();
  const tree = { from, dist, secs, via };
  for (const k of [from].flat()) {
    dist[k] = 0;
    secs[k] = 0;
    open.push(k, 0);
  }
  while (open.size) {
    const k = open.pop();
    const { d } = open;
    if (k === until) break;
    if (d > dist[k]) continue;
    const forked = !back && !!via[k]?.forks;
    for (const link of (back ? net.into : net.out)[k]) {
      if (link.c.closed) continue;
      const to = back ? link.from : link.to;
      const least = d + cost(link);
      if (least >= dist[to]) continue;
      const next = !back && (link.lanes || forked) && rushed(tree, link) ? least + RUSHED_S : least;
      if (next >= dist[to]) continue;
      dist[to] = next;
      secs[to] = secs[k] + link.secs;
      via[to] = link;
      open.push(to, next);
    }
  }
  return tree;
}

export const stepOf = (link) => ({ node: link.c.node.id, out: link.c.out.id });
export function stepsTo(tree, k) {
  const steps = [];
  for (let at = k; tree.via[at]; at = tree.via[at].from) steps.unshift(stepOf(tree.via[at]));
  return steps;
}

export function autobahnSeconds(cw) {
  return cw.on ? (cw.decel[1] - cw.exits[Object.keys(cw.exits)[0]]) / 29 + 20 : 82;
}

export function planSeconds(M, e, metres, plan, abSecs) {
  let secs = roadSeconds(e, metres);
  let at = e;
  for (const st of plan) {
    const n = M.nodes[st.node];
    const o = M.edges[st.out];
    if (!n || !o) continue;
    if (st.ab) secs += abSecs + roadSeconds(o);
    else {
      const c = st.back ? null : (n.connMap[at.id] || []).find((q) => q.out === o);
      secs += (c ? junctionWait(n, at, c.turn) : 0) + (st.back ? 0 : roadSeconds(o)) + (TASK_S[st.task] || 0);
    }
    at = o;
  }
  return secs;
}

export function outsideSeconds(M, from, plan, abSecs = 0) {
  let secs = 0;
  let at = from;
  for (const st of plan) {
    const n = M.nodes[st.node];
    const o = M.edges[st.out];
    if (!n || !o) continue;
    const c = st.back || st.ab ? null : (n.connMap[at.id] || []).find((q) => q.out === o);
    if (st.ab) secs += abSecs;
    if (c && isOutside(at)) secs += junctionWait(n, at, c.turn);
    if (!st.back && isOutside(o)) secs += roadSeconds(o);
    at = o;
  }
  return secs;
}

export const isCountryRoad = (e) => e.kind === 'land' && e.limit >= EXAM.fast.limit;
function fastRuns(net, usable) {
  const { edges, out } = net;
  const isFast = (k) => usable[k >> 1] && isCountryRoad(edges[k >> 1]);
  const runs = [];
  for (let k = 0; k < out.length; k++) {
    if (!isFast(k) || blocked(edges[k >> 1])) continue;
    const links = [];
    const seen = new Set([k >> 1]);
    let at = k;
    let secs = roadSeconds(edges[k >> 1]);
    while (secs < EXAM.fast.plenty) {
      const link = out[at].find((q) => q.c.turn === 'straight' && isFast(q.to) && !seen.has(q.to >> 1));
      if (!link) break;
      links.push(link);
      secs += link.secs;
      at = link.to;
      seen.add(at >> 1);
    }
    if (secs >= EXAM.fast.enough && out[at].length)
      runs.push({ start: k, end: at, steps: links.map(stepOf), secs, street: `${edges[k >> 1].street}|${k & 1}` });
  }
  return runs;
}

const straightness = (e) => hyp(e.na.x - e.nb.x, e.na.z - e.nb.z) / e.len;
export const quietStraight = (e) =>
  e.kind === 'zone' &&
  !(e.oneway || e.vb || e.dead || e.noAI || e.narrow || e.school || e.zebraNear || e.bus || e.bikeStreet || e.bay) &&
  e.zebra == null &&
  e.rail == null &&
  !!e.sw &&
  e.core.len >= EXAM.gbLength &&
  straightness(e) > 0.97;

function sights(net, usable, rings) {
  const { edges, out } = net;
  const lists = {};
  const add = (tag, ...states) => (lists[tag] ??= []).push(states);
  for (let k = 0; k < out.length; k++) {
    const e = edges[k >> 1];
    const i = k & 1;
    if (!usable[k >> 1] || blocked(e) || !out[k].length) continue;
    const n = endOf(e, i);
    if (n.stop.includes(e.id)) add('stop', k);
    if (e.kind === 'zone' && e.oneway && i === 0 && !e.dbl) add('oneway', k);
    if (e.zebra != null) add('zebra', k);
    if (e.bus && i === 0) add('bus', k);
    if (e.vb) add('vb', k);
    if (e.narrow && i === (e.narrow.side < 0 ? 1 : 0)) add(e.narrow.site ? 'site' : e.narrow.van ? 'van' : 'narrow', k);
    for (const link of out[k]) {
      if (!usable[link.to >> 1]) continue;
      if (n.type === 'roundabout' || (rings?.has(link.c.out) && !rings.has(e))) add('roundabout', k, link.to);
      if (n.arrows && link.c.appr && e.core.len > 80) add('turnlane', k, link.to);
      if (link.c.turn !== 'straight' && link.c.out.zebraNear) {
        const zebraEnd = link.c.out.zebraNear === 'a' ? link.c.out.na : link.c.out.nb;
        if (zebraEnd === n) add('zebraTurn', k, link.to);
      }
    }
  }
  return Object.entries(lists).map(([tag, places]) => ({ tag, places }));
}

function streetsAround({ edges, out }, usable, { x, z }) {
  const places = [];
  for (let k = 0; k < out.length; k++) {
    const e = edges[k >> 1];
    if (!usable[k >> 1] || blocked(e) || !out[k].length) continue;
    const middle = e.poly.at(e.len / 2);
    if (hyp(middle.x - x, middle.z - z) < EXAM.areaReach) places.push([k]);
  }
  return places;
}

const shuffled = (R, list) => {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const oneOf = (R, list) => list[Math.floor(R() * list.length)];

export class Trip {
  constructor(net, ways, wander, from) {
    this.net = net;
    this.ways = ways;
    this.at = from;
    this.secs = 0;
    this.metres = 0;
    this.steps = [];
    this.legs = 0;
    this.used = new Uint16Array(net.edges.length);
    this.tags = [];
    this.tree = null;
    this.fast = null;
    this.gb = null;
    this.box = null;
    this.turn = null;
    this.rev = null;
    this.park = null;
    this.drafts = 0;
    this.cost = (link) => link.secs * wander[link.to >> 1] + this.used[link.to >> 1] * REPEAT_S;
  }
  look(until = -1) {
    this.tree ??= reach(this.ways, this.at, { cost: this.cost, until });
    return this.tree;
  }
  push(steps, kind) {
    for (const st of steps) {
      const k = this.net.index.get(this.net.M.edges[st.out]);
      this.used[k]++;
      this.steps.push({ ...st, leg: this.legs, kind });
    }
  }
  go(kind, k, extra = {}, tail = [], end = k, tailSecs = 0) {
    const tree = this.look();
    const steps = stepsTo(tree, k);
    if (steps.length) Object.assign(steps[steps.length - 1], extra, { goal: true });
    this.legs++;
    this.push(steps.concat(tail), kind);
    this.secs += tree.secs[k] + tailSecs + (TASK_S[extra.task] || 0);
    this.at = end;
    this.tree = null;
  }
}

const TASK_HOP_S = 50;
const ROAM = { from: 45, to: 200, early: 2, sights: 7, tries: 15 };

export function planExam(M, seed, { usable, start, first = null, area = null, sites, autobahn = null, open = null }) {
  const net = roadNet(M);
  const { edges, state } = net;
  const R = mulberry32((seed * 31337 + 7) | 0);
  const loop = open && loopRoads(net);
  const allowed = (link) => usable[link.to >> 1] && (!loop || loop[link.to]);
  const ways = { edges, out: net.out.map((l) => l.filter(allowed)), into: net.into.map((l) => l.filter(allowed)) };
  const inside = (...states) => !loop || states.every((k) => loop[k]);
  const countryRuns = fastRuns(net, usable).filter((run) => inside(run.start, run.end));
  const quiet = edges
    .flatMap((e, k) => (usable[k] && quietStraight(e) ? [[k * 2], [k * 2 + 1]] : []))
    .filter(([k]) => inside(k));
  const parking = quiet.filter(([k]) => roomToPark(edges[k >> 1]));
  const corners = sites
    .filter((q) => [q.A, q.B, q.S].every((id) => usable[net.state(id, 0) >> 1]))
    .map((q) => [state(q.A, q.ai), q])
    .filter(([k]) => inside(k, k ^ 1));
  const things = sights(net, usable, open && ringsOf(M))
    .map(({ tag, places }) => ({ tag, places: places.filter((states) => inside(...states)) }))
    .filter(({ places }) => places.length);
  const district = area && { tag: 'district', places: streetsAround(net, usable, area) };
  const from = state(start, 0);
  const metresOf = (steps, counts) =>
    steps.reduce((sum, st) => sum + (counts(M.edges[st.out]) ? M.edges[st.out].len : 0), 0);

  const draft = (budget, runs, district = null) => {
    const wander = Float64Array.from(edges, () => 0.75 + budget.detours * R());
    const trip = new Trip(net, ways, wander, from);
    const target = budget.target[0] + (budget.target[1] - budget.target[0]) * R();
    const fastFirst = R() < 0.5;
    const wanted = R() < EXAM.revShare ? 'rev' : 'last';
    const waiting = shuffled(R, things).slice(0, open ? ROAM.sights : budget.sights);
    const districtFirst = R() < 0.5;
    const toDo = shuffled(R, R() < EXAM.turnShare ? ['gb', 'turn'] : ['gb']).filter(
      (task) => !open || (task === 'gb' ? quiet : corners).length,
    );
    const ending = open ? openEnding(wanted, toDo) : wanted;
    if (first != null && !budget.straightThere) {
      if (trip.look(first).dist[first] === Infinity) return null;
      trip.go('town', first);
    }

    const taskSeconds = () => toDo.reduce((sum, t) => sum + TASK_S[t] + TASK_HOP_S, 0);
    const closing = (TASK_S[ending] || 0) + TASK_HOP_S * 2;
    const onTheWay = trip.look();
    const fits = runs.filter(
      (r) =>
        trip.secs + onTheWay.secs[r.start] + r.secs <= budget.fastBy &&
        trip.secs + onTheWay.secs[r.start] + r.secs + taskSeconds() + closing <= target,
    );
    if (!fits.length && !open) return null;
    const street = fits.length && oneOf(R, [...new Set(fits.map((r) => r.street))]);
    const run = fits
      .filter((r) => r.street === street)
      .sort((a, b) => onTheWay.dist[a.start] - onTheWay.dist[b.start])[0];
    const toRun = run && reach(ways, run.start, { cost: trip.cost, back: true });

    const closest = (places, room, ahead) => {
      const tree = trip.look();
      const near = new Map();
      for (const p of places) {
        const k = p[0];
        if (k === tree.from || k >> 1 === trip.gb || (run && ahead && (k === run.start || p[1] === run.start)))
          continue;
        const d = (tree.dist[k] + (ahead ? ahead.dist[k] : 0)) * (1 + 0.8 * R());
        if (tree.secs[k] + (ahead ? ahead.secs[k] : 0) > room) continue;
        if (d < (near.get(k >> 1)?.d ?? Infinity)) near.set(k >> 1, { d, p });
      }
      const picks = [...near.values()].sort((a, b) => a.d - b.d).slice(0, EXAM.choice);
      return picks.length ? oneOf(R, picks).p : null;
    };
    const goTask = (room, ahead) => {
      const task = toDo[0];
      const spare = room - taskSeconds() + TASK_HOP_S;
      const place = closest(task === 'gb' ? quiet : corners, spare, ahead);
      if (!place) return false;
      toDo.shift();
      const [k, site] = place;
      if (task === 'gb') {
        trip.go('gb', k, { task });
        trip.gb = k >> 1;
      } else {
        trip.go('turn', k, { task, site }, [{ node: site.node, out: site.A, back: true }], k ^ 1);
        trip.turn = site;
      }
      return true;
    };
    const goSight = ({ tag, places }, room, ahead) => {
      const place = closest(places, room, ahead);
      if (!place) return false;
      const [k, next] = place;
      const link = next == null ? null : net.out[k].find((q) => q.to === next);
      if (link) trip.go('sight', k, {}, [stepOf(link)], next, link.secs);
      else trip.go('sight', k);
      trip.tags.push(tag);
      return true;
    };
    const roam = () => {
      const { secs } = trip.look();
      const room = beforeEnd();
      const places = [];
      for (let k = 0; k < secs.length; k++)
        if (secs[k] >= ROAM.from && secs[k] <= ROAM.to && secs[k] + (toEnd?.secs[k] || 0) <= room) places.push(k);
      const fresh = places.filter((k) => !trip.used[k >> 1]);
      if (!places.length) return false;
      trip.go('sight', oneOf(R, fresh.length ? fresh : places));
      return true;
    };
    const beforeRun = () =>
      Math.min(budget.fastBy, target - closing - (fastFirst ? taskSeconds() : 0)) - trip.secs - run.secs;
    const toEnd = ending && finals[ending];
    const beforeEnd = () => target - (toEnd ? TASK_S[ending] : closing) - trip.secs;

    const early = open && !run ? Math.max(0, waiting.length - ROAM.early) : Math.ceil(waiting.length / 2);
    if (run) {
      if (district && districtFirst && !goSight(district, beforeRun(), toRun)) return null;
      if (!fastFirst) while (toDo.length) if (!goTask(beforeRun(), toRun)) return null;
      while (waiting.length > early) goSight(waiting.shift(), beforeRun(), toRun);
      trip.go('fast', run.start, {}, run.steps, run.end, run.secs - (run.ab ? 0 : roadSeconds(edges[run.start >> 1])));
      trip.fast = run;
      if (district && !districtFirst && !goSight(district, beforeEnd() - taskSeconds(), toEnd)) return null;
    } else while (waiting.length > early) goSight(waiting.shift(), beforeEnd(), toEnd);
    while (toDo.length)
      if (!goTask(beforeEnd(), toEnd)) {
        if (!open) return null;
        toDo.shift();
      }
    while (waiting.length) goSight(waiting.shift(), beforeEnd(), toEnd);
    if (open) while (roam());
    if (!ending) return finished(trip);

    if (open) trip.tree = reach(net, trip.at, { cost: onStreets });
    const tree = trip.look();
    const wish = target - trip.secs - TASK_S[ending];
    const taken = trip.turn ? [trip.turn.A, trip.turn.B, trip.turn.S] : [];
    const ends =
      ending === 'rev'
        ? corners.filter(([, q]) => q.node !== trip.turn?.node)
        : open
          ? open.parking
          : parking.filter(([k]) => k >> 1 !== trip.gb && !taken.includes(edges[k >> 1].id));
    const near = ends
      .filter(([k]) => k !== tree.from && tree.secs[k] <= budget.latest - trip.secs - TASK_S[ending])
      .map((p) => [Math.abs(tree.secs[p[0]] - wish), p])
      .sort((a, b) => a[0] - b[0])
      .filter(([, p], at, all) => all.findIndex(([, q]) => q[0] >> 1 === p[0] >> 1) === at)
      .slice(0, 8);
    if (!near.length) return open ? finished(trip) : null;
    const [k, site] = oneOf(R, near)[1];
    trip.go('last', k, ending === 'rev' ? { task: 'rev', site } : { task: 'last' });
    if (ending === 'rev') trip.rev = site;
    else trip.park = { edge: edges[k >> 1], side: k & 1 ? -1 : 1 };
    return finished(trip);
  };
  const finished = (trip) => {
    trip.metres = trip.steps.reduce((sum, st) => sum + M.edges[st.out].len, 0) + (trip.fast?.metres || 0);
    return trip;
  };
  const onStreets = (link) => (link.c.out.kind === 'ramp' ? Infinity : link.secs);
  const wayTo = (ends) => {
    const way = reach(
      net,
      ends.map(([k]) => k),
      { cost: onStreets, back: true },
    );
    return way.secs.some((secs, k) => loop[k] && secs < Infinity) ? way : null;
  };
  const finals = open ? { rev: wayTo(corners), last: wayTo(open.parking) } : {};
  const openEnding = (wanted, toDo) => {
    const spare = corners.some(([, q]) => q.node !== corners[0][1].node) || !toDo.includes('turn');
    const possible = [finals.rev && spare && 'rev', finals.last && 'last'].filter(Boolean);
    return possible.includes(wanted) ? wanted : possible[0];
  };

  const countrySeconds = (trip) =>
    trip.steps.reduce((sum, st) => {
      const e = M.edges[st.out];
      return sum + (isCountryRoad(e) ? roadSeconds(e) : 0);
    }, 0);
  const complete = (trip, budget) =>
    trip.secs >= EXAM.shortest &&
    trip.secs <= budget.latest &&
    countrySeconds(trip) >= EXAM.fast.enough &&
    metresOf(trip.steps, (e) => e.kind === 'zone') >= EXAM.zone &&
    metresOf(trip.steps, (e) => e.limit === 50) >= budget.town &&
    !countRushed(M, M.edges[start], trip.steps);
  const firstComplete = (budget, runs, district) => {
    for (let at = 1; at <= (district ? EXAM.districtTries : EXAM.tries); at++) {
      const trip = draft(budget, runs, district);
      if (trip && complete(trip, budget)) return Object.assign(trip, { drafts: at });
    }
    return null;
  };
  const bestRoaming = () => {
    let best = null;
    for (let at = 1; at <= ROAM.tries; at++) {
      const trip = draft(EXAM.country, countryRuns);
      if (!trip || trip.secs > EXAM.country.latest) continue;
      const round = trip.steps.some((st) => ringsOf(M).has(M.edges[st.out]));
      const worth =
        trip.steps.filter((st) => st.task).length * 1000 +
        Math.min(trip.secs, EXAM.shortest) +
        (round ? 400 : 0) -
        countRushed(M, M.edges[start], trip.steps) * RUSHED_WORTH;
      if (worth > (best?.worth ?? -Infinity)) best = Object.assign(trip, { drafts: at, worth });
    }
    return best;
  };
  if (open) return bestRoaming();
  const round =
    knowsTown(M) &&
    planRound({
      M,
      net,
      ways,
      R,
      from,
      first,
      quiet,
      parking,
      corners,
      things,
      district,
      autobahn: autobahn && R() < EXAM.autobahnShare ? autobahn(state) : null,
      usable,
    });
  if (round) return round;
  return (
    (autobahn && R() < EXAM.autobahnShare && firstComplete(EXAM.autobahn, [autobahn(state)])) ||
    firstComplete(EXAM.country, countryRuns, district) ||
    firstComplete(EXAM.country, countryRuns)
  );
}
