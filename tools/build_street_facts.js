import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { CITIES } from '../js/data/cities.js';
import { cityRecord, packDir, sourcesOf } from './city_sources.js';
import { DRIVABLE } from './build_city.js';
import { zipEntries } from './lod2_bulk.js';
import { JUNCTIONS } from '../js/data/hotspots.js';
import { isTrainedJunction } from '../js/sim/spots.js';
import {
  HOTSPOT_FIELDS,
  SCENE_FIELDS,
  accidentHotspots,
  junctionScenes,
  parseAccidents,
  pointGrid,
  streetsAt,
} from './city_accidents.js';
import {
  CROSSING_FIELDS,
  CROSSING_KINDS,
  PLACE_FIELDS,
  PLACE_KINDS,
  crossings,
  placesByRoad,
} from './city_crossings.js';
import { TRAFFIC_FIELDS, countLines, countStations, edgeRefs, stationTraffic, streetTraffic } from './city_traffic.js';
import { DAY_HOURS, STOP_FIELDS, readTimetable, transitStops } from './city_transit.js';
import { graphBox, graphProjection, streetIndex } from './street_index.js';

const AGENT = 'street-map-research/1.0';
const YEARS = [2021, 2022, 2023, 2024, 2025];
const ACCIDENTS = 'https://www.opengeodata.nrw.de/produkte/transport_verkehr/unfallatlas/';
const TIMETABLE = 'https://download.gtfs.de/germany/nv_free/latest.zip';
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const stationUrl = (year) =>
  'https://www.bast.de/DE/Themen/Digitales/HF_1/Massnahmen/verkehrszaehlung/Daten/' +
  `${year}_1/Jawe${year}.csv?view=renderTcDataExportCSV`;
const STATION_YEARS = [2024, 2025];
const REGION = 0.6;

export const SOURCES = {
  accidents:
    `Unfallatlas ${YEARS[0]}–${YEARS.at(-1)} · © Statistische Ämter des Bundes und der Länder · dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0), bearbeitet · ` +
    'https://unfallatlas.statistikportal.de/',
  map: 'Haltestellen, Querungen, Schulen, Kindergärten und Spielplätze: © OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright',
  timetable:
    'Linien und Fahrplan der Haltestellen: DELFI e.V. / GTFS.DE · CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), bearbeitet · https://gtfs.de/',
  stations:
    `Dauerzählstellen ${STATION_YEARS.join('/')} · Bundesanstalt für Straßen- und Verkehrswesen (BASt) · CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), bearbeitet · ` +
    'https://www.bast.de/',
};

export const LICENCES = {
  accidents: ['dl-de/by-2-0'],
  scenes: ['dl-de/by-2-0'],
  stops: ['ODbL 1.0', 'CC BY 4.0'],
  crossings: ['ODbL 1.0'],
  places: ['ODbL 1.0'],
  traffic: ['CC BY 4.0'],
};

export const defaultCache = () => path.join(os.homedir(), '.cache', 'street-facts');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function cached(file, offline, request) {
  if (fs.existsSync(file)) return file;
  if (offline) throw new Error('Offline input missing: ' + file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt) await sleep(15000 * 2 ** (attempt - 1));
    const response = await request().catch((error) => ({ ok: false, status: error.message }));
    if (response.ok) {
      const body = Buffer.from(await response.arrayBuffer());
      if (!body.includes('"remark": "runtime error')) {
        fs.writeFileSync(file + '.part', body);
        fs.renameSync(file + '.part', file);
        return file;
      }
    }
    console.log(`  ${path.basename(file)}: ${response.status}, trying again`);
  }
  throw new Error('No answer for ' + file);
}

const download = (file, url, offline) => cached(file, offline, () => fetch(url, { headers: { 'User-Agent': AGENT } }));

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

export function mapQuery(box) {
  const bbox = [box.s, box.w, box.n, box.e].map((v) => v.toFixed(5)).join(',');
  return (
    `[out:json][timeout:180][bbox:${bbox}];way["highway"~"${DRIVABLE}"]->.r;(node(w.r)["highway"="crossing"];` +
    'node["highway"="bus_stop"];node["railway"="tram_stop"];nwr["leisure"="playground"];' +
    'nwr["amenity"~"^(school|kindergarten)$"];way.r["ref"~"^[AB] ?[0-9]"];);out geom;'
  );
}

async function mapElements(cache, id, box, offline) {
  const query = mapQuery(box);
  const key = createHash('sha256').update(query).digest('hex').slice(0, 10);
  const file = path.join(cache, 'osm', `facts-${id}-${key}.json`);
  await cached(file, offline, () =>
    fetch(OVERPASS, {
      method: 'POST',
      headers: { 'User-Agent': AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(query),
    }),
  );
  return readJson(file).elements;
}

async function accidentTable(file) {
  for await (const entry of zipEntries(file)) {
    if (!/unfallorte.*\.(csv|txt)$/i.test(entry.name) || !entry.csize) continue;
    const raw = Buffer.alloc(entry.csize);
    const fd = fs.openSync(file, 'r');
    fs.readSync(fd, raw, 0, entry.csize, entry.start);
    fs.closeSync(fd);
    return (entry.method === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8');
  }
  throw new Error('No accident table in ' + file);
}

async function timetableFor(cache, box, offline) {
  const zip = await download(path.join(cache, 'gtfs', 'nv_free.zip'), TIMETABLE, offline);
  const key = createHash('sha256')
    .update(JSON.stringify(box) + fs.statSync(zip).size)
    .digest('hex')
    .slice(0, 10);
  const file = path.join(cache, 'gtfs', `region-${key}.json`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(await readTimetable(zip, box)));
  return readJson(file);
}

export const graphStamp = (graph) =>
  createHash('sha256')
    .update(JSON.stringify([graph.geo, graph.nodes, graph.edges]))
    .digest('hex')
    .slice(0, 12);

export function table(fields, rows) {
  const cell = (v) => (typeof v === 'number' ? Math.round(v) || 0 : v);
  return { fields, rows: rows.map((row) => fields.map((f) => cell(row[f]))) };
}

export const unionBox = (boxes) => ({
  s: Math.min(...boxes.map((b) => b.s)),
  w: Math.min(...boxes.map((b) => b.w)),
  n: Math.max(...boxes.map((b) => b.n)),
  e: Math.max(...boxes.map((b) => b.e)),
});

export function factsOf(graph, { accidents, elements, timetable, counts, countsCredit, countsLicence, stationTables }) {
  const index = streetIndex(graph);
  const { to } = graphProjection(graph);
  const placed = accidents.map((a) => ({ ...a, ...to(a.lat, a.lon) }));
  const { spots, used } = accidentHotspots(index, placed);
  const isPole = (el) => el.type === 'node' && (el.tags?.highway === 'bus_stop' || el.tags?.railway === 'tram_stop');
  const poles = elements.filter(isPole).map((el) => ({ ...to(el.lat, el.lon), name: el.tags.name }));
  const stops = transitStops(index, timetable, pointGrid(poles), to);
  const refs = edgeRefs(index, elements, to);
  const traffic = new Map();
  for (const row of stationTraffic(index, countStations(stationTables, to), refs)) traffic.set(row.edge, row);
  const local = counts ? streetTraffic(index, countLines(counts, to), refs) : [];
  for (const row of local) if (row.counted || !traffic.has(row.edge)) traffic.set(row.edge, row);
  const flows = [...traffic.values()]
    .map((row) => ({ ...row, hundredsPerDay: row.perDay / 100 }))
    .sort((p, q) => p.edge - q.edge);
  const facts = {
    id: graph.id,
    version: 1,
    graph: { nodes: graph.nodes.length, edges: graph.edges.length, stamp: graphStamp(graph) },
    sources: [
      SOURCES.accidents,
      SOURCES.map,
      SOURCES.timetable,
      ...(local.length ? [countsCredit] : []),
      SOURCES.stations,
    ],
    accidents: {
      years: [YEARS[0], YEARS.at(-1)],
      involving: 'car',
      harm: 'injury',
      used,
      ...table(HOTSPOT_FIELDS, spots),
    },
    scenes: table(SCENE_FIELDS, junctionScenes(spots, JUNCTIONS[graph.id] || [], isTrainedJunction)),
    stops: { date: timetable.date, hours: DAY_HOURS, ...table(STOP_FIELDS, stops) },
    crossings: { kinds: CROSSING_KINDS, ...table(CROSSING_FIELDS, crossings(index, elements, to)) },
    places: { kinds: PLACE_KINDS, ...table(PLACE_FIELDS, placesByRoad(index, elements, to)) },
    traffic: table(TRAFFIC_FIELDS, flows),
  };
  for (const [name, own] of Object.entries(LICENCES)) {
    const licences = name === 'traffic' && local.length ? [...own, countsLicence] : own;
    facts[name] = { licences, ...facts[name] };
  }
  return { facts, index, spots, stops };
}

function describe({ facts, index, spots, stops }) {
  const share = (n, of) => Math.round((100 * n) / Math.max(1, of)) + ' %';
  console.log(
    `  ${facts.accidents.used} accidents, ${spots.length} hotspots, ${stops.length} stops ` +
      `(${share(stops.filter((s) => s.mapped).length, stops.length)} at a mapped pole), ` +
      `${facts.crossings.rows.length} crossings, ${facts.places.rows.length} places, ` +
      `${facts.traffic.rows.length} edges with traffic (${facts.traffic.rows.filter((r) => r[2]).length} counted)`,
  );
  for (const spot of spots.filter((s) => s.nodes.length).slice(0, 14))
    console.log(
      '   ',
      JSON.stringify({ ...spot, list: undefined, x: Math.round(spot.x), z: Math.round(spot.z) }),
      streetsAt(index, spot).join(' / '),
    );
}

const nearby = (a, b) => Math.abs(a.s - b.s) < REGION && Math.abs(a.w - b.w) < REGION;

export function regionOf(box, others) {
  return unionBox([box, ...others.filter((other) => nearby(box, other))]);
}

export async function buildFacts(record, dir, { offline = false, cache = defaultCache(), report = false } = {}) {
  const { id } = record;
  const graph = readJson(path.join(dir, 'graph.json'));
  const neighbours = CITIES.filter((c) => c.id !== id).map((c) => readJson(path.join(packDir(c.id), 'graph.json')));
  const region = regionOf(graphBox(graph), neighbours.map(graphBox));
  const accidents = [];
  for (const year of YEARS) {
    const name = `Unfallorte${year}`;
    const file = path.join(cache, 'unfall', name + '.zip');
    await download(file, ACCIDENTS + name + '_EPSG25832_CSV.zip', offline);
    accidents.push(...parseAccidents(await accidentTable(file), region));
  }
  const timetable = await timetableFor(cache, region, offline);
  const stationTables = [];
  for (const year of STATION_YEARS) {
    const file = await download(path.join(cache, 'bast', `jawe${year}.csv`), stationUrl(year), offline);
    stationTables.push(fs.readFileSync(file, 'latin1'));
  }
  const known = sourcesOf(record).counts;
  const counts = known ? readJson(await download(path.join(cache, known.file), known.url, offline)) : null;
  const elements = await mapElements(cache, id, graphBox(graph), offline);
  const countsCredit = known?.credit;
  const countsLicence = known?.licence;
  const result = factsOf(graph, { accidents, elements, timetable, counts, countsCredit, countsLicence, stationTables });
  const text = JSON.stringify(result.facts) + '\n';
  fs.writeFileSync(path.join(dir, 'facts.json'), text);
  console.log(`${id}: ${text.length} characters, ${zlib.gzipSync(text, { level: 9 }).length} bytes gzip`);
  if (report) describe(result);
}

async function main() {
  const args = process.argv.slice(2);
  const wanted = args.filter((a) => !a.startsWith('--'));
  const ids = wanted.length ? wanted : CITIES.map((c) => c.id);
  const cache = args.find((a) => a.startsWith('--cache='))?.slice(8);
  const options = {
    offline: args.includes('--offline'),
    report: args.includes('--report'),
    ...(cache ? { cache: path.resolve(cache) } : {}),
  };
  for (const id of ids) await buildFacts(cityRecord(id), packDir(id), options);
}

if (import.meta.url === 'file://' + process.argv[1]) await main();
