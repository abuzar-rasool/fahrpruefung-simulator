import { gridAddSegment, gridNear, makeGrid } from '../js/core/grid.js';
import { Poly } from '../js/core/util.js';
import { projector } from './build_city.js';

const ONEWAY = 1;
const DEAD_END = 8;
const PARKING_LOT = 32;
const PRIVATE = 128;

export function graphProjection(graph) {
  const [lat, lon, dx, dz] = graph.geo;
  const { to, back } = projector(lat, lon);
  return {
    to(la, lo) {
      const p = to(la, lo);
      return { x: p.x + dx, z: p.z + dz };
    },
    back: (x, z) => back(x - dx, z - dz),
  };
}

export function graphBox(graph, margin = 60) {
  const xs = graph.nodes.map((n) => n[0]);
  const zs = graph.nodes.map((n) => n[1]);
  const { back } = graphProjection(graph);
  const sw = back(Math.min(...xs) - margin, Math.max(...zs) + margin);
  const ne = back(Math.max(...xs) + margin, Math.min(...zs) - margin);
  return { s: sw.lat, w: sw.lon, n: ne.lat, e: ne.lon };
}

export const inBox = (box, lat, lon) => lat >= box.s && lat <= box.n && lon >= box.w && lon <= box.e;

export const plainStreet = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/str\.|strasse/g, 'str')
    .replace(/[^a-z0-9äöü]/g, '');

export function streetIndex(graph) {
  const segments = makeGrid();
  const arms = new Map();
  const edges = graph.edges.map(([a, b, kind, flags, , name, shape], i) => {
    const points = [{ x: graph.nodes[a][0], z: graph.nodes[a][1] }];
    for (let k = 0; k + 1 < shape.length; k += 2) points.push({ x: shape[k], z: shape[k + 1] });
    points.push({ x: graph.nodes[b][0], z: graph.nodes[b][1] });
    const poly = new Poly(points);
    const edge = {
      i,
      a,
      b,
      kind,
      name: graph.names[name] || '',
      poly,
      oneway: !!(flags & ONEWAY),
      open: !(flags & (PARKING_LOT | PRIVATE)),
      through: !(flags & (DEAD_END | PARKING_LOT | PRIVATE)),
    };
    for (let k = 0; k + 1 < poly.p.length; k++) gridAddSegment(segments, edge, poly.p[k], poly.p[k + 1]);
    for (const n of [a, b]) arms.set(n, (arms.get(n) || []).concat(edge));
    return edge;
  });
  function near(x, z, reach, keep = (edge) => edge.open) {
    const hits = new Set(gridNear(segments, x, z, reach).map((k) => segments.items[k]));
    return [...hits]
      .filter(keep)
      .map((edge) => ({ edge, ...edge.poly.project(x, z) }))
      .filter((hit) => hit.dist <= reach)
      .sort((p, q) => p.dist - q.dist || p.edge.i - q.edge.i);
  }
  return { graph, edges, near, arms: (n) => arms.get(n) || [] };
}

export const otherEnd = (edge, node) => (edge.a === node ? edge.b : edge.a);

export function walkEdges(index, starts, reach, keep) {
  const best = new Map();
  const queue = starts.map((edge) => ({ edge, from: edge, distance: 0, length: 0 }));
  while (queue.length) {
    queue.sort((p, q) => p.distance - q.distance || p.edge.i - q.edge.i || p.from.i - q.from.i);
    const { edge, from, distance, length } = queue.shift();
    if (best.has(edge.i)) continue;
    best.set(edge.i, { edge, from, distance });
    const travelled = distance + length;
    if (travelled > reach) continue;
    for (const node of [edge.a, edge.b])
      for (const next of index.arms(node))
        if (!best.has(next.i) && keep(edge, next))
          queue.push({ edge: next, from, distance: travelled, length: next.poly.len });
  }
  return [...best.values()];
}
