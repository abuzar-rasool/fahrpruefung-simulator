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
const LISTS = ['nodes', 'lines'];
const PATTERNS = [null, 'driving', 'turning', 'crossing', 'pedestrian', 'parked', 'following', 'other'];
export const TRAFFIC_STEPS = [2500, 7500, 15000, 30000];

const edgeId = (i) => (i < 0 ? null : 'q' + i);
const empty = (problem) => ({
  problem,
  sources: [],
  hazards: [],
  stops: [],
  traffic: new Map(),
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

export function readFacts(raw, graph = null) {
  const problem = problemOf(raw, graph);
  if (problem) return empty(problem);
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
  if (!tableProblem('scenes', raw.scenes, SCENE_TABLE))
    for (const { spot, ...scene } of records(raw.scenes)) if (accidents[spot]) accidents[spot].scene = scene;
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
  const traffic = new Map(
    records(raw.traffic).map(({ edge, hundredsPerDay, counted }) => {
      const perDay = hundredsPerDay * 100;
      const level = 1 + TRAFFIC_STEPS.filter((step) => perDay >= step).length;
      return [edgeId(edge), { level, perDay, counted: counted === 1 }];
    }),
  );
  const hazards = [...accidents, ...crossings, ...places];
  return {
    problem: null,
    sources: raw.sources,
    hazards,
    stops,
    traffic,
    hazardGrid: gridOf(hazards),
    stopGrid: gridOf(stops),
  };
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
