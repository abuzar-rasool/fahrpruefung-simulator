import { gridAdd, gridNear, makeGrid } from '../js/core/grid.js';
import { streetIndex } from './street_index.js';

const SIGN = /city_limit|DE:31[01]\b/;
const LEAVING = /DE:311\b/;
const SNAP = 20;
const SAME_SIGN = 40;
const SIGNED = 400;
const STEP = 5;
const LOOK = 120;
const AROUND = 100;
const ALONG = 0.7;
const FAST = /^(motorway|ramp)$/;

export const LIMIT_FIELDS = ['edge', 'permille', 'dir', 'into', 'from', 'mapped'];

const onStreets = (edge) => edge.open && !FAST.test(edge.kind);

function nameOf(tags) {
  const text = tags.name || tags['city_limit:name'] || /DE:31[01]\[([^\]]+)\]/.exec(tags.traffic_sign)?.[1];
  return (text || '').replace(/\s+/g, ' ').trim();
}

function headingInto(tags, wayDirection) {
  const told = tags['traffic_sign:direction'] || tags.direction || '';
  const leaving = tags.city_limit === 'end' || (LEAVING.test(tags.traffic_sign) && !/DE:310/.test(tags.traffic_sign));
  if (/^(forward|backward)$/.test(told)) {
    const along = wayDirection();
    if (!along) return null;
    const sign = (told === 'forward') === !leaving ? 1 : -1;
    return { x: along.x * sign, z: along.z * sign };
  }
  if (!/^\d+(\.\d+)?$/.test(told)) return null;
  const facing = (Number(told) * Math.PI) / 180;
  const sign = leaving ? 1 : -1;
  return { x: Math.sin(facing) * sign, z: -Math.cos(facing) * sign };
}

function housesAround(elements, to) {
  const grid = makeGrid();
  for (const { type, tags, geometry } of elements) {
    if (type !== 'way' || !tags?.building || !geometry?.length) continue;
    const { x, z } = to(geometry[0].lat, geometry[0].lon);
    gridAdd(grid, { x, z }, x, z);
  }
  return (p) =>
    gridNear(grid, p.x, p.z, AROUND).filter((k) => Math.hypot(grid.items[k].x - p.x, grid.items[k].z - p.z) < AROUND)
      .length;
}

function towardsHouses({ edge, s }, houses) {
  const at = (d) => {
    const q = edge.poly.at(s);
    const inside = s + d >= 0 && s + d <= edge.poly.len;
    if (inside) return edge.poly.at(s + d);
    return { x: q.x + q.dx * d, z: q.z + q.dz * d };
  };
  return Math.sign(houses(at(LOOK)) - houses(at(-LOOK)));
}

function wayDirections(elements, to) {
  const at = new Map();
  for (const { type, tags, nodes, geometry } of elements) {
    if (type !== 'way' || !tags?.highway) continue;
    for (const [i, id] of nodes.entries()) {
      const [a, b] = [geometry[Math.max(0, i - 1)], geometry[Math.min(nodes.length - 1, i + 1)]];
      if (!at.has(id)) at.set(id, [a, b]);
    }
  }
  return (id) => {
    const pair = at.get(id)?.map((p) => to(p.lat, p.lon));
    return pair && { x: pair[1].x - pair[0].x, z: pair[1].z - pair[0].z };
  };
}

export function mappedLimits(index, elements, to, townAt) {
  const directions = wayDirections(elements, to);
  const houses = housesAround(elements, to);
  const found = [];
  let unclear = 0;
  for (const el of elements) {
    if (el.type !== 'node' || !SIGN.test(el.tags?.traffic_sign || '')) continue;
    const p = to(el.lat, el.lon);
    const hit = index.near(p.x, p.z, SNAP, onStreets)[0];
    if (!hit) continue;
    const q = hit.edge.poly.at(hit.s);
    const heading = headingInto(el.tags, () => directions(el.id));
    const along = heading ? (heading.x * q.dx + heading.z * q.dz) / (Math.hypot(heading.x, heading.z) || 1) : 0;
    const dir = Math.abs(along) > ALONG ? Math.sign(along) : towardsHouses(hit, houses);
    if (!dir) {
      unclear++;
      continue;
    }
    const inTown = { x: q.x + q.dx * dir * LOOK, z: q.z + q.dz * dir * LOOK };
    const into = nameOf(el.tags) || townAt(inTown.x, inTown.z);
    if (into) found.push({ edge: hit.edge, s: hit.s, dir, into, from: '', mapped: 1, x: q.x, z: q.z });
  }
  found.sort((a, b) => a.edge.i - b.edge.i || a.dir - b.dir || a.s - b.s);
  const kept = [];
  for (const row of found) {
    const last = kept.at(-1);
    if (!last || last.edge !== row.edge || last.dir !== row.dir || row.s - last.s > SAME_SIGN) kept.push(row);
  }
  return { rows: kept, unclear };
}

export function borderLimits(index, townAt, signed) {
  const rows = [];
  for (const edge of index.edges.filter(onStreets)) {
    const { poly } = edge;
    let before = null;
    for (let s = 0; ; s += STEP) {
      const at = Math.min(s, poly.len);
      const p = poly.at(at);
      const town = townAt(p.x, p.z);
      if (before && town && town !== before) {
        const known = signed.some(
          (row) => row.edge.name === edge.name && Math.hypot(row.x - p.x, row.z - p.z) < SIGNED,
        );
        if (!known) rows.push({ edge, s: at, dir: 1, into: town, from: before, mapped: 0, x: p.x, z: p.z });
      }
      before = town;
      if (at === poly.len) break;
    }
  }
  return rows;
}

export function cityLimits(graph, elements, to, townAt, log = console.log) {
  const index = streetIndex(graph);
  const { rows: signed, unclear } = mappedLimits(index, elements, to, townAt);
  const derived = borderLimits(index, townAt, signed);
  const names = [...new Set([...signed, ...derived].flatMap(({ into, from }) => [into, from]))].sort();
  const rows = [...signed, ...derived]
    .map(({ edge, s, dir, into, from, mapped }) => [
      edge.i,
      Math.round((1000 * s) / (edge.poly.len || 1)),
      dir,
      names.indexOf(into),
      names.indexOf(from),
      mapped,
    ])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  log(
    `  ${signed.length} mapped city-limit signs (${unclear} without a clear side), ${derived.length} at a city border`,
  );
  return { fields: LIMIT_FIELDS, names, rows };
}
