import { stepsBack } from '../core/open-roads.js';
import { ringsOf } from '../core/roundabouts.js';
import { clamp, hyp } from '../core/util.js';
import { crossAhead } from '../core/whereabouts.js';

const ROOM = { behind: 6, ahead: 12, shortest: 22, marks: 8, step: 2 };
const SAME_PLACE = 1;
const SAME_STREET = { beside: 3, along: 300 };
const KIND_NAME = {
  zone: ['Tempo-30-Zone', '30 zone'],
  main: ['Hauptstraße', 'Main road'],
  land: ['Landstraße', 'Country road'],
};
const TOWN_ROAD = ['Straße im Ort', 'Town road'];
const COMPASS = [
  ['Osten', 'east'],
  ['Süden', 'south'],
  ['Westen', 'west'],
  ['Norden', 'north'],
];

const endOf = (e, dir) => (dir === 0 ? e.nb : e.na);

function isNormalStreet(map, e) {
  if (e.kind === 'motorway' || e.kind === 'ramp') return false;
  if (e.private || e.cut || e.closed || e.closure || e.lot || e.inJx) return false;
  return e.lane[0].len >= ROOM.shortest && !ringsOf(map).has(e);
}

const turnedThere = (map, e, node) =>
  !e.oneway && (node.type === 'deadend' || (node.type === 'portal' && !map.info.city));

function comesBack(map, e, dir) {
  const seen = new Set();
  const open = [[e, dir]];
  let back = false;
  while (open.length) {
    const [road, way] = open.pop();
    if (stepsBack(map, road, way) < Infinity) {
      back = true;
      continue;
    }
    const key = road.id + '|' + way;
    if (seen.has(key)) continue;
    seen.add(key);
    const node = endOf(road, way);
    if (turnedThere(map, road, node)) open.push([road, 1 - way]);
    else if (node.type === 'portal') return false;
    for (const c of node.connMap?.[road.id] || []) if (!c.bike && !c.closed) open.push([c.out, c.outIdx]);
  }
  return back;
}

export function startDirections(map, e) {
  if (!isNormalStreet(map, e)) return [];
  return [0, 1].filter((dir) => e.lane[dir] && comesBack(map, e, dir));
}

function clearOfMarks(e, lane, wanted) {
  const last = lane.len - ROOM.ahead;
  const marks = [e.zebra, e.rail].filter((at) => at != null).map((at) => e.poly.at(at));
  const gap = (s) => {
    const q = lane.at(s);
    return Math.min(...marks.map((m) => hyp(m.x - q.x, m.z - q.z)));
  };
  const first = clamp(wanted, ROOM.behind, last);
  let best = first;
  for (let far = 0; far < lane.len; far += ROOM.step)
    for (const s of [first - far, first + far]) {
      if (s < ROOM.behind || s > last) continue;
      if (gap(s) >= ROOM.marks) return s;
      if (gap(s) > gap(best)) best = s;
    }
  return best;
}

export function directionName(e, dir, s, h) {
  const [de, en] = e.street ? [e.street, e.street] : KIND_NAME[e.kind] || TOWN_ROAD;
  const cross = crossAhead(e, dir, s);
  if (cross) return [`${de}, Richtung ${cross}`, `${en}, towards ${cross}`];
  const [toDe, toEn] = COMPASS[Math.round(h / (Math.PI / 2)) & 3];
  return [`${de}, Richtung ${toDe}`, `${en}, heading ${toEn}`];
}

function startOn(map, e, dir, x, z) {
  const lane = e.lane[dir];
  const s = clearOfMarks(e, lane, lane.project(x, z).s);
  const q = lane.at(s);
  const h = Math.atan2(q.dz, q.dx);
  const [de, en] = directionName(e, dir, e.poly.project(q.x, q.z).s, h);
  return {
    id: 'roam',
    kind: 'roam',
    roam: true,
    parked: false,
    hold: true,
    icon: '◎',
    edgeId: e.id,
    dir,
    s,
    x: q.x,
    z: q.z,
    h,
    oneway: !!e.oneway,
    turnable: startDirections(map, e).length > 1,
    de,
    en,
    introDe: 'Freies Fahren: Fahr, wohin du möchtest.',
    introEn: 'Free roam: drive wherever you like.',
  };
}

function wishedDirection(map, e, directions, at, { heading, precision }) {
  const side = at.d > 0 ? 0 : 1;
  if (Math.abs(at.d) > precision && at.dist <= e.hw && directions.includes(side)) return side;
  if (heading == null) {
    const effort = (dir) => stepsBack(map, e, dir) + (crossAhead(e, dir, at.s) ? 0 : 0.5);
    return directions.toSorted((a, b) => effort(a) - effort(b))[0];
  }
  const along = e.poly.heading(at.s);
  const wished = Math.cos(along - heading) < 0 ? 1 : 0;
  return directions.includes(wished) ? wished : directions[0];
}

function partsOfTheStreetFirst(near) {
  const [{ e, at }] = near;
  if (!e.street || at.dist > SAME_STREET.beside) return near;
  return [...near.filter((one) => one.e.street === e.street && one.at.dist < SAME_STREET.along), ...near];
}

export function roamSpot(map, x, z, { heading = null, precision = Infinity, keepStreet = false } = {}) {
  const near = map.edgeList.map((e) => ({ e, at: e.poly.project(x, z) })).sort((a, b) => a.at.dist - b.at.dist);
  for (const { e, at } of keepStreet ? partsOfTheStreetFirst(near) : near) {
    const directions = startDirections(map, e);
    if (directions.length)
      return startOn(map, e, wishedDirection(map, e, directions, at, { heading, precision }), x, z);
  }
  return null;
}

export function roamFromStart(map, start) {
  const { x, z } = map.edges[start.edge].poly.at(start.s);
  return roamSpot(map, x, z);
}

export function turnedSpot(map, spot) {
  return spot.turnable ? startOn(map, map.edges[spot.edgeId], 1 - spot.dir, spot.x, spot.z) : spot;
}

export function spotStillThere(map, spot) {
  const e = map.edges[spot.edgeId];
  if (!e || !startDirections(map, e).includes(spot.dir)) return false;
  const q = e.lane[spot.dir].at(spot.s);
  return hyp(q.x - spot.x, q.z - spot.z) < SAME_PLACE;
}

const AIM = { reach: 8, sharpest: 0.35 };

export function neighbourSpot(map, spot, dx, dz, step) {
  for (let k = 1; k <= AIM.reach; k++) {
    const next = roamSpot(map, spot.x + dx * step * k, spot.z + dz * step * k, { heading: spot.h });
    const way = next && [next.x - spot.x, next.z - spot.z];
    if (way && way[0] * dx + way[1] * dz > Math.max(step / 4, AIM.sharpest * hyp(way[0], way[1]))) return next;
  }
  return spot;
}
