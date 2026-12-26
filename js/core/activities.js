import { gridAddSegment, gridAt, makeGrid } from './grid.js';
import { stopsNear } from './facts.js';
import { clamp } from './util.js';
import { featureRng } from './world-format.js';

const CARRIES = {
  crossing: { reach: 3, half: 3, room: 8, slide: 8 },
  bus: { reach: 12, half: 7, room: 16, slide: 10 },
};
export const STOP_POLE = 6.6;
const APART = 22;

const carriesStops = (e) => e.sw && !e.noAI && !e.dead && !e.lot && !e.narrow && !e.bay && e.rail == null;

function nearestStreet(grid, kind, x, z) {
  let best = null;
  for (const i of gridAt(grid, x, z)) {
    const e = grid.items[i];
    const q = e.poly.project(x, z);
    if (best && q.dist >= best.q.dist) continue;
    if (q.dist <= CARRIES[kind].reach) best = { e, q };
  }
  return best;
}

function siteFor(kind, { e, q }) {
  const { half, room, slide } = CARRIES[kind];
  const side = q.d < 0 ? -1 : 1;
  if (kind === 'bus') {
    if (Math.abs(q.d) <= 1) return { reason: 'no side' };
    if (e.oneway && side < 0) return { reason: 'left of a one-way street' };
    if (e.median?.sd === side) return { reason: 'median' };
  }
  const at = kind === 'bus' ? q.s - side * STOP_POLE : q.s;
  const from = e.trimA + room;
  const to = e.len - e.trimB - room;
  if (from > to) return { reason: 'short street' };
  const s = clamp(at, from, to);
  if (Math.abs(s - at) > slide) return { reason: 'junction' };
  if (Math.abs(e.poly.turn(s - half, s + half)) > 0.23) return { reason: 'bend' };
  return { e, s, side, margin: Math.min(s - from, to - s) };
}

export function placeMappedStops(edges, points) {
  const grid = makeGrid(40);
  for (const e of edges) {
    e.zebra = undefined;
    e.zebraNear = undefined;
    e.bus = undefined;
    if (!carriesStops(e)) continue;
    for (let i = 1; i < e.poly.p.length; i++) gridAddSegment(grid, e, e.poly.p[i - 1], e.poly.p[i], 12);
  }
  const sites = { crossing: [], bus: [] };
  const placed = { crossing: 0, bus: 0 };
  const dropped = { crossing: {}, bus: {} };
  const drop = (kind, reason) => (dropped[kind][reason] = (dropped[kind][reason] || 0) + 1);
  for (const [kind, x, z] of points) {
    const near = nearestStreet(grid, kind, x, z);
    const site = near ? siteFor(kind, near) : { reason: 'no street' };
    if (site.reason) drop(kind, site.reason);
    else sites[kind].push(site);
  }
  const bySpace = (a, b) => b.margin - a.margin;
  for (const { e, s } of sites.crossing.sort(bySpace)) {
    if (e.zebra != null) drop('crossing', 'same street section');
    else {
      e.zebra = s;
      placed.crossing++;
    }
  }
  for (const { e, s, side } of sites.bus.sort(bySpace)) {
    if (e.bus) drop('bus', 'same street section');
    else if (e.zebra != null && Math.abs(e.zebra - s) < APART) drop('bus', 'zebra');
    else {
      e.bus = { s, side };
      placed.bus++;
    }
  }
  return { placed, dropped };
}

const HAZARD_STOPS = 1 / 3;
export const ordersHazards = ({ bus, street, id }) =>
  featureRng(0, 'stop:' + (bus.name || street || id))() < HAZARD_STOPS;

const STOP_REACH = 45;
const SAME_STREET_REACH = 90;
const NAME_REACH = 140;
const STREET_REACH = 175;
const BIKE_SPOT = { least: 3, share: 0.3, full: 8 };

function nameStop(e, facts, streets) {
  const { s, side } = e.bus;
  const p = e.poly.at(s + side * STOP_POLE);
  const d = side * (e.hw + 2);
  const hits = stopsNear(facts, p.x - p.dz * d, p.z + p.dx * d, STREET_REACH).filter((stop) => !stop.tram);
  const here = hits.filter((stop) => stop.edge === e.id && stop.dist <= SAME_STREET_REACH);
  const { name, lines, perHour } =
    here.find((stop) => stop.side === side) ||
    hits.find((stop) => stop.dist <= STOP_REACH) ||
    here[0] ||
    hits.find((stop) => stop.dist <= NAME_REACH) ||
    hits.find((stop) => e.street && streets.get(stop.edge) === e.street) ||
    {};
  if (name) Object.assign(e.bus, { name, lines, perHour });
}

const roomForRiders = (e) => e.blane || e.bike || e.kind === 'zone' || e.kind === 'town';

export function applyStreetFacts(edges, facts) {
  const spots = new Map();
  for (const { kind, nodes, count, bike } of facts.hazards) {
    if (kind !== 'accidents' || bike < BIKE_SPOT.least || bike < count * BIKE_SPOT.share) continue;
    for (const id of nodes) spots.set(id, Math.max(spots.get(id) || 0, Math.min(1, bike / BIKE_SPOT.full)));
  }
  const streets = new Map(edges.map((e) => [e.id, e.street]));
  for (const e of edges) {
    const { perDay } = facts.traffic.get(e.id) || {};
    if (perDay) e.perDay = perDay;
    if (facts.bothWays?.has(e.id)) e.cf = true;
    if (e.bus) nameStop(e, facts, streets);
    const riders = Math.max(e.fstr ? 1 : 0, roomForRiders(e) ? Math.max(spots.get(e.a) || 0, spots.get(e.b) || 0) : 0);
    if (riders && !e.oneway) e.riders = riders;
  }
}

export function activitySites(edges) {
  const sites = [];
  for (const e of edges) {
    if (e.dead || e.noAI || e.lot || e.narrow || e.levels?.length || e.vb || !e.sw || e.private || e.cut) continue;
    const busLane = e.bus ? (e.bus.side < 0 ? 1 : 0) : -1;
    for (const [idx, lane] of e.lane.entries()) {
      if (!lane || lane.len < 53) continue;
      const end = idx ? e.na : e.nb;
      const tag =
        e.zebra != null
          ? 'crossing'
          : busLane === idx
            ? 'bus'
            : e.blane?.[idx]
              ? 'cycle'
              : end.type === 'light'
                ? 'signal'
                : 'street';
      let goal = lane.len - 4;
      if (tag === 'crossing' || tag === 'bus') {
        const point = e.poly.at(tag === 'bus' ? e.bus.s : e.zebra);
        goal = lane.project(point.x, point.z).s;
      }
      if (goal < 33 || (tag === 'crossing' && lane.len - goal < 8)) continue;
      const s = Math.max(6, goal - (tag === 'street' ? 58 : 40));
      const p = lane.at(s);
      const bend = Math.abs(lane.turn(s, goal));
      if (bend > 0.45) continue;
      sites.push({ tag, e, idx, s, goal, p, rank: bend * 400 + Math.hypot(p.x, p.z) + Math.max(0, 39 - goal + s) * 6 });
    }
  }
  return sites.sort((a, b) => a.rank - b.rank);
}
