import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { decodeBuildingTile, facadeGroup, facadeLevels, withCodes } from '../js/core/tiles.js';
import { KIND, houseCode, houseKind, isChurch, isPalace } from '../js/render/house-age.js';
import {
  isHome,
  isLarge,
  packPlace,
  placeOf,
  placesIn,
  segmentsOf,
  streetWall,
  topOf,
} from '../js/render/house-places.js';
import { corners, facing, wallSeed } from '../js/render/lod2mesh.js';
import { overpassCached } from './build_city.js';
import { OSM_CREDIT, RECORDS, STATES, cityRecord, fetchExtract, packDir, relationsOf } from './city_sources.js';
import { download, zipEntries } from './lod2_bulk.js';
import { OLD_BUILDINGS, oldPlaces, usefulPlaces } from './old_buildings.js';
import { readExtract } from './osm_pbf.js';

const USAGE = `node tools/build_house_kinds.js <city> [--offline]
  writes the building age and the street side of each house, the churches and the old buildings, into the map tiles`;
const CENSUS = 'https://www.destatis.de/static/DE/zensus/gitterdaten/Gebaeude_nach_Baujahr_Jahrzehnte.zip';
export const CENSUS_CREDIT =
  'Building age: Zensus 2022, Gebäude nach Baujahr im 100-Meter-Gitter · © Statistische Ämter des Bundes und der Länder, 2024 · ' +
  'dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0), bearbeitet · https://www.zensus2022.de/';
export const CHURCH_CREDIT = 'Churches and old buildings: © OpenStreetMap contributors, ODbL 1.0';
const CACHE = path.join(os.homedir(), '.cache', 'glowlane');
const CELL = 100;
const DECADES = [
  KIND.old,
  KIND.interwar,
  KIND.postwar,
  KIND.postwar,
  KIND.postwar,
  KIND.late,
  KIND.late,
  KIND.recent,
  KIND.recent,
  KIND.recent,
];
const SURE = 99;
const OLD_TOWN = 0.7;

const D = Math.PI / 180;
const A = 6378137;
const F = 1 / 298.257222101;
const E2 = 2 * F - F * F;
const E = Math.sqrt(E2);
const authalic = (lat) => {
  const s = Math.sin(lat);
  return (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E)) * Math.log((1 - E * s) / (1 + E * s)));
};
const POLE = authalic(Math.PI / 2);
const RADIUS = A * Math.sqrt(POLE / 2);
const [LAT0, LON0] = [52 * D, 10 * D];
const BETA0 = Math.asin(authalic(LAT0) / POLE);
const STRETCH = (A * Math.cos(LAT0)) / Math.sqrt(1 - E2 * Math.sin(LAT0) ** 2) / (RADIUS * Math.cos(BETA0));

export function europeGrid(lat, lon) {
  const beta = Math.asin(authalic(lat * D) / POLE);
  const turn = lon * D - LON0;
  const near = Math.sin(BETA0) * Math.sin(beta) + Math.cos(BETA0) * Math.cos(beta) * Math.cos(turn);
  const b = RADIUS * Math.sqrt(2 / (1 + near));
  return [
    4321000 + b * STRETCH * Math.cos(beta) * Math.sin(turn),
    3210000 + (b / STRETCH) * (Math.cos(BETA0) * Math.sin(beta) - Math.sin(BETA0) * Math.cos(beta) * Math.cos(turn)),
  ];
}

export const cellOf = (lat, lon) =>
  europeGrid(lat, lon)
    .map((v) => Math.floor(v / CELL))
    .join();

const around = (cell) => {
  const [x, y] = cell.split(',').map(Number);
  return [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => x + dx + ',' + (y + dy)));
};

async function* censusLines(file) {
  for await (const entry of zipEntries(file)) {
    if (!/100m.*\.csv$/i.test(entry.name)) continue;
    const raw = fs.createReadStream(file, { start: entry.start, end: entry.start + entry.csize - 1 });
    yield* readline.createInterface({ input: entry.method === 8 ? raw.pipe(zlib.createInflateRaw()) : raw });
    return;
  }
  throw new Error('No 100 m table in ' + file);
}

export async function censusAges(lines, wanted) {
  const ages = new Map();
  let columns = null;
  for await (const line of lines) {
    const row = line.split(';');
    if (!columns) {
      columns = ['x_mp_100m', 'y_mp_100m', 'Vor1919'].map((name) => row.indexOf(name));
      if (columns.includes(-1)) throw new Error('Unknown columns in the census table: ' + line);
      continue;
    }
    const [x, y, first] = columns;
    const cell = Math.floor(row[x] / CELL) + ',' + Math.floor(row[y] / CELL);
    if (!wanted.has(cell)) continue;
    const counts = new Array(KIND.recent + 1).fill(0);
    DECADES.forEach((kind, i) => (counts[kind] += Number(row[first + i]) || 0));
    if (counts.some(Boolean)) ages.set(cell, counts);
  }
  return ages;
}

function lookOfAge([, , walls, roofs], levels) {
  const top = topOf(walls);
  const slopes = roofs.map((ring) => facing(corners(ring)).y);
  const pitched = slopes.some((y) => y <= 0.97);
  const steep = slopes.some((y) => y < 0.6);
  const storey = levels ? (top - 0.3) / levels : 0;
  return (
    (pitched ? 2 : 0) +
    (steep ? 1 : 0) +
    (storey > 3.3 ? 1.5 : storey && storey < 2.9 ? -1 : 0) +
    (pitched && top > 12 && top < 20 ? 0.8 : 0)
  );
}

export function shareOut(counts, n) {
  const sum = counts.reduce((a, b) => a + b, 0);
  const exact = counts.map((v) => (v / sum) * n);
  const out = exact.map(Math.floor);
  const rest = exact.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0, left = n - out.reduce((a, b) => a + b, 0); k < left; k++) out[rest[k][1]]++;
  return out;
}

export function agesOf(homes, ages) {
  const cells = new Map();
  for (const home of homes) {
    if (!cells.has(home.cell)) cells.set(home.cell, new Map());
    const houses = cells.get(home.cell);
    if (!houses.has(home.house)) houses.set(home.house, []);
    houses.get(home.house).push(home);
  }
  for (const [cell, houses] of cells) {
    let counts = ages.get(cell);
    if (!counts) {
      const near = around(cell).flatMap((c) => (ages.has(c) ? [ages.get(c)] : []));
      if (!near.length) continue;
      counts = near[0].map((_, i) => near.reduce((sum, v) => sum + v[i], 0));
    }
    const list = [...houses.values()].sort((a, b) => b[0].old - a[0].old || a[0].x - b[0].x || a[0].z - b[0].z);
    let next = 0;
    shareOut(counts, list.length).forEach((n, kind) => {
      for (const parts of list.slice(next, next + n)) for (const part of parts) part.kind = kind;
      next += n;
    });
  }
}

const placeQuery = (box) =>
  `[out:json][timeout:180][bbox:${box.map((v) => v.toFixed(4)).join()}];(${OLD_BUILDINGS.join('')});out geom;`;

async function mappedPlaces(record, box, offline) {
  const [s, w, n, e] = box;
  if (record.extract) {
    const inside = (lat, lon) => lat >= s && lat <= n && lon >= w && lon <= e;
    return readExtract(await fetchExtract(record, offline), relationsOf(record), () => inside).elements;
  }
  const query = placeQuery(box);
  const key = createHash('sha256').update(query).digest('hex').slice(0, 10);
  const file = path.join(CACHE, 'churches', `${record.id}-${key}.json`);
  if (offline && !fs.existsSync(file)) throw new Error('Offline input missing: ' + file);
  return (await overpassCached(query, file)).elements;
}

function inOldTown([, , , roofs], counts) {
  if (!counts || !roofs.some((ring) => facing(corners(ring)).y <= 0.97)) return false;
  return counts[KIND.old] >= OLD_TOWN * counts.reduce((a, b) => a + b, 0);
}

const linesOf = ({ nodes, edges }) =>
  edges.map(([a, b, , , , , bends]) => [nodes[a][0], nodes[a][1], ...bends, nodes[b][0], nodes[b][1]]);

export function houseCodes(tiles, graph, ages, places) {
  const [lat, lon, dx, dz] = graph.geo;
  const width = Math.cos(lat * D) * 111320;
  const near = segmentsOf(linesOf(graph));
  const homes = [];
  const special = [];
  const placeAt = placesIn(places);
  tiles.forEach((tile, t) =>
    tile.parts.forEach((rec, k) => {
      const [, [x, z]] = rec;
      const kind = placeOf(rec, placeAt)?.kind || KIND.none;
      const old = kind === KIND.old;
      const cell = cellOf(lat - (z - dz) / 110540, lon + (x - dx) / width);
      if (isChurch(kind)) special.push({ t, k, kind });
      else if (isPalace(kind) && isLarge(rec)) special.push({ t, k, kind, street: true });
      else if (isHome(rec)) {
        const group = facadeGroup(tile.flags[k]);
        homes.push({
          t,
          k,
          x,
          z,
          house: group ? 'g' + group : `${t},${k}`,
          cell,
          old: old ? SURE : lookOfAge(rec, facadeLevels(tile.flags[k])) + wallSeed({ x, z }, 40, 2) * 0.8,
          kind: KIND.none,
        });
      } else if (rec[0] !== 'i' && isLarge(rec) && (old || inOldTown(rec, ages.get(cell))))
        special.push({ t, k, kind: KIND.old, street: true });
    }),
  );
  agesOf(homes, ages);
  for (const home of homes) if (home.old === SURE) home.kind = KIND.old;
  const codes = tiles.map(({ parts }) => new Array(parts.length).fill(0));
  for (const { t, k, kind, street } of special)
    codes[t][k] = houseCode(kind, street ? streetWall(tiles[t].parts[k], near) : 0);
  for (const { t, k, kind } of homes) if (kind) codes[t][k] = houseCode(kind, streetWall(tiles[t].parts[k], near));
  return codes;
}

export function ageSources(buildings, graph) {
  if (buildings?.apart)
    return {
      looks: false,
      graph: { geo: graph.geo, nodes: [], edges: [] },
      credit: `${CENSUS_CREDIT} · ${buildings.credit}`,
    };
  return { looks: true, graph, credit: `${CENSUS_CREDIT} · ${CHURCH_CREDIT}` };
}

export async function writeHouseKinds(dir, record, { offline = false } = {}) {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  const index = read('index.json');
  const graph = read('graph.json');
  const [lat, lon, dx, dz] = graph.geo;
  const width = Math.cos(lat * D) * 111320;
  const from = ageSources(STATES[record.state]?.buildings, graph);
  const files = index.buildings.tiles.map(([i, j]) => path.join(dir, `t_${i}_${j}.bin`));
  const tiles = files.map((file) => decodeBuildingTile(new Uint8Array(fs.readFileSync(file)), from));
  const zip = path.join(CACHE, 'zensus', path.basename(CENSUS));
  if (!fs.existsSync(zip)) {
    if (offline) throw new Error('Offline input missing: ' + zip);
    await download(CENSUS, zip);
  }
  const middles = tiles.flatMap(({ parts }) => parts.map(([, at]) => at));
  const at = ([x, z]) => [lat - (z - dz) / 110540, lon + (x - dx) / width];
  const wanted = new Set(middles.flatMap((p) => around(cellOf(...at(p)))));
  const ages = await censusAges(censusLines(zip), wanted);
  const spots = middles.map(at);
  const least = (i) => spots.reduce((m, p) => Math.min(m, p[i]), Infinity);
  const most = (i) => spots.reduce((m, p) => Math.max(m, p[i]), -Infinity);
  const box = [least(0) - 0.002, least(1) - 0.002, most(0) + 0.002, most(1) + 0.002];
  const to = (la, lo) => ({ x: (lo - lon) * width + dx, z: -(la - lat) * 110540 + dz });
  const places = oldPlaces(await mappedPlaces(record, box, offline), to);
  const codes = houseCodes(tiles, from.graph, ages, from.looks ? places : []);
  if (!from.looks) {
    index.oldPlaces = { file: 'old-places.json' };
    const rows = usefulPlaces(places).map(packPlace);
    const file = { id: index.id, version: 1, source: OSM_CREDIT, places: rows };
    fs.writeFileSync(path.join(dir, index.oldPlaces.file), JSON.stringify(file) + '\n');
  }
  const count = { homes: 0, aged: 0, street: 0, church: 0, palace: 0 };
  tiles.forEach((tile, t) => {
    const all = new Array(tile.whole ?? tile.parts.length).fill(0);
    tile.parts.forEach((rec, k) => {
      const code = codes[t][k];
      if (isHome(rec)) count.homes++;
      const kind = houseKind(code);
      if (isChurch(kind)) count.church++;
      else if (isPalace(kind)) count.palace++;
      else if (code) count.aged++;
      if (code !== kind) count.street++;
      all[tile.left ? tile.left[k] : k] = code;
    });
    const bytes = withCodes(new Uint8Array(fs.readFileSync(files[t])), all, from.credit);
    fs.writeFileSync(files[t], bytes);
    index.buildings.tiles[t].splice(3, 2, bytes.length, zlib.gzipSync(bytes, { level: 9 }).length);
  });
  index.buildings.kinds = count;
  const mine = (credit) => credit === CENSUS_CREDIT || credit === CHURCH_CREDIT;
  index.attribution = [...index.attribution.filter((credit) => !mine(credit)), CENSUS_CREDIT, CHURCH_CREDIT];
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index) + '\n');
  return count;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [id, option] = process.argv.slice(2);
  if (!id) console.log(USAGE);
  else
    console.log(id, await writeHouseKinds(packDir(id), cityRecord(id, RECORDS), { offline: option === '--offline' }));
}
