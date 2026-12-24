import { Poly } from '../js/core/util.js';

const CROSSING = /(^|;) *(tram_)?level_crossing *($|;)/;
const CROSS_SIGN = /(^|[,;:]) *(DE:)?201(-\d+)?(?=$|[,;[ ])/;
const REACH = { track: 6, platform: 15, own: 4.5, lane: 6 };
const CELL = 40;

const tenth = (v) => Math.round(v * 10) / 10;
const isTrack = (el) =>
  el.type === 'way' &&
  el.tags?.railway === 'tram' &&
  el.geometry?.length > 1 &&
  el.tags.tunnel !== 'yes' &&
  !(Number(el.tags.layer) < 0);
const reversed = (t) => t['railway:preferred_direction'] === 'backward' || t.oneway === '-1';

export function tramTracks(elements, to, inside) {
  const lines = [];
  for (const el of elements.filter(isTrack)) {
    const pts = el.geometry.map((p) => to(p.lat, p.lon));
    if (reversed(el.tags)) pts.reverse();
    let run = [];
    let part = 0;
    const flush = () => {
      if (run.length > 1) lines.push({ id: el.id, part, flat: run.flatMap((p) => [tenth(p.x), tenth(p.z)]) });
      run = [];
      part++;
    };
    for (const p of pts) {
      if (inside(p.x, p.z)) run.push(p);
      else flush();
    }
    flush();
  }
  lines.sort((a, b) => a.id - b.id || a.part - b.part);
  return lines.map((l) => l.flat);
}

function nearest(shapes) {
  const cells = new Map();
  for (const points of shapes) {
    const poly = new Poly(points);
    const xs = points.map((p) => p.x);
    const zs = points.map((p) => p.z);
    for (let i = Math.floor(Math.min(...xs) / CELL) - 1; i <= Math.floor(Math.max(...xs) / CELL) + 1; i++)
      for (let j = Math.floor(Math.min(...zs) / CELL) - 1; j <= Math.floor(Math.max(...zs) / CELL) + 1; j++) {
        const key = i + ',' + j;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(poly);
      }
  }
  return (p) =>
    (cells.get(Math.floor(p.x / CELL) + ',' + Math.floor(p.z / CELL)) || []).reduce(
      (least, poly) => Math.min(least, poly.project(p.x, p.z).dist),
      Infinity,
    );
}

export function tramPoints(elements, to, inside, isRoad) {
  const shape = (el) => el.geometry.map((p) => to(p.lat, p.lon));
  const ways = elements.filter((el) => el.type === 'way' && el.geometry?.length > 1);
  const track = nearest(ways.filter(isTrack).map(shape));
  const street = nearest(ways.filter((el) => isRoad(el.tags || {})).map(shape));
  const platform = nearest(
    elements
      .filter((el) => el.tags?.railway === 'platform')
      .flatMap((el) => (el.type === 'relation' ? el.members || [] : [el]))
      .filter((el) => el.geometry?.length > 1)
      .map(shape),
  );
  const out = [];
  for (const { id, type, lat, lon, tags = {} } of elements) {
    if (type !== 'node' || lat == null) continue;
    const isStop = tags.railway === 'tram_stop';
    const crossing = CROSSING.test(tags.railway || '');
    const marked = tags['crossing:saltire'] === 'yes' || CROSS_SIGN.test(tags.traffic_sign || '');
    if (!isStop && !(crossing && marked)) continue;
    const p = to(lat, lon);
    if (!inside(p.x, p.z) || track(p) > REACH.track) continue;
    if (!isStop) {
      out.push({ id, row: ['cross', tenth(p.x), tenth(p.z)] });
      continue;
    }
    const gap = platform(p);
    if (gap > REACH.platform) continue;
    const kind = gap <= REACH.own ? 'platform' : street(p) <= REACH.lane ? 'street' : 'platform';
    out.push({ id, row: [kind, tenth(p.x), tenth(p.z)] });
  }
  return out.sort((a, b) => a.id - b.id).map((q) => q.row);
}
