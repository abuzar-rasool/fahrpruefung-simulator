import { autobahnSeconds, isCountryRoad } from '../core/exam-route.js';
import { brakingRoom } from '../core/exam-tasks.js';
import { cornerSites } from '../core/map.js';
import { openRoads } from '../core/open-roads.js';
import { onRing, ringExit, ringPart } from '../core/roundabouts.js';
import { hyp } from '../core/util.js';
import { whereabouts } from '../core/whereabouts.js';
import { laneWindow } from './lane-window.js';
import { connFrom, fromRight, opposite, otherArms } from './situations.js';
import { vanSpots } from './street-events.js';
import { parkedOn } from './traffic.js';

const RUN_UP = { least: 95, wish: 130, junction: 25, edge: 6, spare: 40 };
const AFTER = { junction: 60, zebra: 45, narrow: 45, country: 60 };
const ONWARD = 330;
const QUIET = 100;
const COUNTRY = { limit: 70, run: 320, runUp: 240 };
const BOX_RUN_UP = 65;
const LANE_ROOM = 110;
const CRAMPED = 30;
const LANE_CHANGE = { before: 60, speed: 12 };
const RING = { exits: 3, edges: 9 };
const SPREAD = 140;
const MOST = 24;
const PACE = { town: 7, country: 14 };
const WAITS = 15;
const TASK_S = { gb: 25, turn: 60, rev: 60, park: 60, box: 75 };
const AB = { rampRun: 440, straight: 45, bend: 0.06, mainRun: 1170, merged: 250, left: 90, speed: 105 / 3.6, mean: 27 };

const laneOf = (net, k) => net.edges[k >> 1].lane[k & 1];
const stepOf = ({ c }) => ({ node: c.node.id, out: c.out.id });
const drivable = (e) => !(e.private || e.cut || e.closed || e.closure || e.lot || e.dead || e.noAI || e.vb);
const isStreet = (e) => drivable(e) && !e.levels && !/ramp|motorway/.test(e.kind);

const calm = ({ c }) => (c.node.type === 'pass' ? 0 : c.node.prio.includes(c.in.id) ? 1 : 2);

function lineThrough(roads, k0, links, { from, runUp = RUN_UP.wish, onward = ONWARD, turnIn = false, may = isStreet }) {
  const { net, loop } = roads;
  const legs = [{ k: k0, via: null }, ...links.map((via) => ({ k: via.to, via }))];
  const used = new Set(legs.map(({ k }) => k >> 1));
  const open = (k) => !used.has(k >> 1) && loop[k] && may(net.edges[k >> 1]);
  for (let need = runUp + RUN_UP.spare - from; need > 0;) {
    const via = net.into[legs[0].k]
      .filter((q) => (turnIn || q.c.turn === 'straight') && !q.c.closed && open(q.from))
      .sort((a, b) => calm(a) - calm(b) || laneOf(net, b.from).len - laneOf(net, a.from).len)[0];
    if (!via) break;
    legs[0].via = via;
    legs.unshift({ k: via.from, via: null });
    used.add(via.from >> 1);
    need -= laneOf(net, via.from).len + via.c.poly.len;
  }
  for (let left = onward; left > 0;) {
    const via = net.out[legs.at(-1).k].find((q) => q.c.turn === 'straight' && !q.c.closed && open(q.to));
    if (!via) break;
    legs.push({ k: via.to, via });
    used.add(via.to >> 1);
    left -= laneOf(net, via.to).len + via.c.poly.len;
  }
  let at = 0;
  for (let i = legs.findIndex(({ k }) => k === k0); i > 0; i--)
    at -= legs[i].via.c.poly.len + laneOf(net, legs[i - 1].k).len;
  for (const leg of legs) {
    if (leg.via) at += leg.via.c.poly.len;
    leg.at = at;
    leg.len = laneOf(net, leg.k).len;
    at += leg.len;
  }
  return legs;
}

function nearestOn(legs, metre, room) {
  let best = null;
  legs.forEach((leg, i) => {
    const [lo, hi] = room(leg, legs[i + 1]);
    if (hi < lo) return;
    const at = Math.min(hi, Math.max(lo, metre));
    if (!best || Math.abs(at - metre) < Math.abs(best.at - metre)) best = { i, at, s: at - leg.at };
  });
  return best;
}

const roomToStart = (leg, next) => [
  leg.at + RUN_UP.edge,
  leg.at + leg.len - (next && next.via.c.node.type !== 'pass' ? RUN_UP.junction : RUN_UP.edge),
];
const roomToStop = (leg) => [leg.at + 4, leg.at + leg.len - 4];

function placeOn(roads, legs, { from, to, after, runUp = RUN_UP.wish, least = RUN_UP.least }) {
  const { net } = roads;
  const start = nearestOn(legs, from - runUp, (leg, next) =>
    onRing(net.edges[leg.k >> 1]) ? [0, -1] : roomToStart(leg, next),
  );
  const finish = nearestOn(legs, to + after, roomToStop);
  if (!start || !finish || from - start.at < least || finish.at < to + after / 2) return null;
  if (legs.slice(start.i, finish.i + 1).some(cramped(net))) return null;
  const at = (i) => net.edges[legs[i].k >> 1];
  const e = at(start.i);
  const q = laneOf(net, legs[start.i].k).at(start.s);
  return {
    spot: {
      edgeId: e.id,
      dir: legs[start.i].k & 1,
      s: start.s,
      x: q.x,
      z: q.z,
      h: Math.atan2(q.dz, q.dx),
      street: e.street || '',
      plan: legs.slice(start.i + 1).map((leg) => stepOf(leg.via)),
    },
    way: legs.slice(start.i, finish.i + 1).map((leg) => net.edges[leg.k >> 1].id),
    finish: { edge: at(finish.i).id, dir: legs[finish.i].k & 1, s: finish.s },
    metres: Math.round(finish.at - start.at),
    quiet: legs.at(-1).at + legs.at(-1).len - finish.at,
  };
}

function junctionPlace(roads, k, links, more = {}) {
  const { net } = roads;
  const from = laneOf(net, k).len;
  const legs = lineThrough(roads, k, links, { from, ...more });
  const last = legs.find((leg) => leg.via === links.at(-1));
  return placeOn(roads, legs, { from, to: last.at, after: AFTER.junction, ...more });
}

const cramped = (net) => (leg, i, legs) => {
  const { lanes, core } = net.edges[leg.k >> 1];
  return i > 0 && i < legs.length - 1 && lanes?.[leg.k & 1]?.length > 1 && core.len < CRAMPED;
};

const nodeName = (e, n) => {
  const cross = whereabouts(e, e.nb === n ? e.len : 0, 60)?.cross;
  return cross ? [`${e.street}, Ecke ${cross}`, `${e.street}, corner of ${cross}`] : [e.street, e.street];
};
const roadName = (e, s) => {
  const { cross } = whereabouts(e, s) || {};
  return cross ? [`${e.street}, nahe ${cross}`, `${e.street}, near ${cross}`] : [e.street, e.street];
};

function eachTurn(roads, visit) {
  const { net, loop } = roads;
  const found = [];
  net.out.forEach((links, k) => {
    const e = net.edges[k >> 1];
    if (!loop[k] || !isStreet(e) || !e.street || !laneOf(net, k)) return;
    for (const link of links) {
      if (!loop[link.to] || link.c.closed || !isStreet(link.c.out)) continue;
      const made = visit({ k, e, link, c: link.c, n: link.c.node });
      if (!made) continue;
      const place = junctionPlace(roads, k, made.links || [link], made);
      if (place)
        found.push({
          site: link.c.node.id,
          x: link.c.node.x,
          z: link.c.node.z,
          name: nodeName(e, link.c.node),
          ...made,
          ...place,
        });
    }
  });
  return found;
}

const mustYield = (n, e) => n.type === 'prio' && n.prio.length > 0 && !n.prio.includes(e.id);
const hasPriority = (n, e) => n.type === 'prio' && n.prio.includes(e.id);

const leftTurns = (roads) =>
  eachTurn(roads, ({ e, c, n }) => {
    if (c.turn !== 'left' || ringPart(c)) return null;
    const kind = hasPriority(n, e) ? 'prio' : n.type === 'light' && !n.arrows ? 'light' : null;
    const oncoming = otherArms(n, c.ai).some((o) => opposite(c.ai, o) && connFrom(n, o, 'straight'));
    return kind && oncoming ? { kind, stage: { node: n.id, ids: ['leftOncoming'] } } : null;
  });

const rightTurns = (roads) =>
  eachTurn(roads, ({ e, c, n }) => {
    if (c.turn !== 'right' || ringPart(c) || !c.out.sw || !(n.type === 'light' || hasPriority(n, e))) return null;
    if (e.bike) return { kind: 'bike', stage: { node: n.id, ids: ['bikeRight'] } };
    return c.out.zebra == null ? { kind: 'walker', stage: { node: n.id, ids: ['turnPeds'] } } : null;
  });

const rightOfWay = (roads) =>
  eachTurn(roads, ({ c, n }) => {
    if (n.type !== 'rvl' || c.turn === 'right') return null;
    const busy = otherArms(n, c.ai).some((o) => fromRight(c.ai, o) && !o.e.dead);
    return busy ? { kind: c.turn, stage: { node: n.id, ids: ['rvlLeftOncoming', 'rvlBoth', 'rvlRight'] } } : null;
  });

function ringWays(net, link) {
  const ways = [];
  for (let path = [link]; path.length < RING.edges && ways.length < RING.exits;) {
    const next = net.out[path.at(-1).to];
    const leave = next.find((q) => ringPart(q.c) === 'leave' && !q.c.closed);
    if (leave && isStreet(leave.c.out)) ways.push([...path, leave]);
    const round = next.find((q) => ringPart(q.c) === 'round');
    if (!round || path.some((q) => q.to === round.to)) break;
    path = [...path, round];
  }
  return ways;
}
function roundabouts(roads) {
  const rings = [0, 1, 2].flatMap((exit) =>
    eachTurn(roads, ({ e, c, link }) => {
      if (ringPart(c) !== 'enter') return null;
      const links = ringWays(roads.net, link)[exit];
      const out = links?.at(-1).c.out;
      if (!out || out.na === e.na || out.nb === e.nb || out.na === e.nb || out.nb === e.na) return null;
      return roads.loop[links.at(-1).to] ? { kind: 'exit' + ringExit(links.map(stepOf), e), links } : null;
    }),
  );
  const small = eachTurn(roads, ({ c, n }) => (n.type === 'roundabout' && c.in !== c.out ? { kind: c.turn } : null));
  return [...rings, ...small];
}

const giveWay = (roads) =>
  eachTurn(roads, ({ e, c, n }) => {
    if (ringPart(c)) return null;
    const stop = n.stop.includes(e.id);
    if (!stop && !mustYield(n, e)) return null;
    return { kind: stop ? 'stop' : 'yield', stage: { node: n.id, ids: ['sideRoadBothWays'] } };
  });

const turnLanes = (roads) =>
  eachTurn(roads, ({ e, c, n }) => {
    if (n.type !== 'light' || !(c.appr || c.lead) || e.core.len < LANE_ROOM) return null;
    const learner = { e, dir: c.inIdx, ln: 0, inTL: false, ind: 0, apDist: LANE_CHANGE.before, v: LANE_CHANGE.speed };
    if (laneWindow(learner, c)?.late) return null;
    return { kind: c.turn };
  });

function onRoads(roads, visit) {
  const { net, loop } = roads;
  return net.edges.flatMap((e, j) =>
    [0, 1].flatMap((dir) => {
      const k = j * 2 + dir;
      return loop[k] && isStreet(e) && e.street && laneOf(net, k) ? visit({ k, e, dir, lane: laneOf(net, k) }) : [];
    }),
  );
}
const laneMetre = (e, dir, s) => (dir ? e.len - e.trimB - s : s - e.trimA);

function stretch(roads, { k, e }, { from, to = from, after, ...more }) {
  const legs = lineThrough(roads, k, [], { from, ...more });
  const place = placeOn(roads, legs, { from, to, after, ...more });
  if (!place) return [];
  const p = laneOf(roads.net, k).at(from);
  return { site: e.id, x: p.x, z: p.z, name: roadName(e, e.poly.project(p.x, p.z).s), ...more, ...place };
}

const zebras = (roads) =>
  onRoads(roads, (road) => {
    if (road.e.zebra == null) return [];
    const from = laneMetre(road.e, road.dir, road.e.zebra);
    const stage = { zebra: road.e.id, ahead: 50 };
    return stretch(roads, road, { kind: road.e.zebraNear ? 'corner' : 'open', from, after: AFTER.zebra, stage });
  });

function narrows(roads) {
  return onRoads(roads, (road) => {
    const { e, dir, lane } = road;
    if (e.narrow && !e.narrow.live) {
      if (dir !== (e.narrow.side < 0 ? 1 : 0)) return [];
      const ends = [e.narrow.s0, e.narrow.s1].map((s) => laneMetre(e, dir, s)).sort((a, b) => a - b);
      const kind = e.narrow.site ? 'site' : e.narrow.van ? 'van' : 'narrow';
      return stretch(roads, road, { kind, from: ends[0], to: ends[1], after: AFTER.narrow });
    }
    if (lane.len < RUN_UP.least) return [];
    const spots = vanSpots(e, dir, parkedOn(e));
    const best = spots.sort((a, b) => Math.abs(a.s - lane.len / 2) - Math.abs(b.s - lane.len / 2))[0];
    if (!best) return [];
    const { s } = best;
    return stretch(roads, road, { kind: 'van', from: s, after: AFTER.narrow, stage: { van: { edge: e.id, dir, s } } });
  });
}

function countryRoads(roads) {
  const { net } = roads;
  const fast = (k) => isCountryRoad(net.edges[k >> 1]);
  const straightOn = (list, key) => list.find((q) => q.c.turn === 'straight' && !q.c.closed && roads.loop[q[key]]);
  return onRoads(roads, (road) => {
    const { k, e, lane } = road;
    if (!fast(k)) return [];
    const came = straightOn(net.into[k], 'from');
    const goes = straightOn(net.out[k], 'to');
    const found = [];
    const site = e.street + '|';
    if (came && !fast(came.from) && isStreet(came.c.in))
      found.push(
        stretch(roads, road, {
          kind: 'out',
          from: 0,
          to: COUNTRY.run,
          after: AFTER.country,
          onward: COUNTRY.run + ONWARD,
        }),
      );
    if (goes && !fast(goes.to) && isStreet(goes.c.out))
      found.push(
        stretch(roads, road, {
          kind: 'in',
          from: lane.len,
          after: 90,
          runUp: COUNTRY.runUp + 60,
          least: COUNTRY.runUp,
        }),
      );
    if (came && goes && fast(came.from) && fast(goes.to))
      found.push(
        stretch(roads, road, {
          kind: 'on',
          from: lane.len,
          after: 200,
          runUp: COUNTRY.runUp + 60,
          least: COUNTRY.runUp,
        }),
      );
    return found.flat().map((place) => ({ ...place, site: site + place.kind }));
  });
}

function taskPlace(roads, kind, k, step, more = {}) {
  const { net } = roads;
  const e = net.edges[k >> 1];
  const via = net.into[k]
    .filter((q) => !q.c.closed && roads.loop[q.from] && isStreet(q.c.in) && !ringPart(q.c))
    .sort((a, b) => laneOf(net, b.from).len - laneOf(net, a.from).len)[0];
  if (!via || !e.street) return [];
  const place = junctionPlace(roads, via.from, [via], { least: 45, runUp: 90 });
  if (!place) return [];
  const plan = place.spot.plan;
  const at = plan.findIndex((st) => st.node === via.c.node.id && st.out === e.id);
  const own = [...plan.slice(0, at), { ...plan[at], task: kind === 'park' ? 'last' : kind, ...step }];
  const middle = e.poly.at(e.len / 2);
  return {
    kind,
    site: e.id,
    x: middle.x,
    z: middle.z,
    name: roadName(e, e.len / 2),
    ...place,
    spot: { ...place.spot, plan: [...own, ...(more.then || plan.slice(at + 1))] },
    metres: 0,
    task: kind,
    way: place.way.slice(0, place.way.indexOf(e.id) + 1),
    quiet: ONWARD,
  };
}

function boxPlace(e) {
  if (!e.street || !drivable(e)) return [];
  const { side, s0, s1 } = e.bay;
  const dir = side > 0 ? 0 : 1;
  const middle = e.poly.at((s0 + s1) / 2);
  const lane = e.lane[dir];
  const s = Math.max(RUN_UP.edge, lane.project(middle.x, middle.z).s - BOX_RUN_UP);
  const q = lane.at(s);
  return {
    kind: 'box',
    site: e.id,
    x: middle.x,
    z: middle.z,
    name: roadName(e, (s0 + s1) / 2),
    spot: { edgeId: e.id, dir, s, x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), street: e.street, plan: [] },
    stage: { box: e.id },
    metres: 0,
    task: 'box',
    way: [e.id],
    finish: { edge: e.id, dir, s },
    quiet: ONWARD,
  };
}

function basicTasks(roads) {
  const { net, loop } = roads;
  const M = net.M;
  const quiet = onRoads(roads, ({ k, e }) => (brakingRoom(e) ? taskPlace(roads, 'gb', k) : []));
  const corners = cornerSites(M).flatMap((site) => {
    const k = net.state(site.A, site.ai);
    if (!loop[k] || !loop[k ^ 1]) return [];
    return [
      taskPlace(roads, 'turn', k, { site }, { then: [{ node: site.node, out: site.A, back: true }] }),
      taskPlace(roads, 'rev', k, { site }, { then: [] }),
    ].flat();
  });
  const bay = M.edges[M.role.park]?.bay;
  const parking = bay?.gap
    ? taskPlace(roads, 'park', net.state(M.role.park, bay.side > 0 ? 0 : 1), {}, { then: [] })
    : [];
  const boxes = (M.role.boxes || []).flatMap((id) => boxPlace(M.edges[id]));
  return [...quiet, ...corners, ...[parking].flat(), ...boxes];
}

function exitName(M, ref) {
  const { exits, junctions = [] } = M.ab.T;
  const away = ([x, z]) => hyp(x - exits[ref][0], z - exits[ref][1]);
  return junctions.filter((q) => q[2] === ref).sort((p, q) => away(p) - away(q))[0]?.[3] || '';
}
function beforeBend(lane, latest) {
  for (let s = Math.min(lane.len - RUN_UP.edge, latest); s >= RUN_UP.edge; s -= 2)
    if (lane.len - s >= AB.straight && Math.abs(lane.turn(s, s + AB.straight)) < AB.bend) return s;
  return null;
}
function rampLegs(net, C) {
  const legs = [];
  const seen = new Set();
  const walk = (k, legsSoFar, metres) => {
    const back = net.into[k].filter(
      (q) => q.c.turn === 'straight' && !q.c.closed && !seen.has(q.from) && !mustYield(q.c.node, q.c.in),
    );
    const s = beforeBend(laneOf(net, legsSoFar[0].k), metres - AB.rampRun);
    if (s != null || !back.length) {
      if (metres >= 200) legs.push({ legs: legsSoFar, metres, s: s ?? RUN_UP.edge });
      return;
    }
    for (const q of back) {
      seen.add(q.from);
      walk(
        q.from,
        [{ k: q.from, via: null }, { ...legsSoFar[0], via: q }, ...legsSoFar.slice(1)],
        metres + laneOf(net, q.from).len + q.c.poly.len,
      );
    }
  };
  const first = net.state(C.roles.abEntryRamp, 0);
  walk(first, [{ k: first, via: null }], laneOf(net, first).len);
  return legs;
}

function onChain(M, C, metre) {
  let at = 0;
  for (const id of C.spec.chain) {
    const e = M.edges[id];
    if (metre < at + e.len) return { edge: id, dir: 0, s: Math.max(4, metre - at - e.trimA) };
    at += e.len;
  }
  return null;
}
const chainTo = (M, C, metre) => C.spec.chain.slice(0, C.spec.chain.indexOf(onChain(M, C, metre).edge) + 1);

function autobahn(roads) {
  const { net } = roads;
  const M = net.M;
  if (!M.ab?.list?.main) return [];
  const found = [];
  const entered = new Set();
  for (const [name, C] of Object.entries(M.ab.list)) {
    const [entry, exit] = [C.roles.abEntry, C.roles.abExit].map((id) => M.nodes[id]);
    const refs = Object.entries(C.spec.exits).sort((a, b) => a[1] - b[1]);
    const [[inRef, sIn], [outRef, sOut]] = refs;
    const [inName, outName] = [exitName(M, inRef), exitName(M, outRef)];
    const ramp = M.edges[C.roles.exitRamp];
    const abStep = { node: C.roles.abEntry, out: ramp.id, ab: true };
    const outEnd = { edge: ramp.id, dir: 0, s: AB.left };
    const leaving = [...chainTo(M, C, sOut - 5), ramp.id];
    const onMain = C.spec.decel[0] - AB.mainRun;
    const q = C.frame.world(onMain, C.spec.laneE[0]);
    const base = { ab: name, quiet: ONWARD };
    if (onMain > (C.spec.accel ? C.spec.accel[1] : sIn) + 100)
      found.push({
        ...base,
        kind: 'leave',
        site: 'out' + exit.id,
        x: exit.x,
        z: exit.z,
        name: [`${M.ab.ref}, Ausfahrt ${outName}`, `${M.ab.ref}, exit ${outName}`],
        spot: {
          ab: name,
          at: onMain,
          v: AB.speed,
          x: q.x,
          z: q.z,
          h: C.frame.worldHeading(onMain, 0),
          street: M.ab.ref,
          plan: [abStep],
        },
        way: leaving,
        finish: outEnd,
        metres: Math.round(sOut - onMain + AB.left),
      });
    const merged = (C.spec.accel ? C.spec.accel[1] : sIn) + AB.merged;
    const secs = autobahnSeconds({ on: true, ...C.spec, exits: { [inRef]: sIn } });
    rampLegs(net, C).forEach(({ legs, metres, s }, side) => {
      const lane = laneOf(net, legs[0].k);
      const p = lane.at(s);
      const spot = {
        ab: name,
        edgeId: net.edges[legs[0].k >> 1].id,
        dir: legs[0].k & 1,
        s,
        hold: true,
        x: p.x,
        z: p.z,
        h: Math.atan2(p.dz, p.dx),
        street: M.ab.ref,
        plan: [...legs.slice(1).map((leg) => stepOf(leg.via)), abStep],
      };
      const ramps = legs.map((leg) => net.edges[leg.k >> 1].id);
      const joinKey = spot.edgeId;
      const place = { ...base, x: entry.x, z: entry.z, spot };
      if (!entered.has(joinKey)) {
        entered.add(joinKey);
        found.push({
          ...place,
          kind: 'join',
          site: 'in' + entry.id + '|' + side,
          name: [`${M.ab.ref}, Auffahrt ${inName}`, `${M.ab.ref}, joining at ${inName}`],
          way: [...ramps, ...chainTo(M, C, merged)],
          finish: { ...onChain(M, C, merged), lane: true },
          metres: Math.round(metres - s + merged - sIn),
        });
      }
      if (secs < 260 && name !== 'detour')
        found.push({
          ...place,
          kind: 'through',
          site: 'through' + entry.id,
          name: [`${M.ab.ref}, von ${inName} bis ${outName}`, `${M.ab.ref}, from ${inName} to ${outName}`],
          way: [...ramps, ...leaving],
          finish: outEnd,
          metres: Math.round(metres - s + sOut - sIn + AB.left),
        });
    });
  }
  return found;
}

const FINDERS = {
  autobahn,
  left: leftTurns,
  right: rightTurns,
  rvl: rightOfWay,
  roundabout: roundabouts,
  giveway: giveWay,
  lanes: turnLanes,
  narrow: narrows,
  zebra: zebras,
  country: countryRoads,
  basics: basicTasks,
};

function seconds(place, topic) {
  if (place.ab) return Math.round(15 + place.metres / AB.mean);
  if (place.task) return TASK_S[place.task];
  return Math.round(WAITS + place.metres / (PACE[topic] || PACE.town));
}

function spread(places, centre) {
  const worth = ({ quiet, x, z }) => Math.min(quiet, 250) - hyp(x - centre.x, z - centre.z) * 0.04;
  const kept = [];
  for (const place of places.toSorted((a, b) => worth(b) - worth(a))) {
    if (kept.length >= MOST) break;
    const twin = kept.some((q) => q.kind === place.kind && hyp(q.x - place.x, q.z - place.z) < SPREAD);
    const crowded = kept.filter((q) => q.kind === place.kind).length >= MOST / 2;
    if (!twin && !crowded) kept.push(place);
  }
  return kept;
}

function findPlaces(M, topic, centre) {
  const roads = openRoads(M);
  const found = FINDERS[topic](roads);
  const free = ({ way }) => topic === 'narrow' || !way.some((id) => M.edges[id].narrow);
  const calmAfter = found.filter((place) => place.quiet >= QUIET && free(place));
  const list = topic === 'autobahn' ? found : spread(calmAfter, centre);
  return list.map((place) => ({
    ...place,
    topic,
    id: [topic, place.kind, place.spot.ab || '', place.spot.edgeId || '', place.finish.edge].join(':'),
    secs: seconds(place, topic),
  }));
}

const KNOWN = new WeakMap();
export function placesFor(M, topic, start = null) {
  if (!M.info.city || !FINDERS[topic]) return [];
  if (!KNOWN.has(M.edges)) KNOWN.set(M.edges, {});
  const known = KNOWN.get(M.edges);
  const home = M.edges[start?.edge]?.poly.at(start.s) || M.centre || { x: 0, z: 0 };
  const key = [topic, Math.round(home.x), Math.round(home.z)].join('|');
  known[key] ??= findPlaces(M, topic, home);
  return known[key];
}
