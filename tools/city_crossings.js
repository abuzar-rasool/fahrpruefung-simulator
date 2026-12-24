import { hyp } from '../js/core/util.js';

const CROSSING_REACH = 9;
const SAME_CROSSING = 15;
const PLACE_REACH = 30;
const STEP = 8;
export const CROSSING_KINDS = ['zebra', 'signals', 'island'];
export const PLACE_KINDS = ['school', 'kindergarten', 'playground'];
export const CROSSING_FIELDS = ['x', 'z', 'edge', 's', 'kind'];
export const PLACE_FIELDS = ['x', 'z', 'edge', 's', 'kind'];

export function crossingKind(tags = {}) {
  if (tags.highway !== 'crossing' || tags.crossing === 'no') return null;
  if (tags.crossing === 'traffic_signals' || tags['crossing:signals'] === 'yes') return 'signals';
  if (tags.crossing === 'zebra' || tags['crossing:markings'] === 'zebra' || tags.crossing_ref === 'zebra')
    return 'zebra';
  return tags['crossing:island'] === 'yes' ? 'island' : null;
}

const tenth = (v) => Math.round(v * 10) / 10;

function besideStreets(elements, isRoad) {
  const street = new Set();
  const other = new Set();
  for (const el of elements)
    if (el.type === 'way' && el.tags?.highway)
      for (const id of el.nodes || []) (isRoad(el.tags) ? street : other).add(id);
  return (id) => other.has(id) && !street.has(id);
}

const POINT = { zebra: 'crossing', signals: 'signals' };

function mappedPoints(elements, to, inside, isRoad) {
  const points = [];
  const beside = besideStreets(elements, isRoad);
  for (const el of elements) {
    if (el.type !== 'node' || !el.tags) continue;
    const crossing = beside(el.id) ? null : POINT[crossingKind(el.tags)];
    const kind = crossing || (el.tags.highway === 'bus_stop' ? 'bus' : null);
    if (!kind) continue;
    const { x, z } = to(el.lat, el.lon);
    if (inside(x, z)) points.push([kind, tenth(x), tenth(z)]);
  }
  return points;
}

export function streetFurniture(elements, to, inside, isRoad = () => true) {
  const points = mappedPoints(elements, to, inside, isRoad);
  return {
    streetPoints: points.filter(([kind]) => kind !== 'signals'),
    signalCrossings: points.filter(([kind]) => kind === 'signals').map(([, ...at]) => at),
  };
}

const onRoads = (e) => e.open && !/^(motorway|ramp)$/.test(e.kind);

export function crossings(index, elements, to) {
  const found = [];
  for (const el of elements) {
    if (el.type !== 'node') continue;
    const kind = crossingKind(el.tags);
    if (!kind) continue;
    const { x, z } = to(el.lat, el.lon);
    const hit = index.near(x, z, CROSSING_REACH, onRoads)[0];
    if (hit) found.push({ ...hit.edge.poly.at(hit.s), edge: hit.edge.i, s: hit.s, kind: CROSSING_KINDS.indexOf(kind) });
  }
  found.sort((p, q) => p.edge - q.edge || p.s - q.s || p.kind - q.kind);
  const out = [];
  for (const c of found) {
    const last = out.at(-1);
    if (last && last.edge === c.edge && c.s - last.s <= SAME_CROSSING) last.kind = Math.min(last.kind, c.kind);
    else out.push(c);
  }
  return out;
}

function outline(el, to) {
  if (el.type === 'node') return [[to(el.lat, el.lon)]];
  const lines = el.type === 'way' ? [el.geometry] : (el.members || []).map((m) => m.geometry);
  return lines.filter(Boolean).map((line) => line.filter(Boolean).map((p) => to(p.lat, p.lon)));
}

function* alongLine(line) {
  yield line[0];
  for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1], line[k]];
    const n = Math.max(1, Math.ceil(hyp(b.x - a.x, b.z - a.z) / STEP));
    for (let i = 1; i <= n; i++) yield { x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n };
  }
}

export function placeKind(tags = {}) {
  if (tags.access === 'private' || tags.access === 'no') return null;
  const kind = tags.leisure === 'playground' ? 'playground' : tags.amenity;
  return PLACE_KINDS.includes(kind) ? kind : null;
}

export function placesByRoad(index, elements, to) {
  const out = new Map();
  for (const el of elements) {
    const kind = placeKind(el.tags);
    if (!kind) continue;
    const streets = new Map();
    for (const line of outline(el, to))
      for (const p of line.length ? alongLine(line) : [])
        for (const hit of index.near(p.x, p.z, PLACE_REACH, onRoads)) {
          const street = hit.edge.name || 'q' + hit.edge.i;
          if (!(streets.get(street)?.dist <= hit.dist)) streets.set(street, hit);
        }
    for (const hit of streets.values()) {
      const place = { ...hit.edge.poly.at(hit.s), edge: hit.edge.i, s: hit.s, kind: PLACE_KINDS.indexOf(kind) };
      const key = place.edge + '|' + place.kind + '|' + Math.round(place.s / 60);
      if (!out.has(key)) out.set(key, place);
    }
  }
  return [...out.values()].sort((p, q) => p.edge - q.edge || p.s - q.s || p.kind - q.kind);
}
