import zlib from 'node:zlib';
import fs from 'node:fs';
import { hyp } from '../js/core/util.js';
import { zipEntries } from './lod2_bulk.js';
import { inBox, plainStreet } from './street_index.js';

const DAY_START = 7 * 60;
const DAY_END = 19 * 60;
export const DAY_HOURS = (DAY_END - DAY_START) / 60;
const ROAD_REACH = 28;
const POLE_REACH = 45;
const STATION_REACH = 170;
const UNMAPPED = 15;
const SAME_STOP = 35;
const PAST_END = 5;
const ON_ROAD = 3;
const MARGIN = 0.05;
export const STOP_FIELDS = ['x', 'z', 'edge', 's', 'side', 'tram', 'departures', 'name', 'lines'];

export function csvCells(line) {
  if (!line.includes('"')) return line.split(',');
  const out = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"' && quoted && line[i + 1] === '"') cell += line[++i];
    else if (c === '"') quoted = !quoted;
    else if (c === ',' && !quoted) {
      out.push(cell);
      cell = '';
    } else cell += c;
  }
  out.push(cell);
  return out;
}

async function* zipLines(zipFile, name) {
  for await (const entry of zipEntries(zipFile)) {
    if (entry.name !== name) continue;
    const raw = fs.createReadStream(entry.file, { start: entry.start, end: entry.start + entry.csize - 1 });
    const text = entry.method === 8 ? raw.pipe(zlib.createInflateRaw()) : raw;
    text.setEncoding('utf8');
    let rest = '';
    for await (const chunk of text) {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop();
      yield lines;
    }
    if (rest) yield [rest];
    return;
  }
  throw new Error(zipFile + ' has no ' + name);
}

async function eachRow(zipFile, name, visit) {
  let names = null;
  for await (const lines of zipLines(zipFile, name))
    for (const raw of lines) {
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      if (!names) names = csvCells(line.replace(/^\uFEFF/, ''));
      else if (line) {
        const cells = csvCells(line);
        visit(Object.fromEntries(names.map((n, i) => [n, cells[i] ?? ''])));
      }
    }
}

export const roadVehicle = (type) => {
  if (type === 3 || (type >= 700 && type < 800)) return 'bus';
  return type === 0 || (type >= 900 && type < 1000) ? 'tram' : null;
};

export const minuteOf = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

export function activeServices(calendar, exceptions, date) {
  const day = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const stamp = new Date(Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6)));
  const today = day[stamp.getUTCDay()];
  const active = new Set(
    calendar.filter((c) => c[today] === '1' && c.start_date <= date && c.end_date >= date).map((c) => c.service_id),
  );
  for (const e of exceptions)
    if (e.date === date) {
      if (e.exception_type === '1') active.add(e.service_id);
      else active.delete(e.service_id);
    }
  return active;
}

export function weekdaysOf(calendar) {
  const days = [];
  const start = calendar.reduce((m, c) => (c.start_date < m ? c.start_date : m), '99999999');
  const end = calendar.reduce((m, c) => (c.end_date > m ? c.end_date : m), '0');
  const at = new Date(Date.UTC(+start.slice(0, 4), +start.slice(4, 6) - 1, +start.slice(6)));
  for (; days.length < 400; at.setUTCDate(at.getUTCDate() + 1)) {
    const date = at.toISOString().slice(0, 10).replaceAll('-', '');
    if (date > end) return days;
    if (at.getUTCDay() >= 2 && at.getUTCDay() <= 4) days.push(date);
  }
  return days;
}

export async function readTimetable(zipFile, box) {
  const wide = { s: box.s - MARGIN, n: box.n + MARGIN, w: box.w - MARGIN, e: box.e + MARGIN };
  const calendar = [];
  const exceptions = [];
  const routes = new Map();
  const trips = new Map();
  const stops = new Map();
  let version = '';
  await eachRow(zipFile, 'feed_info.txt', (r) => (version = r.feed_version));
  await eachRow(zipFile, 'calendar.txt', (r) => calendar.push(r));
  await eachRow(zipFile, 'calendar_dates.txt', (r) => exceptions.push(r));
  await eachRow(zipFile, 'routes.txt', (r) => {
    const vehicle = roadVehicle(+r.route_type);
    if (vehicle) routes.set(r.route_id, { line: r.route_short_name || r.route_long_name, vehicle });
  });
  await eachRow(zipFile, 'stops.txt', (r) => {
    const lat = +r.stop_lat;
    const lon = +r.stop_lon;
    if (inBox(wide, lat, lon)) stops.set(r.stop_id, { lat, lon, name: r.stop_name, parent: r.parent_station });
  });
  await eachRow(zipFile, 'trips.txt', (r) => {
    if (routes.has(r.route_id)) trips.set(r.trip_id, { route: r.route_id, service: r.service_id });
  });
  const visits = [];
  let run = [];
  const flush = () => {
    const trip = trips.get(run[0]?.trip);
    if (trip)
      run.forEach((v, k) => {
        const stop = stops.get(v.stop);
        if (!stop || !inBox(box, stop.lat, stop.lon) || k === run.length - 1) return;
        const { line, vehicle } = routes.get(trip.route);
        const ahead = stops.has(run[k + 1].stop) ? run[k + 1].stop : null;
        const behind = k && stops.has(run[k - 1].stop) ? run[k - 1].stop : null;
        visits.push([v.stop, behind, ahead, line, vehicle, trip.service, minuteOf(v.time)]);
      });
    run = [];
  };
  let columns = null;
  for await (const lines of zipLines(zipFile, 'stop_times.txt'))
    for (const line of lines) {
      const cells = line.split(',');
      if (!columns) {
        const at = (name) => cells.findIndex((c) => c.trim() === name);
        columns = { trip: at('trip_id'), time: at('departure_time'), stop: at('stop_id') };
        continue;
      }
      const trip = cells[columns.trip];
      if (run.length && run[0].trip !== trip) flush();
      if (trip) run.push({ trip, time: cells[columns.time], stop: cells[columns.stop] });
    }
  flush();
  const used = new Set(visits.flatMap(([stop, behind, ahead]) => [stop, behind, ahead]));
  const parents = new Set([...used].map((id) => stops.get(id)?.parent));
  const counts = weekdaysOf(calendar).map((date) => {
    const active = activeServices(calendar, exceptions, date);
    return { date, active, count: visits.filter((v) => active.has(v[5])).length };
  });
  const best = counts.reduce((a, b) => (b.count > a.count ? b : a));
  return {
    version,
    date: best.date,
    stops: Object.fromEntries([...stops].filter(([id]) => used.has(id) || parents.has(id))),
    visits: visits
      .filter((v) => best.active.has(v[5]))
      .map(([a, b, c, line, vehicle, , t]) => [a, b, c, line, vehicle, t]),
  };
}

export const stopName = (text) =>
  text
    .replace(/^(Offenbach|Frankfurt|Hanau)( \((Main|M)\))?(-[^ ]+)?,? +(?=\S)/, '')
    .replace(/^(OF|F) (?=[A-ZÄÖÜ])/, '')
    .replace(/ *(\(Bst\.|->|\|| Mast ).*$/, '')
    .replace(/(S|s)tr\.?(?=$|[ /])/g, (_, s) => s + 'traße')
    .trim();

export function sameStop(a, b) {
  const [p, q] = [plainStreet(a), plainStreet(b)];
  return p !== '' && q !== '' && (p.includes(q) || q.includes(p));
}

function direction(from, to) {
  const length = hyp(to.x - from.x, to.z - from.z);
  return length > 20 ? { x: (to.x - from.x) / length, z: (to.z - from.z) / length } : null;
}

export function boardingEdge(index, at, heading, tram = false) {
  const hits = index.near(at.x, at.z, ROAD_REACH, (e) => e.open && !/^(motorway|ramp)$/.test(e.kind));
  let best = null;
  for (const hit of hits) {
    const { dx, dz } = hit.edge.poly.at(hit.s);
    const along = heading ? dx * heading.x + dz * heading.z : 0;
    if (hit.edge.oneway && along < -0.4) continue;
    if (hit.dist - Math.abs(hit.d) > PAST_END) continue;
    const forward = hit.edge.oneway || (heading ? along >= 0 : hit.d >= 0);
    const travel = forward ? 1 : -1;
    const wrongSide = tram || hit.d * travel > -ON_ROAD ? 0 : 12;
    const side = Math.abs(hit.d) > ON_ROAD ? Math.sign(hit.d) : travel;
    const cost = hit.dist + (heading ? 14 * (1 - Math.abs(along)) : 0) + wrongSide;
    if (!best || cost < best.cost) best = { ...hit, side, cost };
  }
  return best;
}

const usual = (values) => {
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  return [...counts].sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1))[0]?.[0];
};
const lineOrder = (p, q) => p.localeCompare(q, 'de', { numeric: true });

export function transitStops(index, timetable, poles, to) {
  const place = (id) => {
    const stop = id && timetable.stops[id];
    return stop ? to(stop.lat, stop.lon) : null;
  };
  const boards = new Map();
  for (const [id, behind, ahead, line, vehicle, minute] of timetable.visits) {
    if (minute < DAY_START || minute >= DAY_END) continue;
    const key = id + '|' + (ahead || '');
    if (!boards.has(key)) boards.set(key, { id, ahead, behind: [], rides: [] });
    const board = boards.get(key);
    board.behind.push(behind);
    board.rides.push({ line, vehicle, minute });
  }
  const found = [];
  for (const { id, ahead, behind, rides } of boards.values()) {
    const at = place(id);
    const heading = direction(place(usual(behind)) || at, place(ahead) || at);
    const stop = timetable.stops[id];
    const name = stopName(timetable.stops[stop.parent]?.name || stop.name);
    const tram = rides.every((r) => r.vehicle === 'tram');
    const spots = [{ point: at, extra: UNMAPPED }];
    for (const { point, dist } of poles(at.x, at.z, STATION_REACH))
      if (dist <= POLE_REACH || sameStop(point.name, name))
        spots.push({ point, extra: dist / 8 + (sameStop(point.name, name) ? 0 : 6), pole: point });
    const best = spots
      .map((spot) => ({ ...spot, hit: boardingEdge(index, spot.point, heading, tram) }))
      .filter((spot) => spot.hit)
      .sort((p, q) => p.hit.cost + p.extra - q.hit.cost - q.extra)[0];
    if (best) found.push({ ...best.hit, pole: best.pole, name, rides });
  }
  const merged = [];
  for (const stop of found.sort((p, q) => p.edge.i - q.edge.i || p.side - q.side || p.s - q.s)) {
    const last = merged.at(-1);
    if (last && last.edge === stop.edge && last.side === stop.side && stop.s - last.s <= SAME_STOP) {
      last.rides.push(...stop.rides);
      last.names.push(stop.name);
      if (!last.pole) Object.assign(last, { pole: stop.pole, s: stop.pole ? stop.s : last.s });
    } else merged.push({ ...stop, names: [stop.name] });
  }
  return merged.map((stop) => {
    const { pole, s } = stop;
    const road = stop.edge.poly.at(s);
    const beside = pole || { x: road.x - road.dz * 5 * stop.side, z: road.z + road.dx * 5 * stop.side };
    const rides = new Set(stop.rides.map((r) => r.line + '|' + r.minute));
    return {
      x: beside.x,
      z: beside.z,
      edge: stop.edge.i,
      s,
      side: stop.side,
      tram: stop.rides.every((r) => r.vehicle === 'tram') ? 1 : 0,
      departures: rides.size,
      name: pole?.name || usual(stop.names),
      lines: [...new Set(stop.rides.map((r) => r.line))].sort(lineOrder),
      mapped: !!pole,
    };
  });
}
