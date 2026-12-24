import fs from 'node:fs';
import path from 'node:path';
import { carriedOver, startFrom } from '../js/core/starts.js';
import { decodeBuildingTile } from '../js/core/tiles.js';
import { marketFrontages } from '../js/data/offenbach-frontages.js';
import { forecourtTrees, offenbachPlaces } from '../js/data/offenbach-places.js';
import { CITY, cityTown, pointInRing } from './build_city.js';
import { buildingGroup } from './build_city_buildings.js';
import { simplify } from './build_towns.js';

const HAND_CHECKED = {
  [CITY.id]: {
    town: cityTown,
    places: offenbachPlaces,
    frontages: marketFrontages,
    forecourtTrees,
    credit: 'Marktplatz frontage observations · robffm / Mapillary · CC BY-SA 4.0 · see docs/CREDITS.md',
  },
};
const r2 = (v) => Math.round(v * 100) / 100;
const SAME_ENTRANCE = 250;
const SAME_PART = 1;
const FRONTS = { version: 1, file: 'fronts.json' };

const originOf = ({ lat, lon, shift = { dx: 0, dz: 0 } }) => [lat, lon, shift.dx, shift.dz];

function carriedHand({ places, frontages, forecourtTrees: trees }, areas, from, into) {
  const at = from.join() === into.join() ? (p) => p : (p) => carriedOver(p, from, into).map((v) => r2(v));
  return {
    places: places.map((place) => {
      const [x, z] = at([place.x, place.z]);
      return { ...place, x, z };
    }),
    trees: trees.map(at),
    areas: areas.map(([name, ...p]) => [name, ...at(p)]),
    frontages: Object.entries(frontages).map(([key, front]) => {
      const [x, z] = at(key.split(',').map(Number));
      const { shops } = front;
      return {
        x,
        z,
        front: shops ? { ...front, shops: shops.map(([a, b, ...name]) => [...at([a, b]), ...name]) } : front,
      };
    }),
  };
}

export function handChecked(record) {
  const start = (record.starts || []).find(({ town }) => town);
  if (!start) return null;
  const known = HAND_CHECKED[start.town];
  if (!known) throw new Error(`${record.id}: no hand-checked town "${start.town}" for the start ${start.id}`);
  const town = known.town();
  const hand = carriedHand(known, town.areas, originOf(town), originOf(record));
  return { ...hand, credit: known.credit, start: start.id, town: { ...town, areas: hand.areas } };
}

export function bundledHand(id) {
  const known = HAND_CHECKED[id];
  if (!known) return null;
  const origin = originOf(known.town());
  return carriedHand(known, [], origin, origin);
}

export const cityList = ({ cities }, { parts }, at) =>
  cities.map(({ id, name, relation }, k) => ({
    id,
    name,
    relation,
    outline: parts[k].outer.map((ring) => simplify(ring, 2).flatMap(at)),
  }));

export function cityAt(cities, x, z) {
  const inRing = (flat) => {
    const ring = [];
    for (let k = 0; k + 1 < flat.length; k += 2) ring.push({ x: flat[k], z: flat[k + 1] });
    return pointInRing(ring, x, z);
  };
  return cities.find(({ outline }) => outline.some(inRing)) || null;
}

const tenths = ({ x, z }) => [x, z].map((v) => Math.round(v * 10) / 10);

export function startList({ starts }, cities, graph, hand, to, { geoOf = () => null, exitsOf }) {
  return starts.map(({ id, pack, name, lat, lon, test, autobahn }) => {
    const at = hand?.start === id ? graph.start : tenths(to(lat, lon));
    const geo = pack ? geoOf(pack) : null;
    const exits = autobahn
      ? Object.fromEntries(Object.entries(exitsOf(autobahn)).map(([ref, p]) => [ref, tenths(p)]))
      : {};
    const old = pack ? { pack, ...(geo ? { geo } : {}) } : {};
    return { id, name, city: cityAt(cities, ...at)?.id, at, test: !!test, exits, ...old };
  });
}

export function markFullTests(graph, hasRoutes) {
  graph.starts = graph.starts.map((start) => ({
    ...start,
    exam: start.test && hasRoutes(startFrom({ ...graph, starts: [{ ...start, exam: true }] }, start.id)),
  }));
}

export function joinedPlaces(hand, entrances) {
  const known = hand.places.filter(({ kind }) => kind === 'entrance');
  const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < SAME_ENTRANCE;
  return [...hand.places, ...entrances.filter((e) => !known.some((k) => near(k, e)))];
}

export function groupsOf(parts) {
  const counts = new Map();
  for (const { id } of parts) if (id) counts.set(id, (counts.get(id) || 0) + 1);
  return ({ id }) => (counts.get(id) > 1 ? buildingGroup(id) : 0);
}

export function siteTest(town, to) {
  const { origin, area = [], drop = [] } = town.site;
  const o = to(origin.lat, origin.lon);
  const local = (poly) => poly.map(([x, z]) => ({ x: o.x + x, z: o.z + z }));
  const within = (polys) => {
    const rings = polys.map(local);
    return (p) => rings.some((ring) => pointInRing(ring, p.x, p.z));
  };
  return { onSite: within(area), outdated: within(drop) };
}

export function* tilesIn(dir, index) {
  for (const [i, j] of index.buildings.tiles)
    yield decodeBuildingTile(new Uint8Array(fs.readFileSync(path.join(dir, `t_${i}_${j}.bin`))));
}

export const frontsIn = ({ dir, index }) =>
  index.fronts ? JSON.parse(fs.readFileSync(path.join(dir, index.fronts.file), 'utf8')).fronts : null;

export function addFrontages(dir, index, { frontages, credit }) {
  const nearest = frontages.map(() => ({ gap: SAME_PART }));
  for (const { parts } of tilesIn(dir, index))
    for (const [, [x, z]] of parts)
      for (const [k, front] of frontages.entries()) {
        const gap = Math.hypot(front.x - x, front.z - z);
        if (gap < nearest[k].gap) nearest[k] = { gap, key: x + ',' + z };
      }
  const lost = frontages.filter((_, k) => !nearest[k].key);
  if (lost.length)
    throw new Error(
      `${lost.length} hand-checked fronts have no building any more: ${lost.map(({ x, z }) => `${x}/${z}`).join(', ')}`,
    );
  const fronts = Object.fromEntries(frontages.map(({ front }, k) => [nearest[k].key, front]));
  const text = JSON.stringify({ version: FRONTS.version, attribution: [credit], fronts }) + '\n';
  fs.writeFileSync(path.join(dir, FRONTS.file), text);
  index.fronts = { file: FRONTS.file, bytes: Buffer.byteLength(text) };
  index.attribution.push(credit);
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index) + '\n');
}
