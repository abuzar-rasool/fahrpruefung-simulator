import path from 'node:path';
import { CITY_BY_ID } from '../js/data/cities.js';

const WIDTH = 1000;
const ROADS = {
  minor: ['zone', 'town'],
  main: ['main', 'land'],
  fast: ['motorway', 'ramp'],
};
const VIEWS = {
  offenbach: { box: [-1500, -1900, 2700, 2300] },
  frankfurt: { box: [-900, -900, 900, 900] },
  paderborn: { box: [-2100, -2100, 2100, 2100] },
  bamberg: { box: [-2100, -2100, 2100, 2100] },
};

export const cityGraphPath = (root, id) =>
  path.join(root, 'public', 'towns', id, 'v' + CITY_BY_ID[id].version, 'graph.json');

const inside = ([x, z], [x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1;

function edgePoints(graph, edge) {
  const [from, to] = [graph.nodes[edge[0]], graph.nodes[edge[1]]];
  const between = edge[6] || [];
  const points = [[from[0], from[1]]];
  for (let i = 0; i < between.length; i += 2) points.push([between[i], between[i + 1]]);
  points.push([to[0], to[1]]);
  return points;
}

function thin(points, least) {
  const kept = [points[0]];
  for (const p of points.slice(1, -1)) {
    const last = kept[kept.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= least) kept.push(p);
  }
  kept.push(points[points.length - 1]);
  return kept;
}

export function cityMap(graph, box) {
  const scale = WIDTH / (box[2] - box[0]);
  const height = Math.round((box[3] - box[1]) * scale);
  const place = ([x, z]) => Math.round((x - box[0]) * scale) + ' ' + Math.round((z - box[1]) * scale);
  const layers = Object.entries(ROADS).map(([layer, kinds]) => {
    const lines = graph.edges
      .filter((edge) => kinds.includes(edge[2]))
      .map((edge) => edgePoints(graph, edge))
      .filter((points) => points.some((p) => inside(p, box)))
      .map((points) => 'M' + thin(points, 14).map(place).join('L'));
    return `<path class="${layer}" d="${lines.join('')}"/>`;
  });
  const style =
    'path{fill:none;stroke-linecap:round;stroke-linejoin:round}.minor{stroke:#33445a;stroke-width:2.2}.main{stroke:#8ec5ff;stroke-width:4}.fast{stroke:#5b7da6;stroke-width:5}';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}"><style>${style}</style>${layers.join('')}</svg>\n`;
}

export const cityLength = (graph) =>
  graph.edges.reduce((sum, edge) => {
    const points = edgePoints(graph, edge);
    return sum + points.slice(1).reduce((s, p, k) => s + Math.hypot(p[0] - points[k][0], p[1] - points[k][1]), 0);
  }, 0) / 1000;

export const landingMaps = (readGraph) =>
  Object.fromEntries(Object.entries(VIEWS).map(([id, view]) => [`map-${id}.svg`, cityMap(readGraph(id), view.box)]));
