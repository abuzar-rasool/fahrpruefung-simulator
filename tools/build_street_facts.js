import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { CITIES } from '../js/data/cities.js';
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

const ROOT = path.join(import.meta.dirname, '..');
const AGENT = 'street-map-research/1.0';
const YEARS = [2021, 2022, 2023, 2024, 2025];
const ACCIDENTS = 'https://www.opengeodata.nrw.de/produkte/transport_verkehr/unfallatlas/';
const TIMETABLE = 'https://download.gtfs.de/germany/nv_free/latest.zip';
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const CITY_COUNTS =
  'https://geowebdienste.frankfurt.de/Verkehrsmengen?service=WFS&version=1.1.0&request=GetFeature' +
  '&typeName=opendata_zaehlstellen:zs_kfz24&outputFormat=application/json';
const stationUrl = (year) =>
  'https://www.bast.de/DE/Themen/Digitales/HF_1/Massnahmen/verkehrszaehlung/Daten/' +
  `${year}_1/Jawe${year}.csv?view=renderTcDataExportCSV`;
const STATION_YEARS = [2024, 2025];

export const SOURCES = {
  accidents:
    `Unfallatlas ${YEARS[0]}–${YEARS.at(-1)} · © Statistische Ämter des Bundes und der Länder · dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0), bearbeitet · ` +
    'https://unfallatlas.statistikportal.de/',
  map: '© OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright',
  timetable:
    'Fahrplan: DELFI e.V. / GTFS.DE · CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), bearbeitet · https://gtfs.de/',
  cityCounts:
    'Verkehrsmengen 2019–2023 · Stadt Frankfurt am Main, Straßenverkehrsamt · dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0), bearbeitet · ' +
    'https://geowebdienste.frankfurt.de/Verkehrsmengen',
  stations:
    `Dauerzählstellen ${STATION_YEARS.join('/')} · Bundesanstalt für Straßen- und Verkehrswesen (BASt) · CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), bearbeitet · ` +
    'https://www.bast.de/',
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

export function factsOf(graph, { accidents, elements, timetable, counts, stationTables }) {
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
      ...(local.length ? [SOURCES.cityCounts] : []),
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

async function main() {
  const args = process.argv.slice(2);
  const offline = args.includes('--offline');
  const cache = path.resolve(args.find((a) => a.startsWith('--cache='))?.slice(8) || defaultCache());
  const wanted = args.filter((a) => !a.startsWith('--'));
  const folder = (id) => path.join(ROOT, 'public', 'towns', id, 'v1');
  const ids = CITIES.map((c) => c.id);
  const graphs = new Map(ids.map((id) => [id, readJson(path.join(folder(id), 'graph.json'))]));
  const region = unionBox([...graphs.values()].map((g) => graphBox(g)));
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
  const counts = readJson(await download(path.join(cache, 'frankfurt', 'zs_kfz24.json'), CITY_COUNTS, offline));
  for (const id of wanted.length ? wanted : ids) {
    const graph = graphs.get(id);
    if (!graph) throw new Error('Unknown city ' + id);
    const elements = await mapElements(cache, id, graphBox(graph), offline);
    const result = factsOf(graph, { accidents, elements, timetable, counts, stationTables });
    const text = JSON.stringify(result.facts) + '\n';
    fs.writeFileSync(path.join(folder(id), 'facts.json'), text);
    console.log(`${id}: ${text.length} characters, ${zlib.gzipSync(text, { level: 9 }).length} bytes gzip`);
    if (args.includes('--report')) describe(result);
  }
}

if (import.meta.url === 'file://' + process.argv[1]) await main();
