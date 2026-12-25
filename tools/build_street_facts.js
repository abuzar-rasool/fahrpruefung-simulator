import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { CITIES } from '../js/data/cities.js';
import { SHARED, cityRecord, fetchExtract, packDir, relationsOf, sourcesOf } from './city_sources.js';
import { readExtract } from './osm_pbf.js';
import { DRIVABLE } from './build_city.js';
import { isPage, zipEntries } from './lod2_bulk.js';
import { carriedOver } from '../js/core/starts.js';
import { JUNCTIONS } from '../js/data/hotspots.js';
import { isTrainedJunction } from '../js/sim/spots.js';
import {
  HOTSPOT_FIELDS,
  SCENE_FIELDS,
  accidentHotspots,
  junctionScenes,
  parseAccidents,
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
import { BOTH_WAYS_FIELDS, bothWaysStreets } from './city_cyclists.js';
import { TRAFFIC_FIELDS, countLines, countStations, edgeRefs, stationTraffic, streetTraffic } from './city_traffic.js';
import { DAY_HOURS, STOP_FIELDS, readTimetable, transitStops } from './city_transit.js';
import { writeFacts } from './facts_files.js';
import { municipalitiesOf, municipalityUrl } from './stop_names.js';
import { graphBox, graphProjection, streetIndex } from './street_index.js';

const AGENT = 'street-map-research/1.0';
const YEARS = [2021, 2022, 2023, 2024, 2025];
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const stationUrl = (year) => `${SHARED.stations}${year}_1/Jawe${year}.csv?view=renderTcDataExportCSV`;
const STATION_YEARS = [2024, 2025];
const REGION = 0.6;

export const SOURCES = {
  accidents:
    `Unfallatlas ${YEARS[0]}–${YEARS.at(-1)} · © Statistische Ämter des Bundes und der Länder · dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0), bearbeitet · ` +
    'https://unfallatlas.statistikportal.de/',
  map: 'Querungen, Schulen, Kindergärten, Spielplätze und für Radfahrer offene Einbahnstraßen: © OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright',
  timetable:
    'Haltestellen und Fahrplan: DELFI e.V. / GTFS.DE · CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), bearbeitet · https://gtfs.de/',
  stations:
    `Dauerzählstellen ${STATION_YEARS.join('/')} · Bundesanstalt für Straßen- und Verkehrswesen (BASt) · CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), bearbeitet · ` +
    'https://www.bast.de/',
};

export const LICENCES = {
  accidents: ['dl-de/by-2-0'],
  scenes: ['dl-de/by-2-0'],
  stops: ['CC BY 4.0'],
  crossings: ['ODbL 1.0'],
  places: ['ODbL 1.0'],
  traffic: ['CC BY 4.0'],
  bothWays: ['ODbL 1.0'],
};

export const defaultCache = () => path.join(os.homedir(), '.cache', 'street-facts');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const ANSWER_TIME = /,"timeStamp":"[^"]*"/;
export const withoutTime = (body) =>
  body.length < 1e6 && ANSWER_TIME.test(body.toString('latin1'))
    ? Buffer.from(body.toString('utf8').replace(ANSWER_TIME, ''))
    : body;

export async function cached(file, offline, request, attempts = 6, pause = 15000) {
  if (fs.existsSync(file)) return file;
  if (offline) throw new Error('Offline input missing: ' + file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt) await sleep(pause * 2 ** (attempt - 1));
    const response = await request().catch((error) => ({ ok: false, status: error.message }));
    if (response.ok) {
      const body = withoutTime(Buffer.from(await response.arrayBuffer()));
      if (!isPage(body) && !body.includes('"remark": "runtime error')) {
        fs.writeFileSync(file + '.part', body);
        fs.renameSync(file + '.part', file);
        return file;
      }
      console.log(
        `  ${path.basename(file)}: the server sent ${isPage(body) ? 'a web page' : 'an error'} and not the file`,
      );
    } else console.log(`  ${path.basename(file)}: ${response.status}`);
  }
  throw new Error('No answer for ' + file);
}

const download = (file, url, offline, attempts) =>
  cached(file, offline, () => fetch(url, { headers: { 'User-Agent': AGENT } }), attempts);

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const within = (box) =>
  `[out:json][timeout:180][bbox:${[box.s, box.w, box.n, box.e].map((v) => v.toFixed(5)).join(',')}];`;

export const onewayQuery = (box) =>
  `${within(box)}way["highway"~"${DRIVABLE}"]["oneway"~"^(yes|1|true|-1|reverse)$"];out geom;`;

export function mapQuery(box) {
  return (
    `${within(box)}way["highway"~"${DRIVABLE}"]->.r;(node(w.r)["highway"="crossing"];` +
    'node["highway"="bus_stop"];node["railway"="tram_stop"];nwr["leisure"="playground"];' +
    'nwr["amenity"~"^(school|kindergarten)$"];way.r["ref"~"^[AB] ?[0-9]"];);out geom;'
  );
}

export function roadElements(elements) {
  const drivable = new RegExp(DRIVABLE);
  const onRoad = new Set();
  for (const el of elements)
    if (el.type === 'way' && drivable.test(el.tags?.highway || '')) for (const id of el.nodes) onRoad.add(id);
  return elements.filter((el) => el.tags?.highway !== 'crossing' || (el.type === 'node' && onRoad.has(el.id)));
}

async function mapElements(cache, record, box, offline) {
  if (relationsOf(record)) {
    const inBox = (lat, lon) => lat >= box.s && lat <= box.n && lon >= box.w && lon <= box.e;
    const elements = roadElements(
      readExtract(await fetchExtract(record, offline), relationsOf(record), () => inBox).elements,
    );
    return { elements, oneways: elements };
  }
  return {
    elements: await overpass(cache, `facts-${record.id}`, mapQuery(box), offline),
    oneways: await overpass(cache, `oneways-${record.id}`, onewayQuery(box), offline),
  };
}

async function overpass(cache, name, query, offline) {
  const key = createHash('sha256').update(query).digest('hex').slice(0, 10);
  const file = path.join(cache, 'osm', `${name}-${key}.json`);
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
    if (!/(unfallorte.*|body)\.(csv|txt)$/i.test(entry.name) || !entry.csize) continue;
    const raw = Buffer.alloc(entry.csize);
    const fd = fs.openSync(file, 'r');
    fs.readSync(fd, raw, 0, entry.csize, entry.start);
    fs.closeSync(fd);
    return (entry.method === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8');
  }
  throw new Error('No accident table in ' + file);
}

async function accidentsIn(cache, box, offline) {
  const all = path.join(cache, 'unfall', 'all-years.zip');
  const files = YEARS.map((year) => path.join(cache, 'unfall', `Unfallorte${year}.zip`));
  try {
    if (!files.every(fs.existsSync) && fs.existsSync(all)) throw new Error('The years are in one file');
    for (const [i, year] of YEARS.entries())
      await download(files[i], `${SHARED.accidents}Unfallorte${year}_EPSG25832_CSV.zip`, offline, 2);
  } catch {
    await download(all, SHARED.accidentsCopy, offline);
    return parseAccidents(await accidentTable(all), box).filter((a) => YEARS.includes(a.year));
  }
  const tables = [];
  for (const file of files) tables.push(parseAccidents(await accidentTable(file), box));
  return tables.flat();
}

async function timetableFor(cache, box, offline) {
  const zip = await download(path.join(cache, 'gtfs', 'nv_free.zip'), SHARED.timetable, offline);
  const key = createHash('sha256')
    .update(JSON.stringify(box) + fs.statSync(zip).size)
    .digest('hex')
    .slice(0, 10);
  const file = path.join(cache, 'gtfs', `region-${key}.json`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(await readTimetable(zip, box)));
  return readJson(file);
}

async function municipalitiesIn(cache, box, offline) {
  const url = municipalityUrl(box);
  const key = createHash('sha256').update(url).digest('hex').slice(0, 10);
  return municipalitiesOf(
    readJson(await download(path.join(cache, 'bkg', `municipalities-${key}.json`), url, offline)),
  );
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

export const junctionsOf = ({ id, geo, starts }) =>
  starts
    ? starts.flatMap((start) =>
        (JUNCTIONS[start.pack] || []).map((junction) => ({
          ...junction,
          at: carriedOver(junction.at, start.geo, geo),
        })),
      )
    : JUNCTIONS[id] || [];

export function factsOf(graph, sources) {
  const { accidents, elements, oneways, timetable, municipalities, counts, known, stationTables, land, zone } = sources;
  const index = streetIndex(graph);
  const { to } = graphProjection(graph);
  const placed = accidents.map((a) => ({ ...a, ...to(a.lat, a.lon) }));
  const { spots, used } = accidentHotspots(index, placed);
  const stops = transitStops(index, timetable, to, municipalities);
  const refs = edgeRefs(index, elements, to);
  const traffic = new Map();
  for (const row of stationTraffic(index, countStations(stationTables, to, land), refs)) traffic.set(row.edge, row);
  const local = counts ? streetTraffic(index, countLines(counts, to, { fields: known?.fields, zone }), refs) : [];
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
      ...(local.length ? [known.credit] : []),
      SOURCES.stations,
    ],
    accidents: {
      years: [YEARS[0], YEARS.at(-1)],
      involving: 'car',
      harm: 'injury',
      used,
      ...table(HOTSPOT_FIELDS, spots),
    },
    scenes: table(SCENE_FIELDS, junctionScenes(spots, junctionsOf(graph), isTrainedJunction)),
    stops: { date: timetable.date, hours: DAY_HOURS, ...table(STOP_FIELDS, stops) },
    crossings: { kinds: CROSSING_KINDS, ...table(CROSSING_FIELDS, crossings(index, elements, to)) },
    places: { kinds: PLACE_KINDS, ...table(PLACE_FIELDS, placesByRoad(index, elements, to)) },
    traffic: table(TRAFFIC_FIELDS, flows),
    bothWays: table(BOTH_WAYS_FIELDS, bothWaysStreets(index, oneways, to)),
  };
  for (const [name, own] of Object.entries(LICENCES)) {
    const licences = name === 'traffic' && local.length ? [...own, known.licence] : own;
    facts[name] = { licences, ...facts[name] };
  }
  return { facts, index, spots, stops };
}

function describe({ facts, index, spots, stops }) {
  console.log(
    `  ${facts.accidents.used} accidents, ${spots.length} hotspots, ${stops.length} stops, ` +
      `${facts.crossings.rows.length} crossings, ${facts.places.rows.length} places, ` +
      `${facts.traffic.rows.length} edges with traffic (${facts.traffic.rows.filter((r) => r[2]).length} counted), ` +
      `${facts.bothWays.rows.length} one-way streets open to cyclists`,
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

export function emptySources({ accidents, elements, oneways, timetable, counts, known, stationTables, land, zone }) {
  const nowhere = () => ({ x: 0, z: 0 });
  const found = {
    'accidents (Unfallatlas)': accidents.length,
    'crossings and schools (OpenStreetMap)': elements.length,
    'one-way streets (OpenStreetMap)': oneways.length,
    'timetable (GTFS.DE)': Object.keys(timetable.stops).length,
    'traffic counts of the city': counts ? countLines(counts, nowhere, { fields: known?.fields, zone }).length : 1,
  };
  for (const [i, table] of stationTables.entries())
    found[`traffic counts ${STATION_YEARS[i]} (BASt)`] = countStations([table], nowhere, land).length;
  return Object.keys(found).filter((name) => !found[name]);
}

export async function buildFacts(record, dir, { offline = false, cache = defaultCache(), report = false } = {}) {
  const { id } = record;
  const graph = readJson(path.join(dir, 'graph.json'));
  const neighbours = CITIES.filter((c) => c.id !== id).map((c) => readJson(path.join(packDir(c.id), 'graph.json')));
  const region = regionOf(graphBox(graph), neighbours.map(graphBox));
  const accidents = await accidentsIn(cache, region, offline);
  const timetable = await timetableFor(cache, region, offline);
  const municipalities = await municipalitiesIn(cache, region, offline);
  const stationTables = [];
  for (const year of STATION_YEARS) {
    const file = await download(path.join(cache, 'bast', `jawe${year}.csv`), stationUrl(year), offline);
    stationTables.push(fs.readFileSync(file, 'latin1'));
  }
  const { counts: known, utmZone: zone } = sourcesOf(record);
  const counts = known ? readJson(await download(path.join(cache, known.file), known.url, offline)) : null;
  const map = await mapElements(cache, record, graphBox(graph), offline);
  const land = record.state.slice(3);
  const tables = { accidents, ...map, timetable, municipalities, counts, known, stationTables, land, zone };
  const empty = emptySources(tables);
  if (empty.length)
    throw new Error(`These sources gave nothing: ${empty.join(', ')}. Delete their files and build again`);
  const result = factsOf(graph, tables);
  const texts = writeFacts(dir, result.facts, graph);
  const sum = (of) => texts.reduce((total, text) => total + of(text), 0);
  console.log(
    `${id}: ${texts.length} files, ${sum((t) => t.length)} characters, ` +
      `${sum((t) => zlib.gzipSync(t, { level: 9 }).length)} bytes gzip`,
  );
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
