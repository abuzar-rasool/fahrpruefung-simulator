import fs from 'node:fs';
import { MAP, setCityGraph } from '../js/core/map.js';
import { readFacts } from '../js/core/facts.js';
import { latLonAt } from '../js/core/geo.js';
import { CITY_BY_ID } from '../js/data/cities.js';
import { PLACES } from '../js/data/places.js';
import { town } from '../test/helpers/game.js';

const SEEDS = 16;
const MARGIN = 160;
const CORNERS = 12;
const SHORTEST_SIDE = 90;
const ROUND_TO = 1e4;
const OUT = new URL('../js/data/exam-areas.js', import.meta.url);
const pack = (id, name) => new URL(`../public/towns/${id}/v${CITY_BY_ID[id].version}/${name}.json`, import.meta.url);
const json = (url) => JSON.parse(fs.readFileSync(url, 'utf8'));

const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

function half(points) {
  const side = [];
  for (const p of points) {
    while (side.length > 1 && turn(side.at(-2), side.at(-1), p) <= 0) side.pop();
    side.push(p);
  }
  return side.slice(0, -1);
}

export function hull(points) {
  const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]);
  return [...half(sorted), ...half(sorted.toReversed())];
}

const around = ([x, z]) =>
  Array.from({ length: CORNERS }, (_, i) => {
    const angle = (i / CORNERS) * Math.PI * 2;
    return [x + Math.cos(angle) * MARGIN, z + Math.sin(angle) * MARGIN];
  });

const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) >= SHORTEST_SIDE;

function longSides(ring) {
  const kept = [];
  for (const p of ring) if (!kept.length || apart(p, kept.at(-1))) kept.push(p);
  while (kept.length > 3 && !apart(kept[0], kept.at(-1))) kept.pop();
  return kept;
}

function routePoints(place, graph, seed) {
  setCityGraph(graph, readFacts(json(pack(place.pack, 'facts')), graph));
  Object.assign(MAP, {
    town: place.pack,
    city: true,
    cityOnly: CITY_BY_ID[place.pack].profile === 'district',
    built: false,
  });
  town(seed);
  return MAP.route.flatMap(({ out }) => MAP.edges[out].poly.p.map(({ x, z }) => [x, z]));
}

function areaOf(place) {
  const graph = json(pack(place.pack, 'graph'));
  const points = Array.from({ length: SEEDS }, (_, i) => routePoints(place, graph, i + 1)).flat();
  return longSides(hull(hull(points).flatMap(around))).map(([x, z]) =>
    latLonAt(graph.geo, { x, z }).map((degree) => Math.round(degree * ROUND_TO) / ROUND_TO),
  );
}

const areas = PLACES.filter((place) => place.testCentre).map((place) => {
  const area = areaOf(place);
  console.log(`${place.id}: ${SEEDS} routes, ${area.length} corners`);
  return `  '${place.id}': ${JSON.stringify(area)},`;
});
fs.writeFileSync(OUT, `export const EXAM_AREAS = {\n${areas.join('\n')}\n};\n`);
