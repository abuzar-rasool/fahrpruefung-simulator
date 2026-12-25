import { boxPlaces, boxStreet, placeBoxes, placePracticeBoxes, roomToPark } from './bays.js';
import { EXAM, planSeconds, quietStraight, reach, roadNet, stepsTo } from './exam-route.js';
import { countRushed } from './lane-choice.js';
import { loopRoads } from './open-roads.js';
import { mulberry32 } from './util.js';

export const BOX_S = 60;
const FOR_A_MISSING_TASK_S = 30;
export const latestSeconds = () => EXAM.country.latest + BOX_S;
export const longestSeconds = () => latestSeconds() + FOR_A_MISSING_TASK_S;
const ROOMY_S = 23 * 60;
const TOO_SHORT_S = 10 * 60;
const NEEDED = 2;
const CHOICE = 6;
const TRIES = 30;
const MANY_LEGS = 20;
const FIRST_TASK_S = 100;
const BRAKING_KMH = 30;
const ON_THE_WAY = ['gb', 'turn', 'box'];

export const routeSeconds = (M, e, metres, plan, abSecs) =>
  planSeconds(M, e, metres, plan, abSecs) + BOX_S * plan.filter((st) => st.task === 'box').length;

export const tasksOnTheWay = (route) => ON_THE_WAY.filter((task) => route.some((st) => st.task === task)).length;
const endsWithTask = (route) => ['rev', 'last'].includes(route.at(-1)?.task);

function legsOf(route) {
  const legs = [];
  for (const st of route) {
    const tail = st.back || st.ab;
    const same = st.leg != null && legs.at(-1)?.at(-1).leg === st.leg;
    if (legs.length && (tail || same)) legs.at(-1).push(st);
    else legs.push([st]);
  }
  return legs;
}

function shuffled(R, list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const nearFirst = (R, near) => [...shuffled(R, near.slice(0, CHOICE)), ...near.slice(CHOICE, TRIES)];

function planner(M, seed, { start, usable, inLoop, abSecs, latest }) {
  const net = roadNet(M);
  const first = M.edges[start];
  const loop = inLoop && loopRoads(net);
  const allowed = (link) => usable[link.to >> 1] && (!loop || loop[link.to]);
  const ways = {
    edges: net.edges,
    out: net.out.map((l) => l.filter(allowed)),
    into: net.into.map((l) => l.filter(allowed)),
  };
  const inside = (k) => usable[k >> 1] && (!loop || loop[k]);
  const stateAfter = (steps) => {
    const st = steps.at(-1);
    if (!st) return net.state(start, 0);
    const e = M.edges[st.out];
    return net.index.get(e) * 2 + (e.oneway || e.na.id === st.node ? 0 : 1);
  };
  const secondsOf = (route) => routeSeconds(M, first, 0, route, abSecs);
  const fits = (route, before) =>
    secondsOf(route) <= latest && countRushed(M, first, route) <= countRushed(M, first, before);
  return { M, net, ways, inside, stateAfter, secondsOf, fits, R: mulberry32((seed * 7723 + 11) | 0), latest };
}

const PARKING_ROOM = 75;
const parkingStreet = (e) =>
  boxStreet(e) &&
  !e.oneway &&
  !e.bay &&
  e.core.len >= PARKING_ROOM &&
  Math.abs(e.poly.turn(e.len / 2 - 20, e.len / 2 + 20)) < 0.1 &&
  roomToPark(e);
export const brakingRoom = (e) => !(e.limit < BRAKING_KMH) && quietStraight(e);
const brakingStreet = (e) => !e.median && brakingRoom({ ...e, oneway: false });
const bothWays = (edges) => edges.flatMap((e) => (e.oneway ? [1] : [1, -1]).map((side) => ({ e, side })));
const directed = (net, list) =>
  list.map(({ e, side, ...rest }) => ({ ...rest, e, side, k: net.index.get(e) * 2 + (side > 0 ? 0 : 1) }));

const metresOf = (M, route) => route.reduce((sum, st) => sum + M.edges[st.out].len, 0);
const taskEdges = (M, route) => {
  const used = new Set([M.role.park, ...route.filter((st) => st.task).map((st) => st.out)]);
  for (const { site } of route) if (site) for (const id of [site.A, site.B, site.S]) used.add(id);
  return used;
};

function legTo(steps, leg, kind, task) {
  if (leg == null) return steps.map((st, k) => (k === steps.length - 1 ? { ...st, task } : st));
  return steps.map((st, k) => ({ ...st, leg, kind, ...(k === steps.length - 1 ? { goal: true, task } : {}) }));
}

function insertAt(plan, legs, k, skip, kind, places) {
  const { ways, R } = plan;
  const before = legs.slice(0, k).flat();
  const [next, ...later] = legs.slice(k + skip);
  const goalAt = next.findIndex((st) => st.goal);
  const goal = goalAt < 0 ? 0 : goalAt;
  const from = plan.stateAfter(before);
  const to = plan.stateAfter(next.slice(0, goal + 1));
  const there = reach(ways, from);
  const back = reach(ways, to, { back: true });
  const old = legs.flat();
  const without = plan.secondsOf([...before, ...next.slice(goal + 1), ...later.flat()]);
  const near = places
    .map((p) => ({ ...p, secs: there.secs[p.k] + back.secs[p.k] }))
    .filter(
      (p) => p.k !== from && p.k !== to && (k || there.secs[p.k] > FIRST_TASK_S) && without + p.secs <= plan.latest,
    )
    .sort((a, b) => a.secs - b.secs);
  for (const place of nearFirst(R, near)) {
    const onward = stepsTo(reach(ways, place.k), to);
    if (!onward.length) continue;
    const { leg, kind: nextKind } = next[goal];
    const arrival = onward.pop();
    const route = [
      ...before,
      ...legTo(stepsTo(there, place.k), leg == null ? null : leg - 0.5, kind, kind),
      ...onward.map((st) => (leg == null ? st : { ...st, leg, kind: nextKind })),
      { ...next[goal], ...arrival },
      ...next.slice(goal + 1),
      ...later.flat(),
    ];
    if (plan.fits(route, old)) return { route, place };
  }
  return null;
}

function onTheRoute(plan, route, kind, places) {
  const { R } = plan;
  const seen = new Map(places.map((p) => [p.k, p]));
  const spots = [];
  route.forEach((st, k) => {
    const way = route.slice(0, k + 1);
    const place = seen.get(plan.stateAfter(way));
    if (place && k > 3 && !st.task && !st.goal && !st.back && plan.secondsOf(way) > FIRST_TASK_S)
      spots.push([k, place]);
  });
  for (const [k, place] of shuffled(R, spots)) {
    const first = route.findIndex((st) => st.leg === route[k].leg);
    const own = legTo(route.slice(first, k + 1), route[k].leg == null ? null : route[k].leg - 0.5, kind, kind);
    const more = [...route.slice(0, first), ...own, ...route.slice(k + 1)];
    if (plan.secondsOf(more) <= plan.latest) return { route: more, place };
  }
  return null;
}

function insertTask(plan, route, kind, list, spendable) {
  const used = taskEdges(plan.M, route);
  const places = directed(plan.net, list).filter(({ e, k }) => plan.inside(k) && !used.has(e.id));
  if (!places.length) return null;
  const passed = onTheRoute(plan, route, kind, places);
  if (passed) return passed;
  const legs = legsOf(route);
  const least = legs.length > MANY_LEGS ? 4 : 1;
  const spots = shuffled(plan.R, [...legs.keys()]);
  for (const skip of plan.secondsOf(route) + BOX_S < plan.latest ? [0, 1] : [1])
    for (const k of spots) {
      if (!skip && k < least) continue;
      if (skip && (legs[k].some((st) => !spendable.includes(st.kind)) || !legs[k + 1])) continue;
      const found = insertAt(plan, legs, k, skip, kind, places);
      if (found) return found;
    }
  return null;
}

function endingAfter(plan, before, places) {
  const { ways, R, latest } = plan;
  const used = taskEdges(plan.M, before);
  const tree = reach(ways, plan.stateAfter(before));
  const near = places
    .filter(({ e, k }) => plan.inside(k) && !used.has(e.id) && tree.secs[k] < Infinity)
    .sort((a, b) => tree.secs[a.k] - tree.secs[b.k]);
  const spare = (NEEDED - tasksOnTheWay(before)) * BOX_S;
  const least = EXAM.shortest - spare - plan.secondsOf(before);
  const farEnough = near.filter(({ k }) => tree.secs[k] >= least);
  for (const place of nearFirst(R, farEnough.length ? farEnough : near)) {
    const steps = stepsTo(tree, place.k);
    const route = [...before, ...legTo(steps, (before.at(-1)?.leg ?? 0) + 1, 'last', 'last')];
    if (steps.length && plan.secondsOf(route) + spare <= latest && plan.fits(route, before)) return { route, place };
  }
  return null;
}

function* drafts(plan, planned, parking) {
  if (endsWithTask(planned)) yield { route: planned };
  const legs = legsOf(planned);
  for (let kept = legs.length; kept > 0; kept--) {
    const dropped = legs[kept];
    if (dropped?.some((st) => !['sight', 'last', 'gb'].includes(st.kind))) return;
    const before = legs.slice(0, kept).flat();
    const ended = !endsWithTask(before) && endingAfter(plan, before, parking);
    if (ended) yield ended;
  }
}

function moreTasks(plan, planned, lists, spendable) {
  let route = planned;
  const added = [];
  for (const [kind, list] of lists) {
    if (tasksOnTheWay(route) >= NEEDED) break;
    if (route.some((st) => st.task === kind)) continue;
    const more = insertTask(plan, route, kind, list, spendable);
    if (!more) continue;
    route = more.route;
    added.push([kind, more.place]);
  }
  return { route, added, count: tasksOnTheWay(route) };
}

function bestTrip(plan, planned, parking, lists) {
  let best = { route: planned, added: [], rank: -Infinity };
  for (const draft of drafts(plan, planned, parking))
    for (const spendable of [['sight'], ['sight', 'gb']]) {
      const more = moreTasks(plan, draft.route, lists, spendable);
      const secs = plan.secondsOf(more.route);
      const missing = Math.max(0, EXAM.shortest - secs);
      const rank = more.count * EXAM.max - Math.max(secs, ROOMY_S) - (missing && TOO_SHORT_S + missing);
      if (rank > best.rank) best = { ...more, rank, ending: draft.place };
      if (best.rank === NEEDED * EXAM.max - ROOMY_S) return best;
      if (more.count >= NEEDED) break;
    }
  return best;
}

function hasOnlyPlace(places, e) {
  return places.some((own) => own.e === e && !places.some((q) => q.e !== e && q.angle === own.angle));
}

export function completeTasks(M, seed, { start, usable, inLoop = false, abSecs = 0, moveParking }) {
  const boxes = boxPlaces(M);
  const planned = M.route;
  if (planned.length && (!endsWithTask(planned) || tasksOnTheWay(planned) < NEEDED)) {
    let plan = planner(M, seed, { start, usable, inLoop, abSecs, latest: latestSeconds() });
    const parking = directed(plan.net, bothWays(M.edgeList.filter((e) => parkingStreet(e) && !hasOnlyPlace(boxes, e))));
    const lists = [
      ['box', boxes],
      ['gb', bothWays(M.edgeList.filter(brakingStreet))],
      ['box', boxes],
    ];
    let result = bestTrip(plan, planned, parking, lists);
    if (tasksOnTheWay(result.route) < NEEDED) {
      plan = planner(M, seed, { start, usable, inLoop, abSecs, latest: longestSeconds() });
      result = bestTrip(plan, planned, parking, lists);
    }
    if (result.ending) moveParking(result.ending.e, result.ending.side);
    for (const [kind, place] of result.added)
      if (kind === 'box') placeBoxes(place);
      else M.role.gb = place.e.id;
    const { route } = result;
    if (route !== planned) {
      const done = route.filter((st) => st.task).map((st) => (st.task === 'last' ? 'park' : st.task));
      Object.assign(M.info.route, {
        min: +(plan.secondsOf(route) / 60).toFixed(1),
        km: +(M.info.route.km + (metresOf(M, route) - metresOf(M, planned)) / 1000).toFixed(1),
        tags: [...new Set([...M.info.route.tags.filter((tag) => tag !== 'rev' || done.includes(tag)), ...done])],
      });
      M.route = route;
    }
  }
  placePracticeBoxes(M, boxes, {
    tasks: taskEdges(M, M.route),
    route: new Set(M.route.map((st) => st.out)),
    home: M.edges[start].poly.at(M.edges[start].len / 2),
  });
  M.role.boxes = M.edgeList.filter((e) => e.bay?.boxes).map((e) => e.id);
}
