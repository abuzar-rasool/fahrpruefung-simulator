import { OpenList } from '../js/core/open-list.js';
import { boundsOf } from '../js/core/util.js';
import { DRIVABLE, lineIndex, onewayOf } from './build_city.js';
import { cityRegion } from './city_region.js';

const FAST = /^(motorway|motorway_link|trunk|trunk_link)$/;
const FAST_REACH = 6000;
const FAST_MARGIN = 60;
const drivable = new RegExp(DRIVABLE);

const refsOf = (tags) => (tags.ref || '').split(';').map((ref) => ref.trim());

const matches = ({ ref, class: kinds }, tags) =>
  drivable.test(tags.highway || '') &&
  (!kinds || kinds.includes(tags.highway)) &&
  (!ref || refsOf(tags).some((r) => ref.includes(r)));

export const outerRoadTest =
  ({ roads = [] }) =>
  (tags) =>
    FAST.test(tags.highway || '') || roads.some((road) => matches(road, tags));

function runsInside(points, keep) {
  const runs = [];
  let run = [];
  for (const p of [...points, null]) {
    if (p && keep(p)) run.push(p);
    else {
      if (run.length > 1) runs.push(run);
      run = [];
    }
  }
  return runs;
}

function namedLines(roads, ways, to) {
  return roads.flatMap((road) => {
    const { s, w, n, e } = road.box;
    const keep = ({ lat, lon }) => lat >= s && lat <= n && lon >= w && lon <= e;
    const lines = ways
      .filter((way) => matches(road, way.tags))
      .flatMap((way) => runsInside(way.geometry, keep))
      .map((run) => ({ pts: run.map((p) => to(p.lat, p.lon)), r: road.margin }));
    if (!lines.length) throw new Error(`No road matches ${JSON.stringify(road)} in "roads" of the record`);
    return lines;
  });
}

function distances(segments, isIn, back) {
  const next = new Map();
  for (const { a, b, len } of segments) {
    const [from, to] = back ? [b, a] : [a, b];
    if (isIn(to)) continue;
    (next.get(from) || next.set(from, []).get(from)).push([to, len]);
  }
  const far = new Map();
  const open = new OpenList();
  for (const from of next.keys())
    if (isIn(from)) {
      far.set(from, 0);
      open.push(from, 0);
    }
  while (open.size) {
    const at = open.pop();
    const { d } = open;
    if (d > far.get(at)) continue;
    for (const [to, len] of next.get(at) || [])
      if (d + len < (far.get(to) ?? Infinity) && d + len <= FAST_REACH) {
        far.set(to, d + len);
        open.push(to, d + len);
      }
  }
  return far;
}

export function throughLines(ways, isKept, to) {
  const at = new Map();
  const segments = [];
  for (const { tags, nodes, geometry } of ways) {
    if (!FAST.test(tags.highway || '')) continue;
    const oneway = onewayOf(tags);
    for (const [i, id] of nodes.entries()) if (!at.has(id)) at.set(id, to(geometry[i].lat, geometry[i].lon));
    for (let i = 1; i < nodes.length; i++) {
      const [a, b] = [nodes[i - 1], nodes[i]];
      const len = Math.hypot(at.get(a).x - at.get(b).x, at.get(a).z - at.get(b).z);
      if (oneway >= 0) segments.push({ a, b, len });
      if (oneway <= 0) segments.push({ a: b, b: a, len });
    }
  }
  const known = new Map();
  const isIn = (id) => {
    if (!known.has(id)) known.set(id, isKept(at.get(id).x, at.get(id).z));
    return known.get(id);
  };
  const from = distances(segments, isIn, false);
  const back = distances(segments, isIn, true);
  const far = (map, id) => (isIn(id) ? 0 : (map.get(id) ?? Infinity));
  return segments
    .filter(({ a, b, len }) => !(isIn(a) && isIn(b)) && far(from, a) + len + far(back, b) <= FAST_REACH)
    .map(({ a, b }) => ({ pts: [at.get(a), at.get(b)], r: FAST_MARGIN }));
}

function testAreas({ starts = [], testArea = 0 }, to) {
  const centres = testArea ? starts.filter(({ test }) => test).map(({ lat, lon }) => to(lat, lon)) : [];
  return {
    inTestArea: (x, z) => centres.some((c) => Math.hypot(c.x - x, c.z - z) <= testArea),
    corners: centres.flatMap(({ x, z }) => [
      { x: x - testArea, z: z - testArea },
      { x: x + testArea, z: z + testArea },
    ]),
  };
}

export function joinedRegion(record, boundaries, outerRoads, to) {
  const { cities, roads = [], through = true } = record;
  const parts = cities.map((city, k) => ({ ...cityRegion(boundaries[k], to), id: city.id, name: city.name }));
  const inCity = (x, z) => parts.some((part) => part.inCity(x, z));
  const { inTestArea, corners: testCorners } = testAreas(record, to);
  const isKept = (x, z) => inCity(x, z) || inTestArea(x, z);
  const lines = [...namedLines(roads, outerRoads, to), ...(through ? throughLines(outerRoads, isKept, to) : [])];
  const nearRoad = lineIndex(lines);
  const corners = parts.flatMap(({ bounds: b }) => [
    { x: b.x0, z: b.z0 },
    { x: b.x1, z: b.z1 },
  ]);
  const widest = lines.reduce((most, { r }) => Math.max(most, r), 0);
  const roadBounds = boundsOf(
    lines.flatMap(({ pts }) => pts),
    widest,
  );
  const cityBounds = boundsOf([...corners, ...testCorners], 0);
  const bounds = {
    x0: Math.min(cityBounds.x0, roadBounds.x0),
    x1: Math.max(cityBounds.x1, roadBounds.x1),
    z0: Math.min(cityBounds.z0, roadBounds.z0),
    z1: Math.max(cityBounds.z1, roadBounds.z1),
  };
  const inside = (x, z) =>
    x >= bounds.x0 &&
    x <= bounds.x1 &&
    z >= bounds.z0 &&
    z <= bounds.z1 &&
    (parts.some((part) => part.inside(x, z)) || inTestArea(x, z) || nearRoad(x, z));
  return { parts, outer: parts.flatMap((part) => part.outer), inCity, inside, exits: {}, bounds, lines };
}

export function signRegion(record, boundaries, outerRoads, to) {
  const wanted = record.cities.map(({ id }) => record.mapillary.cities.includes(id));
  const only = { cities: record.cities.filter((_, k) => wanted[k]), roads: record.roads, through: false };
  return joinedRegion(
    only,
    boundaries.filter((_, k) => wanted[k]),
    outerRoads,
    to,
  );
}
