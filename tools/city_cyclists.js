import { gridAddSegment, gridNear, makeGrid } from '../js/core/grid.js';
import { Poly } from '../js/core/util.js';
import { DRIVABLE, onewayOf } from './build_city.js';

const REACH = 6;
const SAME_DIRECTION = 0.8;
const PLACES = [0.2, 0.35, 0.5, 0.65, 0.8];
const forCars = new RegExp(DRIVABLE);
const SIDES = ['cycleway', 'cycleway:left', 'cycleway:right', 'cycleway:both'];
export const BOTH_WAYS_FIELDS = ['edge'];

export function cyclistsBothWays(tags) {
  const sides = SIDES.map((side) => tags[side] || '');
  if (sides.some((value) => /track|separate/.test(value))) return false;
  return tags['oneway:bicycle'] === 'no' || sides.some((value) => /^opposite/.test(value));
}

function oneWayStreets(elements, to) {
  const segments = makeGrid();
  for (const { type, tags, geometry } of elements) {
    const direction = type === 'way' && geometry && forCars.test(tags?.highway || '') ? onewayOf(tags) : 0;
    const points = direction ? geometry.filter(Boolean).map((p) => to(p.lat, p.lon)) : [];
    if (points.length < 2) continue;
    const poly = new Poly(direction < 0 ? points.reverse() : points);
    const street = { poly, open: cyclistsBothWays(tags) };
    for (let k = 1; k < poly.p.length; k++) gridAddSegment(segments, street, poly.p[k - 1], poly.p[k]);
  }
  return ({ x, z, dx, dz }) => {
    let nearest = null;
    for (const street of new Set(gridNear(segments, x, z, REACH).map((k) => segments.items[k]))) {
      const { s, dist } = street.poly.project(x, z);
      const along = street.poly.at(s);
      if (dist > (nearest?.dist ?? REACH) || along.dx * dx + along.dz * dz < SAME_DIRECTION) continue;
      nearest = { street, dist };
    }
    return nearest?.street;
  };
}

export function bothWaysStreets(index, elements, to) {
  const streetAt = oneWayStreets(elements, to);
  const isOpen = ({ poly }) =>
    PLACES.filter((part) => streetAt(poly.at(part * poly.len))?.open).length > PLACES.length / 2;
  return index.edges.filter((edge) => edge.oneway && isOpen(edge)).map(({ i }) => ({ edge: i }));
}
