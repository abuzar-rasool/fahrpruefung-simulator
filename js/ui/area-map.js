import { pointAt } from '../core/geo.js';
import { MAP, cityGraphUrl, realTown } from '../core/map.js';
import { mapOf } from '../core/place-maps.js';
import { Poly, hyp } from '../core/util.js';
import { worldMapUrl } from '../core/world-format.js';
import { WORLD_BY_ID } from '../data/cities.js';
import { EXAM_AREAS } from '../data/exam-areas.js';
import { PLACES, PLACE_CITIES } from '../data/places.js';
import { packHere } from '../sim/place-spots.js';
import { roamSpot, startDirections } from '../sim/roam.js';
import { placeNames } from './map-names.js';

const HALF_WIDTH = { motorway: 6, ramp: 2.5, main: 5, land: 3.5, town: 3.2, zone: 2.8 };
const NOT_FOR_DRIVING = 8 | 32 | 128;
const ONE_WAY = 1;
const ROOM = 700;
const BESIDE = { same: 5, loaded: 300 };
const LOADED = new Map();

export const placesIn = (cityId) => PLACES.filter((place) => place.city === cityId && mapOf(place));
export const centresIn = (cityId) => placesIn(cityId).filter(({ testCentre }) => testCentre);
const practiceMap = (place) => place.pack || mapOf(place);
export const practicePlaces = (cityId) =>
  placesIn(cityId).filter((place, i, all) => all.findIndex((one) => practiceMap(one) === practiceMap(place)) === i);
export const startIn = (cityId) => placesIn(cityId).find(({ start }) => start) || placesIn(cityId)[0];
export const CITY_LIST = PLACE_CITIES.map((city) => ({
  ...city,
  at: PLACES.find((place) => place.city === city.id && place.start).at,
}));
export const citiesFor = (purpose) =>
  CITY_LIST.filter(({ id }) => (purpose === 'exam' ? centresIn(id) : placesIn(id)).length);

const isHere = (cityId) => !!packHere() && placesIn(cityId).some((place) => mapOf(place) === packHere());

function frameOf(cityId) {
  return isHere(cityId) ? realTown().geo : [...placesIn(cityId)[0].at, 0, 0];
}

export const pointOn = (cityId, at) => pointAt(frameOf(cityId), at);

export function streetsOf(graph, shift, pack) {
  return graph.edges.flatMap((edge) => {
    if (!edge || edge[3] & NOT_FOR_DRIVING) return [];
    const [a, b, kind, flags, , name, shape] = edge;
    const points = [graph.nodes[a], ...pairs(shape), graph.nodes[b]].map(([x, z]) => ({
      x: x + shift.x,
      z: z + shift.z,
    }));
    const poly = new Poly(points);
    const [xs, zs] = [points.map((p) => p.x), points.map((p) => p.z)];
    const bb = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const oneway = !!(flags & ONE_WAY);
    return { kind, street: graph.names[name], oneway, hw: HALF_WIDTH[kind] || 3, len: poly.len, poly, bb, pack, shift };
  });
}

const pairs = (flat) => Array.from({ length: flat.length >> 1 }, (_, i) => [flat[i * 2], flat[i * 2 + 1]]);

function loadPack(pack) {
  if (!LOADED.has(pack))
    LOADED.set(
      pack,
      (WORLD_BY_ID[pack] ? fetch(worldMapUrl(pack), { cache: 'no-cache' }) : fetch(cityGraphUrl(pack)))
        .then((answer) => (answer.ok ? answer.json() : null))
        .catch(() => null),
    );
  return LOADED.get(pack);
}

function boundsOf(points) {
  const [xs, zs] = [points.map(({ x }) => x), points.map(({ z }) => z)];
  return {
    minX: Math.min(...xs) - ROOM,
    maxX: Math.max(...xs) + ROOM,
    minZ: Math.min(...zs) - ROOM,
    maxZ: Math.max(...zs) + ROOM,
  };
}

const ringsOf = (rings, shift) =>
  (rings || []).map((ring) => pairs(ring).map(([x, z]) => ({ x: x + shift.x, z: z + shift.z })));

const canStartOn = (road) => !!road.pack || startDirections(MAP, road).length > 0;
export const streetName = (spot) => spot.street || MAP.edges[spot.edgeId]?.street || '';

export function startNear(one, spotAt) {
  const middle = spotAt(one.x, one.z);
  const isThere = (spot) => !!spot && (one.kind !== 'street' || streetName(spot) === one.name[0]);
  if (isThere(middle) || one.kind !== 'street') return { spot: middle, isThere: isThere(middle) };
  const road = one.edges.find(canStartOn);
  const q = road?.poly.at(road.len / 2);
  const other = q && spotAt(q.x, q.z);
  return isThere(other) ? { spot: other, isThere: true } : { spot: middle, isThere: false };
}
const CITY_NAMES = PLACE_CITIES.map(({ shortDe }) => shortDe);
const partOf = (graph, shift, roads) => ({
  roads,
  names: placeNames(graph, { shift, roads, cities: CITY_NAMES, canStart: canStartOn }),
  water: ringsOf(graph.water, shift),
  green: ringsOf(graph.green, shift),
});

const HERE = { x: 0, z: 0 };
export const townHere = () => partOf(realTown() || {}, HERE, MAP.edgeList);

const within = ([minX, maxX, minZ, maxZ], [x, z]) => x > minX && x < maxX && z > minZ && z < maxZ;

export function onlyCity(graph, cityId) {
  const box = graph.boxes?.[cityId];
  if (!box) return graph;
  const inBox = ([, , x, z]) => within(box, [x, z]);
  return {
    ...graph,
    areas: graph.areas?.filter(([, x, z]) => within(box, [x, z])),
    landmarks: graph.landmarks?.filter(inBox),
    edges: graph.edges.filter((edge) => edge && [edge[0], edge[1]].some((node) => within(box, graph.nodes[node]))),
  };
}

const boxAt = (box, { x, z }) => box && { minX: box[0] + x, maxX: box[1] + x, minZ: box[2] + z, maxZ: box[3] + z };

export function cityWorld(cityId, onPart) {
  const frame = frameOf(cityId);
  const here = packHere();
  const places = placesIn(cityId);
  const areas = places.flatMap(({ id }) => EXAM_AREAS[id] || []);
  const packs = [...new Set(places.map(mapOf))];
  const built = packs.includes(here) && !MAP.world;
  for (const pack of packs.filter((id) => !built || id !== here))
    loadPack(pack).then((whole) => {
      if (!whole) return;
      const graph = onlyCity(whole, cityId);
      const [, , x0, z0] = graph.geo;
      const at = pointAt(frame, graph.geo);
      const shift = { x: at.x - x0, z: at.z - z0 };
      const bounds = boxAt(graph.boxes?.[cityId], shift);
      onPart({ ...partOf(graph, shift, streetsOf(graph, shift, pack)), ...(bounds && { bounds }) });
    });
  return {
    ...(built ? townHere() : partOf({}, HERE, [])),
    bounds: boundsOf([...places.map(({ at }) => at), ...areas].map((at) => pointAt(frame, at))),
  };
}

export const examArea = ({ id, city }) => (EXAM_AREAS[id] || []).map((at) => pointOn(city, at));

const canStart = ({ pack, kind }) => pack && kind !== 'motorway' && kind !== 'ramp';

export function streetElsewhere(roads, x, z) {
  let best = null;
  for (const road of roads) {
    if (!canStart(road)) continue;
    const at = road.poly.project(x, z);
    if (!best || at.dist < best.at.dist) best = { road, at };
  }
  if (!best) return null;
  const { road, at } = best;
  const q = road.poly.at(at.s);
  const name = road.street || '';
  return {
    pack: road.pack,
    at: [Math.round(q.x - road.shift.x), Math.round(q.z - road.shift.z)],
    x: q.x,
    z: q.z,
    street: name,
    de: name || 'Straße ohne Namen',
    en: name || 'Unnamed street',
  };
}

export function streetInCity(cityId, roads, x, z, options) {
  const away = (spot) => (spot ? hyp(spot.x - x, spot.z - z) : Infinity);
  const here = isHere(cityId) ? roamSpot(MAP, x, z, options) : null;
  const elsewhere = streetElsewhere(roads, x, z);
  if (!MAP.world) return away(elsewhere) < away(here) ? elsewhere : here;
  return away(here) < Math.min(BESIDE.loaded, away(elsewhere) + BESIDE.same) ? here : elsewhere;
}
