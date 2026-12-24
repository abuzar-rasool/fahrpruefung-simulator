import { gridAdd, gridNear, makeGrid } from './grid.js';
import { hyp } from './util.js';

const VERSION = 1;
const TABLES = {
  accidents: [
    'x',
    'z',
    'count',
    'severe',
    'bike',
    'foot',
    'type',
    'typeCount',
    'typeBike',
    'typeFoot',
    'dark',
    'wet',
    'edge',
    's',
    'nodes',
  ],
  stops: ['x', 'z', 'edge', 's', 'side', 'tram', 'departures', 'name', 'lines'],
  crossings: ['x', 'z', 'edge', 's', 'kind'],
  places: ['x', 'z', 'edge', 's', 'kind'],
  traffic: ['edge', 'hundredsPerDay', 'counted'],
};
const SCENE_TABLE = [
  'spot',
  'count',
  'bike',
  'foot',
  'motorbike',
  'lorry',
  'from',
  'to',
  'workdays',
  'winter',
  'dusk',
  'dark',
  'wet',
];
const BOTH_WAYS_TABLE = ['edge'];
const LISTS = ['nodes', 'lines'];
const PATTERNS = [null, 'driving', 'turning', 'crossing', 'pedestrian', 'parked', 'following', 'other'];
const TRAFFIC_STEPS = [2500, 7500, 15000, 30000];

const edgeId = (i) => (i < 0 ? null : 'q' + i);
const empty = (problem) => ({
  problem,
  sources: [],
  hazards: [],
  stops: [],
  traffic: new Map(),
  bothWays: new Set(),
  hazardGrid: makeGrid(),
  stopGrid: makeGrid(),
});

function tableProblem(name, part, wanted) {
  const { fields, rows } = part || {};
  if (!Array.isArray(fields) || !Array.isArray(rows)) return 'no ' + name;
  if (wanted.some((f) => !fields.includes(f))) return 'fields of ' + name;
  const fits = (v, k) => {
    if (LISTS.includes(fields[k])) return Array.isArray(v);
    return fields[k] === 'name' ? typeof v === 'string' : Number.isInteger(v);
  };
  const whole = rows.every((r) => Array.isArray(r) && r.length === fields.length && r.every(fits));
  return whole ? null : 'rows of ' + name;
}

function problemOf(raw, graph) {
  if (!raw || typeof raw !== 'object') return 'missing';
  if (raw.version !== VERSION) return 'version ' + raw.version;
  if (!Array.isArray(raw.sources) || !raw.graph) return 'incomplete';
  for (const [name, wanted] of Object.entries(TABLES)) {
    const problem = tableProblem(name, raw[name], wanted);
    if (problem) return problem;
  }
  if (!Array.isArray(raw.accidents.years) || !(raw.stops.hours > 0)) return 'incomplete';
  const kindsFit = (part) => Array.isArray(part.kinds) && records(part).every((r) => part.kinds[r.kind]);
  if (!kindsFit(raw.crossings) || !kindsFit(raw.places)) return 'kinds';
  if (!graph) return null;
  if (graph.id !== raw.id) return 'another city';
  return graph.nodes.length === raw.graph.nodes && graph.edges.length === raw.graph.edges ? null : 'another map';
}

const records = ({ fields, rows }) => rows.map((r) => Object.fromEntries(fields.map((f, i) => [f, r[i]])));

function gridOf(list) {
  const grid = makeGrid();
  for (const item of list) gridAdd(grid, item, item.x, item.z);
  return grid;
}

function partOf(raw) {
  const { years } = raw.accidents;
  const accidents = records(raw.accidents).map(({ type, edge, nodes, ...rest }) => ({
    kind: 'accidents',
    ...rest,
    years,
    pattern: PATTERNS[type] || 'other',
    clear: rest.typeCount * 2 >= rest.count,
    edge: edgeId(edge),
    nodes: nodes.map((n) => 'Q' + n),
  }));
  const crossings = records(raw.crossings).map(({ kind, edge, ...rest }) => ({
    kind: 'crossing',
    ...rest,
    crossing: raw.crossings.kinds[kind],
    edge: edgeId(edge),
  }));
  const places = records(raw.places).map(({ kind, edge, ...rest }) => ({
    kind: raw.places.kinds[kind],
    ...rest,
    edge: edgeId(edge),
  }));
  const stops = records(raw.stops).map(({ edge, tram, departures, ...rest }) => ({
    ...rest,
    tram: tram === 1,
    edge: edgeId(edge),
    perHour: departures / raw.stops.hours,
  }));
  const traffic = records(raw.traffic).map(({ edge, hundredsPerDay, counted }) => {
    const perDay = hundredsPerDay * 100;
    const level = 1 + TRAFFIC_STEPS.filter((step) => perDay >= step).length;
    return [edgeId(edge), { level, perDay, counted: counted === 1 }];
  });
  return { accidents, hazards: [...accidents, ...crossings, ...places], stops, traffic };
}

function areasOf(raw) {
  const { size, files } = raw.areas || {};
  if (!(size > 0) || !Array.isArray(files)) return null;
  const heads = Object.fromEntries(Object.keys(TABLES).map((name) => [name, { ...raw[name], rows: [] }]));
  return { size, heads, left: files.map(([i, j]) => ({ i, j })) };
}

export function readFacts(raw, graph = null) {
  const problem = problemOf(raw, graph);
  if (problem) return empty(problem);
  const { accidents, hazards, stops, traffic } = partOf(raw);
  if (!tableProblem('scenes', raw.scenes, SCENE_TABLE))
    for (const { spot, ...scene } of records(raw.scenes)) if (accidents[spot]) accidents[spot].scene = scene;
  const bothWays = tableProblem('bothWays', raw.bothWays, BOTH_WAYS_TABLE) ? [] : records(raw.bothWays);
  return {
    problem: null,
    sources: raw.sources,
    hazards,
    stops,
    traffic: new Map(traffic),
    bothWays: new Set(bothWays.map(({ edge }) => edgeId(edge))),
    hazardGrid: gridOf(hazards),
    stopGrid: gridOf(stops),
    areas: areasOf(raw),
  };
}

export const areaFile = ({ i, j }) => `facts_${i}_${j}.json`;

export function takeAreas(facts, x, z, reach) {
  if (!facts?.areas) return [];
  const { size, left } = facts.areas;
  const gap = (at, k) => Math.max(0, k * size - at, at - (k + 1) * size);
  const wanted = left.filter(({ i, j }) => hyp(gap(x, i), gap(z, j)) <= reach);
  if (wanted.length) facts.areas.left = left.filter((area) => !wanted.includes(area));
  return wanted;
}

export function returnArea(facts, area) {
  facts.areas.left.push(area);
}

export function addArea(facts, raw) {
  const { heads } = facts.areas;
  const part = Object.fromEntries(Object.entries(heads).map(([name, head]) => [name, { ...head, rows: raw?.[name] }]));
  if (Object.entries(TABLES).some(([name, wanted]) => tableProblem(name, part[name], wanted))) return null;
  const { hazards, stops, traffic } = partOf(part);
  for (const hazard of hazards) {
    facts.hazards.push(hazard);
    gridAdd(facts.hazardGrid, hazard, hazard.x, hazard.z);
  }
  for (const stop of stops) {
    facts.stops.push(stop);
    gridAdd(facts.stopGrid, stop, stop.x, stop.z);
  }
  for (const [edge, count] of traffic) facts.traffic.set(edge, count);
  return hazards;
}

const fetchJson = async (url) => {
  const response = await fetch(url);
  return response.ok ? response.json() : null;
};

export const factsUrl = (graphUrl) => graphUrl.replace(/graph\.json$/, 'facts.json');

export async function loadFacts(url, graph = null, read = fetchJson) {
  try {
    return readFacts(await read(url), graph);
  } catch {
    return empty('missing');
  }
}

export async function loadAreas(facts, url, { x, z }, reach, read = fetchJson) {
  const loaded = await Promise.all(
    takeAreas(facts, x, z, reach).map(async (area) => {
      const raw = await read(url.replace(/facts\.json$/, areaFile(area))).catch(() => null);
      if (!raw) returnArea(facts, area);
      return raw ? addArea(facts, raw) : null;
    }),
  );
  const parts = loaded.filter(Boolean);
  return { count: parts.length, hazards: parts.flat() };
}

function near(grid, x, z, reach) {
  return gridNear(grid, x, z, reach)
    .map((i) => ({ ...grid.items[i], dist: hyp(grid.items[i].x - x, grid.items[i].z - z) }))
    .filter((hit) => hit.dist <= reach)
    .sort((p, q) => p.dist - q.dist);
}

export function hazardsNear(facts, x, z, reach = 80, kinds = null) {
  const hits = near(facts.hazardGrid, x, z, reach);
  return kinds ? hits.filter((hit) => kinds.includes(hit.kind)) : hits;
}

export const stopsNear = (facts, x, z, reach = 80) => near(facts.stopGrid, x, z, reach);

export const trafficOf = (facts, id) => facts.traffic.get(id) || null;
