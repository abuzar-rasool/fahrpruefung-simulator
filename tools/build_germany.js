import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { zipEntries } from './lod2_bulk.js';

const REGISTER_DAY = '31122025';
const REGISTER =
  'https://www.destatis.de/DE/Themen/Laender-Regionen/Regionales/Gemeindeverzeichnis/Administrativ/Archiv/GVAuszugJ/' +
  `${REGISTER_DAY}_Auszug_GV.xlsx?__blob=publicationFile`;
const COUNTRIES =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson';
const PERMISSION = 'Vervielfältigung und Verbreitung, auch auszugsweise, mit Quellenangabe gestattet.';
const PUBLISHED = /^Statistisches Bundesamt \(Destatis\), (\d{4})$/;
const MUNICIPALITY = '60';
const TOWN_KINDS = new Set(['61', '62', '63', '67']);
const LATITUDE_SCALE = Math.cos((51.2 * Math.PI) / 180);
const KM_PER_DEGREE = 111.2;
const OUTLINE_KM = 0.6;
const ISLAND_KM2 = 8;
const data = (name) => new URL(`../js/data/${name}.js`, import.meta.url);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (xml) =>
  xml.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (_, dec, hex, name) =>
    name ? ENTITIES[name] : String.fromCodePoint(dec ? +dec : parseInt(hex, 16)),
  );
const textOf = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => plain(m[1])).join('');

export function sheetRows(sheet, strings) {
  return [...sheet.matchAll(/<row\b[^>]*>(.*?)<\/row>/gs)].map((row) => {
    const cells = {};
    for (const [, column, attributes, inner] of row[1].matchAll(/<c r="([A-Z]+)\d+"([^>/]*)>(.*?)<\/c>/gs)) {
      const value = inner.match(/<v>([^<]*)<\/v>/)?.[1];
      if (value !== undefined) cells[column] = /t="s"/.test(attributes) ? strings[+value] : plain(value);
    }
    return cells;
  });
}

async function workbookRows(file) {
  const parts = {};
  const bytes = fs.readFileSync(file);
  for await (const { name, start, csize } of zipEntries(file))
    if (/sharedStrings|worksheets\/sheet/.test(name))
      parts[name] = zlib.inflateRawSync(bytes.subarray(start, start + csize)).toString('utf8');
  const strings = [...parts['xl/sharedStrings.xml'].matchAll(/<si>(.*?)<\/si>/gs)].map((m) => textOf(m[1]));
  const sheets = Object.entries(parts).filter(([name]) => name.includes('worksheets/'));
  return sheets.flatMap(([, sheet]) => sheetRows(sheet, strings));
}

export const townName = (registered) =>
  registered
    .split(',')[0]
    .replace(/(\S)\/\s+/g, '$1/')
    .replace(/\s+/g, ' ')
    .trim();

const decimal = (text) => Number(String(text).replace(',', '.'));

export function townsOf(rows) {
  return rows
    .filter((row) => row.A === MUNICIPALITY && TOWN_KINDS.has(row.B))
    .map((row) => ({
      name: townName(row.H),
      state: Number(row.C),
      at: [decimal(row.P), decimal(row.O)],
      people: Number(row.J) || 0,
    }))
    .sort((a, b) => b.people - a.people || (a.name < b.name ? -1 : 1));
}

function offLine([x, y], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

function simplified(points, tolerance) {
  let far = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const off = offLine(points[i], points[0], points.at(-1));
    if (off > far) [far, index] = [off, i];
  }
  if (far <= tolerance) return [points[0], points.at(-1)];
  return [
    ...simplified(points.slice(0, index + 1), tolerance).slice(0, -1),
    ...simplified(points.slice(index), tolerance),
  ];
}

const inKm = ([lon, lat]) => [lon * LATITUDE_SCALE * KM_PER_DEGREE, lat * KM_PER_DEGREE];
const inDegrees = ([x, y]) => [
  Number((y / KM_PER_DEGREE).toFixed(3)),
  Number((x / KM_PER_DEGREE / LATITUDE_SCALE).toFixed(3)),
];
const areaOf = (ring) =>
  Math.abs(ring.reduce((sum, [x, y], i) => sum + x * ring.at(i - 1)[1] - ring.at(i - 1)[0] * y, 0)) / 2;

export function outlineOf(countries) {
  const germany = countries.features.find((feature) => feature.properties.ADM0_A3 === 'DEU');
  return germany.geometry.coordinates
    .map(([ring]) => ring.map(inKm))
    .filter((ring) => areaOf(ring) >= ISLAND_KM2)
    .sort((a, b) => areaOf(b) - areaOf(a))
    .map((ring) => {
      const half = Math.floor(ring.length / 2);
      const closed = [
        ...simplified(ring.slice(0, half + 1), OUTLINE_KM).slice(0, -1),
        ...simplified(ring.slice(half), OUTLINE_KM),
      ];
      return closed.slice(0, -1).map(inDegrees);
    });
}

const townLine = ({ name, state, at }) => [name, state, ...at.map((degree) => degree.toFixed(2))].join('|');

export const townsFile = (towns, day, year) =>
  `export const TOWNS_SOURCE =\n  '© Statistisches Bundesamt (Destatis), ${year} · Gemeindeverzeichnis, Gebietsstand ` +
  `${day.slice(0, 2)}.${day.slice(2, 4)}.${day.slice(4)}, Auszug';\n` +
  `export const GERMAN_TOWNS = \`${towns.map(townLine).join('\n')}\`;\n`;

export const outlineFile = (rings) =>
  `export const GERMANY_OUTLINE = [\n${rings.map((ring) => '  ' + JSON.stringify(ring) + ',').join('\n')}\n];\n`;

async function fetched(url, name) {
  const cache = path.join(os.homedir(), '.cache', 'germany');
  const file = path.join(cache, name);
  if (fs.existsSync(file)) return file;
  fs.mkdirSync(cache, { recursive: true });
  const reply = await fetch(url);
  if (!reply.ok) throw new Error(url + ': ' + reply.status);
  fs.writeFileSync(file, Buffer.from(await reply.arrayBuffer()));
  return file;
}

async function main() {
  const rows = await workbookRows(await fetched(REGISTER, `register-${REGISTER_DAY}.xlsx`));
  const notes = rows.map((row) => String(row.A || '').trim());
  const year = notes.find((note) => PUBLISHED.test(note))?.match(PUBLISHED)[1];
  if (!year || !notes.includes(PERMISSION))
    throw new Error('The register no longer names its source and its permission');
  const towns = townsOf(rows);
  const countries = JSON.parse(fs.readFileSync(await fetched(COUNTRIES, 'countries-10m-v5.1.2.geojson'), 'utf8'));
  const rings = outlineOf(countries);
  fs.writeFileSync(data('german-towns'), townsFile(towns, REGISTER_DAY, year));
  fs.writeFileSync(data('germany-outline'), outlineFile(rings));
  console.log(`${towns.length} towns, ${rings.length} pieces of land with ${rings.flat().length} points`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
