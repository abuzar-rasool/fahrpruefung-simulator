import { CW } from '../../js/core/carriageway.js';
import { MAP, cityFacts, sigState } from '../../js/core/map.js';
import { streetAlong, tramways } from '../../js/core/tramways.js';
import { ms } from '../../js/core/util.js';
import { crossingPeds } from '../../js/sim/situations.js';
import { TR, laneOf, mkVeh, placeOnLane, setPose, spawnZebraPed } from '../../js/sim/traffic.js';
import { placeTram } from '../../js/sim/trams.js';
import { streetOf } from './scene-town.js';

function onTheRoad(v, { on, dir = 0, metres, at, to, kmh }) {
  const e = streetOf(on);
  const lane = laneOf(v, e, dir);
  placeOnLane(v, e, dir, at ?? lane.len - metres);
  if (to) {
    const node = dir ? e.na : e.nb;
    v.next = node.connMap[e.id].find((c) => c.out === streetOf(to) && !!c.bike === (v.type === 'bike' && !v.carLane));
    v.poly = v.next.appr || v.next.lead || lane;
  }
  setPose(v);
  v.v = ms(kmh);
  TR.veh.push(v);
  return v;
}

export function car(where) {
  return onTheRoad(
    Object.assign(mkVeh('car'), {
      aggr: false,
      v0f: Math.max(0.6, where.kmh / streetOf(where.on).limit),
      situation: true,
    }),
    where,
  );
}

export function standingCar(where) {
  const v = car({ ...where, kmh: 0 });
  v.jamHold = { until: Infinity, ind: 0 };
  return v;
}

export const cyclist = ({ onLane = false, ...where }) =>
  onTheRoad(
    Object.assign(mkVeh('bike'), { vb: ms(where.kmh), situation: true }, onLane ? {} : { carLane: true, lo: -0.55 }),
    where,
  );

export function autobahnCar({ s, lane, kmh }) {
  const d = CW.laneE[lane];
  const v = ms(kmh);
  const looks = { type: 'car', len: 4.3, wid: 1.8, ind: 0, brake: false, color: 0, polite: false };
  const c = { id: TR.nextId++, ab: true, dir: 1, s, d, ln: lane, v, v0: v, acc: 0, lcT: 1e9, ...looks };
  Object.assign(c, CW.world(s, d), { h: CW.worldHeading(s, 0) });
  TR.ab.push(c);
  return c;
}

export function parkedCar({ on, at, side = 1, aside = 1 }) {
  const e = streetOf(on);
  const p = e.poly.at(at);
  const d = side * (e.hw + aside);
  const h = Math.atan2(p.dz, p.dx) + (side < 0 ? Math.PI : 0);
  const c = { type: 'car', parked: true, x: p.x - p.dz * d, z: p.z + p.dx * d, h, v: 0, len: 4.3, wid: 1.8, ind: 0 };
  TR.parked.push(c);
  return c;
}

export const walkerAtZebra = (on) => spawnZebraPed(streetOf(on));

export const walkersAcross = (conn, seconds) => crossingPeds(conn, seconds, 1);

export function lampShows(conn, colour, seconds, calm = 4) {
  const shows = (t) => sigState(conn.node, conn.in.id, t, conn.sigTurn || conn.turn) === colour;
  for (let t = 0; t < 200; t += 0.1)
    if ([-calm, -calm / 2, 0, calm / 2, calm].every((more) => shows(t + seconds + more))) {
      TR.time = t;
      return;
    }
  throw new Error('The light never shows ' + colour + ' long enough');
}

export function tramOn({ on, at, dir = 0, kmh, stopIn = null }) {
  const e = streetOf(on);
  const p = e.poly.at(at);
  const way = dir ? -1 : 1;
  const { line, s } = tramways(MAP, cityFacts())
    .lines.map((q) => ({ line: q, s: q.poly.project(p.x, p.z).s, gap: q.poly.project(p.x, p.z).dist }))
    .find(({ line: q, s, gap }) => gap < e.hw && (q.poly.at(s).dx * p.dx + q.poly.at(s).dz * p.dz) * way > 0.9);
  const t = placeTram(TR, line, s, ms(kmh));
  if (stopIn == null) return t;
  const { room } = streetAlong(MAP, line, s + stopIn);
  t.stops = [{ s: s + stopIn, u: t.u + stopIn, name: 'Stop', inStreet: true, e, room, line }];
  return t;
}
