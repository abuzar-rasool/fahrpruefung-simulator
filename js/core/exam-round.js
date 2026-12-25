import { EXAM, TASK_S, Trip, outsideSeconds, reach, roadSeconds, stepOf, stepsTo } from './exam-route.js';
import { isOutside } from './town-limits.js';
import { boxPlaces } from './bays.js';
import { countRushed } from './lane-choice.js';
import { addAll, hyp } from './util.js';

export const ROUND = {
  target: [23.5 * 60, 26.5 * 60],
  latest: 26 * 60,
  share: [0.4, 0.55],
  town: 900,
  homeReach: 500,
  homeFar: 1200,
  outsideCost: 0.3,
  detours: 0.6,
  mood: 4,
  loose: 0.8,
  sights: 6,
  turns: 12,
  tries: 24,
  chosen: 0.3,
  fair: 0.25,
  unwanted: 8,
  choosy: 16,
  ends: 4,
  loops: 4,
  worthwhile: 25,
  hop: 60,
  again: 60,
  wayBack: 6,
  onTheWay: 2,
  braking: 30,
};

const BOX_S = 60;
const secondsFor = (task) => TASK_S[task] ?? BOX_S;

export const knowsTown = (M) => M.edgeList.some((e) => e.outside);

function sumAlong(tree, value) {
  const sums = new Float64Array(tree.via.length).fill(-1);
  sums[tree.from] = 0;
  const other = (link, k) => (link.to === k ? link.from : link.to);
  for (let k = 0; k < sums.length; k++) {
    if (sums[k] >= 0 || !tree.via[k]) continue;
    const chain = [];
    let at = k;
    while (sums[at] < 0) {
      chain.push(at);
      at = other(tree.via[at], at);
    }
    for (const q of chain.reverse()) {
      sums[q] = sums[at] + value(tree.via[q]);
      at = q;
    }
  }
  return sums;
}

export function planRound(ctx) {
  const { M, net, ways, R, from, first, quiet, parking, corners, things, district, autobahn, usable } = ctx;
  const { edges } = net;
  const home = edges[from >> 1].poly.at(edges[from >> 1].len / 2);
  const gapHome = (k) => {
    const p = edges[k >> 1].poly.at(edges[k >> 1].len / 2);
    return hyp(p.x - home.x, p.z - home.z);
  };
  const near = (places) => {
    const close = places.filter(([k]) => gapHome(k) <= ROUND.homeReach);
    return close.length > 1 ? close : places.filter(([k]) => gapHome(k) <= ROUND.homeFar);
  };
  const boxes = boxPlaces(M).flatMap((place) => {
    const k = net.index.get(place.e) * 2 + (place.side > 0 ? 0 : 1);
    return usable[k >> 1] ? [[k, place]] : [];
  });
  const fastEnough = quiet.filter(([k]) => !(edges[k >> 1].limit < ROUND.braking));
  const tasks = { gb: fastEnough, turn: corners.length > 1 ? corners : [], box: boxes };
  const ends = { last: near(parking), rev: near(corners) };
  const outside = (link) => {
    const there = roadSeconds(link.c.out);
    return (isOutside(link.c.out) ? there : 0) + (isOutside(edges[link.from >> 1]) ? link.secs - there : 0);
  };
  const abSecs = autobahn ? autobahn.secs - roadSeconds(edges[autobahn.end >> 1]) : 0;
  const outsideOf = (steps) => outsideSeconds(M, edges[from >> 1], steps, abSecs);
  const oneOf = (list) => list[Math.floor(R() * list.length)];
  const mixed = (list) =>
    list
      .map((item) => [R(), item])
      .sort((a, b) => a[0] - b[0])
      .map(([, item]) => item);
  const merged = (trees) => {
    const size = net.edges.length * 2;
    const pick = Int32Array.from({ length: size }, (_, k) =>
      trees.reduce((least, tree, i) => (tree.dist[k] < trees[least].dist[k] ? i : least), 0),
    );
    const all = (what) => Float64Array.from(pick, (i, k) => trees[i][what][k]);
    return { dist: all('dist'), secs: all('secs'), out: all('out'), goal: Array.from(pick, (i) => trees[i].from) };
  };
  const homeFrom = (places, factor) =>
    merged(
      places.slice(0, ROUND.ends).map(([k]) => {
        const cost = (link) => link.secs * (isOutside(link.c.out) ? factor : 1);
        const tree = reach(ways, k, { cost, back: true });
        return { ...tree, out: sumAlong(tree, outside) };
      }),
    );
  const possible = ['last', 'rev'].filter((kind) => ends[kind].length);
  if (!possible.length) return null;
  const homes = Object.fromEntries(
    possible.map((kind) => [
      kind,
      { straight: homeFrom(ends[kind], 1), country: homeFrom(ends[kind], ROUND.outsideCost) },
    ]),
  );

  const streets = [...new Set(edges.filter((e) => e.outside).map((e) => e.street))];
  const chosen = new Set(streets.filter(() => R() < ROUND.chosen));

  const draft = (choosy) => {
    const wanted = (e) => !choosy || chosen.has(e.street);
    const liking = new Map();
    const wander = Float64Array.from(edges, (e) => {
      if (!liking.has(e.street)) liking.set(e.street, 1 + ROUND.mood * R() ** 2);
      return (0.75 + ROUND.detours * R()) * (e.outside ? liking.get(e.street) * (wanted(e) ? 1 : ROUND.unwanted) : 1);
    });
    const trip = new Trip(net, ways, wander, from);
    const driven = new Uint8Array(edges.length * 2);
    let noted = 0;
    const cost = (link) => {
      for (; noted < trip.steps.length; noted++) {
        const { node, out } = trip.steps[noted];
        const e = M.edges[out];
        driven[net.index.get(e) * 2 + (e.na.id === node ? 0 : 1)] = 1;
      }
      const again = driven[link.to] ? ROUND.again : driven[link.to ^ 1] ? ROUND.wayBack : 0;
      return link.secs * wander[link.to >> 1] + again;
    };
    trip.cost = cost;
    const target = ROUND.target[0] + (ROUND.target[1] - ROUND.target[0]) * R();
    const ending = possible.length > 1 && R() < EXAM.revShare ? 'rev' : possible[0];
    const { straight, country: scenic } = homes[ending];
    const toDo = mixed(Object.keys(tasks).filter((task) => tasks[task].length)).slice(0, ROUND.onTheWay);
    const early = R() < 0.5 ? toDo.splice(0, 1) : [];
    const waiting = mixed(things).slice(0, ROUND.sights);
    if (first != null) {
      if (trip.look(first).dist[first] === Infinity) return null;
      trip.go('town', first);
    }
    const tasksLeft = () => toDo.concat(early).reduce((sum, task) => sum + secondsFor(task) + ROUND.hop, 0);
    const room = () => target - trip.secs - TASK_S[ending] - ROUND.hop;

    const outsideSoFar = () => outsideOf(trip.steps);
    const visit = (places, limit, ahead = straight) => {
      const tree = trip.look();
      const best = new Map();
      for (const place of places) {
        const [k] = place;
        if (
          k === tree.from ||
          k >> 1 === trip.gb ||
          edges[k >> 1] === trip.box?.e ||
          tree.secs[k] + ahead.secs[k] > limit
        )
          continue;
        const d = (tree.dist[k] + ahead.dist[k]) * (1 + 0.3 * R());
        if (d < (best.get(k >> 1)?.d ?? Infinity)) best.set(k >> 1, { d, place });
      }
      const picks = [...best.values()].sort((a, b) => a.d - b.d).slice(0, EXAM.choice);
      return picks.length ? oneOf(picks).place : null;
    };
    const doTask = (task, limit, ahead) => {
      const place = visit(tasks[task], limit - secondsFor(task), ahead);
      if (!place) return false;
      const [k, site] = place;
      if (task === 'gb') {
        trip.go('gb', k, { task });
        trip.gb = k >> 1;
      } else if (task === 'box') {
        trip.go('box', k, { task });
        trip.secs += BOX_S;
        trip.box = site;
      } else {
        trip.go('turn', k, { task, site }, [{ node: site.node, out: site.A, back: true }], k ^ 1);
        trip.turn = site;
      }
      return true;
    };
    const roomForSights = () => {
      const end = trip.secs + tasksLeft() + TASK_S[ending];
      const enough = Math.max(EXAM.shortest, outsideSoFar() / ROUND.share[0]);
      return Math.min(room() - tasksLeft(), enough - end + ROUND.hop);
    };
    const see = ({ tag, places }, limit) => {
      const place = visit(places, limit);
      if (!place) return false;
      const [k, next] = place;
      const link = next == null ? null : net.out[k].find((q) => q.to === next);
      if (link) trip.go('sight', k, {}, [stepOf(link)], next, link.secs);
      else trip.go('sight', k);
      trip.tags.push(tag);
      return true;
    };

    const onCountry = (link) => cost(link) * (isOutside(link.c.out) ? ROUND.outsideCost : 1);
    const country = () => reach(ways, trip.at, { cost: onCountry });
    const onTheWay = (tasks) => {
      while (tasks.length) {
        trip.tree = country();
        if (!doTask(tasks[0], room() - tasksLeft() + secondsFor(tasks[0]) + ROUND.hop, scenic)) return;
        tasks.shift();
      }
    };
    onTheWay(early);
    addAll(toDo, early.splice(0));
    if (district && R() < 0.5) see(district, room() * 0.4);

    const spare = () => room() - tasksLeft();
    const out = country();
    let run = null;
    if (autobahn) {
      const secs = out.secs[autobahn.start] + autobahn.secs + straight.secs[autobahn.end];
      if (secs <= spare()) run = autobahn;
    }
    if (run) {
      trip.tree = out;
      trip.go('fast', run.start, {}, run.steps, run.end, run.secs);
      trip.fast = run;
    } else {
      const fresh = (link) => (driven[link.to] ? 0 : outside(link));
      const want = (ROUND.share[0] + (ROUND.share[1] - ROUND.share[0]) * R()) * target;
      for (let loop = 0; loop < ROUND.loops; loop++) {
        const way = loop ? country() : out;
        const gone = sumAlong(way, fresh);
        const had = outsideSoFar();
        const straightOn = loop ? had + scenic.out[trip.at] : 0;
        const turns = [];
        for (let k = 0; k < gone.length; k++) {
          if (!usable[k >> 1] || !edges[k >> 1].outside || driven[k] || !wanted(edges[k >> 1])) continue;
          if (way.secs[k] + scenic.secs[k] > spare()) continue;
          const worth = Math.min(want, had + gone[k] + scenic.out[k]);
          if (worth > straightOn + ROUND.worthwhile) turns.push({ k, worth });
        }
        if (!turns.length) break;
        turns.sort((a, b) => b.worth - a.worth);
        const byStreet = new Map();
        for (const turn of turns) {
          const { street } = edges[turn.k >> 1];
          if (!byStreet.has(street)) byStreet.set(street, turn);
          if (byStreet.size >= ROUND.turns) break;
        }
        const most = turns[0].worth;
        const { k } = oneOf([...byStreet.values()].filter((turn) => turn.worth >= most * ROUND.loose));
        trip.tree = way;
        trip.go('fast', k);
      }
      if (!trip.steps.some((st) => st.kind === 'fast')) return null;
      trip.fast = { secs: 0, metres: 0 };
    }
    onTheWay(toDo);
    const back = country();
    const goal = scenic.goal[trip.at];
    const lastOutside = stepsTo(back, goal).findLastIndex((st) => M.edges[st.out].outside);
    if (lastOutside >= 0) {
      let at = goal;
      for (let n = stepsTo(back, goal).length - 1; n > lastOutside; n--) at = back.via[at].from;
      if (at !== trip.at && back.secs[at] + straight.secs[at] <= spare()) {
        trip.tree = back;
        trip.go('fast', at);
      }
    }

    if (district && !trip.steps.some((st) => st.kind === 'sight')) see(district, roomForSights());
    while (toDo.length) {
      if (waiting.length) see(waiting.pop(), roomForSights());
      if (!doTask(toDo.shift(), room())) return null;
    }
    while (waiting.length) see(waiting.pop(), roomForSights());

    const tree = trip.look();
    const taken = trip.turn ? [trip.turn.A, trip.turn.B, trip.turn.S] : [];
    const finish = ends[ending].filter(
      ([k, site]) =>
        k !== tree.from &&
        k >> 1 !== trip.gb &&
        edges[k >> 1] !== trip.box?.e &&
        (ending === 'rev' ? site.node !== trip.turn?.node : !taken.includes(edges[k >> 1].id)) &&
        trip.secs + tree.secs[k] + TASK_S[ending] <= ROUND.latest,
    );
    if (!finish.length) return null;
    const [k, site] = oneOf(finish.sort((a, b) => tree.secs[a[0]] - tree.secs[b[0]]).slice(0, 6));
    trip.go('last', k, ending === 'rev' ? { task: 'rev', site } : { task: 'last' });
    if (ending === 'rev') trip.rev = site;
    else trip.park = { edge: edges[k >> 1], side: k & 1 ? -1 : 1 };
    trip.metres = trip.steps.reduce((sum, st) => sum + M.edges[st.out].len, 0) + (trip.fast.metres || 0);
    return trip;
  };

  const metresOf = (trip, counts) =>
    trip.steps.reduce((sum, st) => sum + (counts(M.edges[st.out]) ? M.edges[st.out].len : 0), 0);
  const shareOf = (trip) => outsideOf(trip.steps) / trip.secs;
  let best = null;
  for (let at = 1; at <= ROUND.tries; at++) {
    const trip = draft(at <= ROUND.choosy);
    if (!trip || trip.secs < EXAM.shortest || trip.secs > ROUND.latest) continue;
    if (metresOf(trip, (e) => e.kind === 'zone') < EXAM.zone) continue;
    if (metresOf(trip, (e) => !isOutside(e) && e.limit === 50) < ROUND.town) continue;
    if (countRushed(M, edges[from >> 1], trip.steps)) continue;
    const share = shareOf(trip);
    if (!best || share > best.share) best = Object.assign(trip, { drafts: at, share });
    if (share >= (at <= ROUND.choosy ? ROUND.fair : ROUND.share[0])) return trip;
  }
  return best;
}
