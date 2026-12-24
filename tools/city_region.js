import { CITY, lineIndex, pointInRing, rings, withCityWays } from './build_city.js';
import { BUILDING_TILE } from '../js/core/tiles.js';
import { boundsOf } from '../js/core/util.js';

const SAMPLE = 32;

export function areaTest(outer, cell = 100) {
  const border = lineIndex(
    outer.map((pts) => ({ pts, r: cell })),
    cell,
  );
  const inRings = (x, z) => outer.some((ring) => pointInRing(ring, x, z));
  const known = new Map();
  return (x, z) => {
    const [i, j] = [Math.floor(x / cell), Math.floor(z / cell)];
    const key = i + ',' + j;
    if (!known.has(key)) {
      const [mx, mz] = [(i + 0.5) * cell, (j + 0.5) * cell];
      known.set(key, border(mx, mz) ? null : inRings(mx, mz));
    }
    return known.get(key) ?? inRings(x, z);
  };
}

export function cityRegion(boundary, to) {
  const outer = rings(boundary, to).filter((ring) => ring.length > 3);
  if (!outer.length) throw new Error('The boundary relation has no closed outline');
  for (const ring of outer)
    if (Math.hypot(ring[0].x - ring.at(-1).x, ring[0].z - ring.at(-1).z) > 1)
      throw new Error('The boundary relation is not closed');
  const inCity = areaTest(outer);
  const near = lineIndex(outer.map((pts) => ({ pts, r: CITY.cityMargin })));
  const inside = (x, z) => inCity(x, z) || near(x, z);
  return { outer, inCity, inside, exits: {}, bounds: boundsOf(outer.flat(), CITY.cityMargin) };
}

const tileTest = (inside) => (i, j) => {
  const size = BUILDING_TILE.size;
  for (let x = i * size; x <= (i + 1) * size; x += SAMPLE)
    for (let z = j * size; z <= (j + 1) * size; z += SAMPLE) if (inside(x, z)) return true;
  return false;
};

export function openRegion(region, elements, to) {
  const open = withCityWays(region, elements, to);
  return { ...open, touches: tileTest(open.inside) };
}

export function movedRegion(region, { dx, dz }) {
  if (!dx && !dz) return region;
  const { bounds: b, outer, parts } = region;
  const moved = (test) => (x, z) => test(x - dx, z - dz);
  const inside = moved(region.inside);
  return {
    ...region,
    inside,
    inCity: moved(region.inCity),
    touches: tileTest(inside),
    outer: outer.map((ring) => ring.map((p) => ({ x: p.x + dx, z: p.z + dz }))),
    parts: parts?.map((part) => movedRegion(part, { dx, dz })),
    bounds: { x0: b.x0 + dx, x1: b.x1 + dx, z0: b.z0 + dz, z1: b.z1 + dz },
  };
}

const onRef = (tags, ref) => (tags?.ref || '').split(';').some((part) => part.trim() === ref);

export function motorwayExits({ ref, exits }, elements, to) {
  const on = new Set(
    elements
      .filter((el) => el.type === 'way' && el.tags?.highway === 'motorway' && onRef(el.tags, ref))
      .flatMap((el) => el.nodes),
  );
  const found = new Map(exits.map((name) => [name, []]));
  for (const el of elements)
    if (el.type === 'node' && el.tags?.highway === 'motorway_junction' && on.has(el.id))
      found.get(el.tags.ref)?.push(to(el.lat, el.lon));
  const mean = (points, axis) => points.reduce((sum, p) => sum + p[axis], 0) / points.length;
  return Object.fromEntries(
    [...found].map(([name, points]) => {
      if (!points.length) throw new Error(`The ${ref} has no exit ${name} on the map: check "autobahn" in the record`);
      return [name, { x: mean(points, 'x'), z: mean(points, 'z') }];
    }),
  );
}

const SPACE = { from: 9000, least: 1200, most: 9000 };

export function motorwayChoices(elements, to, inside, start) {
  const ways = elements.filter((el) => el.type === 'way' && el.tags?.highway === 'motorway' && el.tags.ref);
  const refs = [...new Set(ways.flatMap((el) => el.tags.ref.split(';').map((part) => part.trim())))];
  const choices = refs.flatMap((ref) => {
    const on = new Set(ways.filter((el) => onRef(el.tags, ref)).flatMap((el) => el.nodes));
    const points = new Map();
    for (const el of elements)
      if (el.type === 'node' && el.tags?.highway === 'motorway_junction' && /^\d+[a-z]?$/.test(el.tags.ref || ''))
        if (on.has(el.id)) {
          const p = to(el.lat, el.lon);
          if (inside(p.x, p.z) && !points.has(el.tags.ref)) points.set(el.tags.ref, p);
        }
    const names = [...points.keys()].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
    const away = (a, b) => Math.hypot(points.get(a).x - points.get(b).x, points.get(a).z - points.get(b).z);
    const found = [];
    for (const order of [names, [...names].reverse()])
      for (const [i, from] of order.entries())
        for (const [k, exit] of order.slice(i + 1).entries()) {
          if (away(from, exit) < SPACE.least || away(from, exit) > SPACE.most) continue;
          const further = order[i + k + 2];
          const far = Math.hypot(points.get(from).x - start.x, points.get(from).z - start.z);
          if (far > SPACE.from) continue;
          found.push({ ref, exits: further ? [from, exit, further] : [from, exit], cost: far + away(from, exit) });
        }
    return found;
  });
  return choices.sort((a, b) => a.cost - b.cost).map(({ ref, exits }) => ({ ref, exits }));
}
