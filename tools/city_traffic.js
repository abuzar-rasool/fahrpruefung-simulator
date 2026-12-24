import { hyp } from '../js/core/util.js';
import { plainStreet, walkEdges } from './street_index.js';
import { utmToLatLon } from './lod2_bulk.js';

const LINE_REACH = 25;
const STEP = 10;
const SPREAD = 400;
const STATION_REACH = 4500;
const STATION_NEAR = 500;
export const TRAFFIC_FIELDS = ['edge', 'hundredsPerDay', 'counted'];

const german = (text) => Number(String(text).replaceAll('.', '').replace(',', '.'));

const COUNT_FIELDS = { name: 'str_name', perDay: 'mittl_bel' };

export function countLines(collection, to, { fields = COUNT_FIELDS, zone = 32 } = {}) {
  return collection.features
    .filter((f) => f.geometry?.type === 'LineString' && f.properties[fields.perDay] >= 100)
    .map((f) => ({
      name: f.properties[fields.name] || '',
      perDay: f.properties[fields.perDay],
      year: +String(f.properties.zaehldatum || '').slice(0, 4),
      points: f.geometry.coordinates.map(([e, n]) => {
        const p = utmToLatLon(e, n, zone);
        return to(p.lat, p.lon);
      }),
    }));
}

export function matchCount(index, line, refs = new Map()) {
  const wanted = plainStreet(line.name);
  const covered = new Map();
  const fits = (e) =>
    e.open && e.kind !== 'motorway' && (plainStreet(e.name) === wanted || plainStreet(refs.get(e.i)) === wanted);
  for (let k = 1; k < line.points.length; k++) {
    const [a, b] = [line.points[k - 1], line.points[k]];
    const length = hyp(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.round(length / STEP));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      for (const { edge, s } of index.near(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, LINE_REACH, fits)) {
        const { dx, dz } = edge.poly.at(s);
        if (Math.abs(dx * (b.x - a.x) + dz * (b.z - a.z)) < 0.8 * length) continue;
        covered.set(edge, (covered.get(edge) || 0) + length / n);
      }
    }
  }
  return [...covered].filter(([edge, metres]) => metres >= Math.min(30, edge.poly.len / 2)).map(([edge]) => edge);
}

export function streetTraffic(index, lines, refs) {
  const counted = new Map();
  for (const line of lines)
    for (const edge of matchCount(index, line, refs)) {
      const list = counted.get(edge) || [];
      list.push(line.perDay);
      counted.set(edge, list);
    }
  const perDay = (edge) => counted.get(edge).reduce((a, b) => a + b, 0) / counted.get(edge).length;
  const alike = (p, q) => q.open && p.kind === q.kind && plainStreet(p.name) !== '' && p.name === q.name;
  return walkEdges(index, [...counted.keys()], SPREAD, alike).map(({ edge, from }) => ({
    edge: edge.i,
    perDay: perDay(from),
    counted: counted.has(edge) ? 1 : 0,
  }));
}

export function edgeRefs(index, elements, to) {
  const refs = new Map();
  for (const el of elements) {
    if (el.type !== 'way' || !el.tags?.ref || !el.geometry) continue;
    const ref = el.tags.ref.split(';')[0].trim();
    if (!/^[AB] ?\d/.test(ref) || /_link$/.test(el.tags.highway)) continue;
    const kind = el.tags.highway === 'motorway' ? 'motorway' : null;
    const points = el.geometry.filter(Boolean).map((p) => to(p.lat, p.lon));
    for (let k = 1; k < points.length; k++) {
      const [a, b] = [points[k - 1], points[k]];
      const length = hyp(b.x - a.x, b.z - a.z);
      if (length < 1) continue;
      const keep = (e) => e.open && (kind ? e.kind === kind : /^(main|land)$/.test(e.kind));
      for (const { edge, s } of index.near((a.x + b.x) / 2, (a.z + b.z) / 2, 12, keep)) {
        const { dx, dz } = edge.poly.at(s);
        if (Math.abs(dx * (b.x - a.x) + dz * (b.z - a.z)) > 0.9 * length && !refs.has(edge.i)) refs.set(edge.i, ref);
      }
    }
  }
  return refs;
}

export function countStations(tables, to, land = 'HE') {
  const stations = new Map();
  for (const text of tables) {
    const [head, ...rows] = text.split(/\r?\n/);
    const names = head.split(';');
    for (const row of rows) {
      const cells = row.split(';');
      const get = (name) => (cells[names.indexOf(name)] || '').trim();
      const perDay = german(get('DTV_Kfz_W_Q'));
      if (get('Land_Code') !== land || !(perDay > 0)) continue;
      const lat = Number(get('Koor_WGS84_N').replace(',', '.'));
      const lon = Number(get('Koor_WGS84_E').replace(',', '.'));
      stations.set(get('DZ_Nr'), {
        ref: `${get('Str_Kl')} ${get('Str_Nr')}${get('Str_Zus')}`,
        perDay,
        ...to(lat, lon),
      });
    }
  }
  return [...stations.values()];
}

export function stationTraffic(index, stations, refs) {
  const out = [];
  for (const [i, ref] of refs) {
    const { poly } = index.edges[i];
    const middle = poly.at(poly.len / 2);
    const best = stations
      .filter((s) => s.ref === ref)
      .map((s) => ({ ...s, dist: hyp(s.x - middle.x, s.z - middle.z), near: poly.project(s.x, s.z).dist }))
      .sort((p, q) => p.dist - q.dist)[0];
    if (best && best.dist <= STATION_REACH)
      out.push({ edge: i, perDay: best.perDay, counted: best.near <= STATION_NEAR ? 1 : 0 });
  }
  return out;
}
