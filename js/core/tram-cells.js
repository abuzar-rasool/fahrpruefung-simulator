import { MAP } from './map.js';
import { crossPlaces, layTracks, paceOn, zonesOn } from './tramways.js';
import { Poly, boundsOf } from './util.js';

const round = (v, digits = 100) => Math.round(v * digits) / digits;
const turnsOf = (list) => list.map((c) => [c.node.id, c.node.conns.indexOf(c)]);

function packWay({ e, idx }, own) {
  if (own === e.lane[idx]) return 0;
  const lane = (e.lanes?.[idx] || []).indexOf(own);
  if (lane >= 0) return lane + 1;
  return -1 - (idx === 0 ? e.nb : e.na).conns.findIndex((c) => c.in === e && (c.appr || c.lead) === own);
}
const packMeet = (m) => ({
  ...(m.conn ? { turn: turnsOf([m.conn])[0] } : { lane: [m.e.id, m.idx], ways: [...m.ways].map((w) => packWay(m, w)) }),
  at: [m.p0, m.p1, m.s0, m.s1].map((v) => round(v)),
  rule: m.rule || undefined,
  lights: m.signals.length ? turnsOf(m.signals) : undefined,
});
const packZone = (z) => [round(z.s0), round(z.s1), round(z.hold), z.meets.map(packMeet)];

export function packTrams(M, net) {
  const ids = (lines) => lines.map((line) => line.id);
  return {
    crosses: crossPlaces(M, net),
    lines: net.lines.map((line) => {
      const zones = zonesOn(M, net, line);
      const { v, level, step } = paceOn(M, line);
      return {
        id: line.id,
        track: line.poly.p.flatMap((p) => [round(p.x, 1000), round(p.z, 1000)]),
        next: ids(line.next),
        before: ids(line.before),
        stops: line.stops.map(({ e, s, room, ...stop }) => ({
          ...stop,
          s: round(s),
          room: round(room),
          street: e?.id,
        })),
        pace: { step, v: v.map((q) => round(q)), level: level.some(Boolean) ? level : undefined },
        closed: line.closed || undefined,
        zones: zones.map(packZone),
      };
    }),
  };
}

const turnIn = (view, [node, k]) => view.nodes[node]?.conns[k];
function wayIn(e, idx, way) {
  if (way === 0) return e.lane[idx];
  if (way > 0) return e.lanes?.[idx]?.[way - 1];
  const c = (idx === 0 ? e.nb : e.na).conns[-1 - way];
  return c?.appr || c?.lead;
}
function unpackMeet(view, { turn, lane, ways, at, rule = null, lights = [] }) {
  const conn = turn ? turnIn(view, turn) : null;
  const e = lane ? view.edges[lane[0]] : null;
  if (!conn && !e) return null;
  const idx = lane?.[1];
  const [p0, p1, s0, s1] = at;
  const path = conn ? conn.poly : e.lane[idx];
  return {
    p0,
    p1,
    s0,
    s1,
    rule,
    conn,
    e,
    idx,
    path,
    node: conn?.node || null,
    ways: new Set(conn ? [path] : ways.map((way) => wayIn(e, idx, way)).filter(Boolean)),
    signals: lights.map((q) => turnIn(view, q)).filter(Boolean),
  };
}

class CellZone {
  constructor([s0, s1, hold, rows]) {
    this.s0 = s0;
    this.s1 = s1;
    this.hold = hold;
    this.rows = rows;
    this.seen = null;
    this.found = null;
  }
  look() {
    if (this.seen === MAP.edgeList) return this.found;
    const meets = this.rows.map((row) => unpackMeet(MAP, row)).filter(Boolean);
    this.found = { meets, byPath: new Map(meets.map((m) => [m.path, m])) };
    this.seen = MAP.edgeList;
    return this.found;
  }
  get meets() {
    return this.look().meets;
  }
  get byPath() {
    return this.look().byPath;
  }
}

function unpackLine({ id, track, next, before, stops, pace, closed = false, zones }) {
  const points = [];
  for (let i = 0; i < track.length; i += 2) points.push({ x: track[i], z: track[i + 1] });
  return {
    id,
    poly: new Poly(points),
    bb: boundsOf(points),
    flat: track,
    joins: { next, before },
    next: [],
    before: [],
    stops: stops.map((stop) => ({ ...stop, e: null })),
    pace: { step: pace.step, v: pace.v, level: pace.level || pace.v.map(() => 0) },
    closed,
    zones: zones.map((row) => new CellZone(row)),
  };
}

export function* unpackTrams(rows, crosses, known) {
  const lines = [];
  for (const row of rows) {
    lines.push(known?.lines.find((line) => line.id === row.id) || unpackLine(row));
    yield;
  }
  const net = { lines, crosses, marks: [] };
  yield* layTracks(net);
  return net;
}

export function joinTrams(net, edges) {
  const byId = new Map(net.lines.map((line) => [line.id, line]));
  for (const line of net.lines) {
    for (const way of ['next', 'before']) line[way] = line.joins[way].map((id) => byId.get(id)).filter(Boolean);
    for (const stop of line.stops) stop.e = edges[stop.street] || null;
  }
}
