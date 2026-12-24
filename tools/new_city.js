import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { overpassCached, projector } from './build_city.js';
import { CACHE, RECORDS, cityRecords } from './city_sources.js';
import { download } from './lod2_bulk.js';

const EXTRACTS = 'https://download.geofabrik.de/index-v1.json';
const LAND_CODES = {
  '01': 'DE-SH',
  '02': 'DE-HH',
  '03': 'DE-NI',
  '04': 'DE-HB',
  '05': 'DE-NW',
  '06': 'DE-HE',
  '07': 'DE-RP',
  '08': 'DE-BW',
  '09': 'DE-BY',
  10: 'DE-SL',
  11: 'DE-BE',
  12: 'DE-BB',
  13: 'DE-MV',
  14: 'DE-SN',
  15: 'DE-ST',
  16: 'DE-TH',
};
export const stateNumber = (state) => Number(Object.keys(LAND_CODES).find((key) => LAND_CODES[key] === state));
const PLATES = { reach: 25000, most: 10 };
const KEY = 'de:amtlicher_gemeindeschluessel';
const OFFICES = ['Fahrerlaubnis|Führerschein|Fahrprüfung', '(^|[^A-Za-zÄÖÜäöüß])T(Ü|UE)V'].map(
  (part) => new RegExp(part),
);
const HELD = 0.95;
const CITY_STATES = { 'DE-HH': 'HH', 'DE-BE': 'B', 'DE-HB': 'HB' };

export const slug = (text) =>
  text
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export const shortName = (name) => name.replace(/ (am|an der|an dem|im|in der|bei|ob der|vor der) .*$| ?[(/,].*$/, '');

const inRing = (ring, x, y) => {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, ay], [bx, by]] = [ring[i], ring[j]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  }
  return odd;
};

const sizeOf = (ring) =>
  Math.abs(ring.reduce((sum, [x, y], i) => sum + x * ring.at(i - 1)[1] - ring.at(i - 1)[0] * y, 0) / 2);

export function smallestExtract({ features }, outline) {
  const holds = features.flatMap(({ geometry, properties }) => {
    const rings = geometry?.coordinates.map((part) => (geometry.type === 'Polygon' ? part : part[0])) || [];
    const held = outline.filter(([x, y]) => rings.some((ring) => inRing(ring, x, y)));
    if (held.length < outline.length * HELD) return [];
    return [{ url: properties.urls.pbf, size: rings.reduce((sum, ring) => sum + sizeOf(ring), 0) }];
  });
  if (!holds.length) throw new Error('No Geofabrik extract holds the whole city');
  const { url } = holds.sort((a, b) => a.size - b.size)[0];
  return url.replace('https://download.geofabrik.de/', '').replace(/-latest\.osm\.pbf$/, '');
}

export function plateLetters(own, areas, centre) {
  const to = projector(centre.lat, centre.lon).to;
  const codes = (tags) =>
    (tags.license_plate_code || '').split(/[;,/ ]+/).filter((code) => /^[A-ZÄÖÜ]{1,3}$/.test(code));
  const far = ({ center }) => (center ? Math.hypot(...Object.values(to(center.lat, center.lon))) : Infinity);
  const near = [...areas].sort((a, b) => far(a) - far(b));
  const home = near.find((area) => area.id === own.id) || near.find((area) => area.tags.name === own.tags.name);
  const first = home ? codes(home.tags) : [CITY_STATES[stateOf(own.tags)]].filter(Boolean);
  return [...new Set([...first, ...near.flatMap((area) => codes(area.tags))])].slice(0, PLATES.most);
}

export const stateOf = (tags) => LAND_CODES[(tags[KEY] || '').slice(0, 2)];

export function chooseCity(elements, name) {
  const all = elements.filter((el) => el.type === 'relation' && stateOf(el.tags));
  const same = all.filter((el) => el.tags.name === name);
  const found = same.length ? same : all;
  if (found.length === 1) return found[0];
  const list = found.map(({ id, tags }) => `  --relation=${id}  ${tags.name}, ${stateOf(tags)}, key ${tags[KEY]}`);
  throw new Error(
    found.length
      ? `There are ${found.length} places with the name "${name}". Run the command again with one of these:\n${list.join('\n')}`
      : `OpenStreetMap knows no city or town "${name}" in Germany. Look for its boundary there and use --relation=<number>`,
  );
}

const ask = (what, query) =>
  overpassCached(`[out:json][timeout:90];${query}`, path.join(CACHE, 'new-city', `${what}.json`));

export const rankOf = (name) => OFFICES.findIndex((words) => words.test(name)) + 1 || OFFICES.length + 1;

function chooseStart(elements, given) {
  if (given) {
    const [lat, lon] = given.split(',').map(Number);
    if (!(lat > 47 && lat < 56 && lon > 5 && lon < 16)) throw new Error('Write --start=<latitude>,<longitude>');
    return { start: { lat, lon } };
  }
  const places = elements
    .map(({ lat, lon, center, tags }) => ({ lat, lon, ...center, tags, rank: rankOf(tags.name) }))
    .sort((a, b) => a.rank - b.rank);
  for (const { lat, lon, tags } of places)
    console.log(`  ${tags.name}, ${tags['addr:street'] || 'no address'}: ${lat.toFixed(5)}, ${lon.toFixed(5)}`);
  const at = places[0];
  return at
    ? { start: { lat: +at.lat.toFixed(5), lon: +at.lon.toFixed(5) }, startConfirmed: false }
    : { startConfirmed: false };
}

export async function newCity(name, { id = slug(name), relation, start } = {}) {
  if (cityRecords().some((c) => c.id === id)) throw new Error(`tools/cities.json already has a record "${id}"`);
  const which = relation
    ? `rel(${Number(relation)});`
    : `rel["boundary"="administrative"]["name"~${JSON.stringify(`^${name}($|[ (/,])`)}]["${KEY}"];`;
  const found = await ask(`city-${relation || id}`, `${which}out geom;node(r:"admin_centre");out;`);
  const city = chooseCity(found.elements, name);
  const middle = found.elements.find((el) => el.type === 'node');
  const { bounds } = city;
  const outline = city.members.flatMap(({ geometry = [] }) =>
    geometry.filter(Boolean).map(({ lat, lon }) => [lon, lat]),
  );
  const centre = middle || { lat: (bounds.minlat + bounds.maxlat) / 2, lon: (bounds.minlon + bounds.maxlon) / 2 };
  const spot = `${PLATES.reach},${centre.lat},${centre.lon}`;
  const areas = await ask(
    `plates-${city.id}`,
    `rel(around:${spot})["license_plate_code"]["boundary"="administrative"];out tags center;`,
  );
  const offices = start
    ? { elements: [] }
    : await ask(
        `offices-${city.id}`,
        `nwr(area:${3600000000 + city.id})["name"~"(^|[^A-Za-zÄÖÜäöüß])(TÜV|TUEV|DEKRA|Dekra)"];out tags center;`,
      );
  const index = path.join(CACHE, 'new-city', 'extracts.json');
  if (!fs.existsSync(index)) await download(EXTRACTS, index);
  const english = city.tags['name:en'];
  return {
    id,
    name: city.tags.name,
    ...(english && english !== city.tags.name ? { nameEn: english } : {}),
    state: stateOf(city.tags),
    relation: city.id,
    mapillary: false,
    extract: smallestExtract(JSON.parse(fs.readFileSync(index, 'utf8')), outline),
    lat: +centre.lat.toFixed(4),
    lon: +centre.lon.toFixed(4),
    seed: 7,
    ...chooseStart(offices.elements, start),
    plates: plateLetters(city, areas.elements, centre),
  };
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { id: { type: 'string' }, relation: { type: 'string' }, start: { type: 'string' } },
  });
  if (positionals.length !== 1)
    throw new Error('Usage: npm run city:new -- "<name>" [--relation=<number>] [--start=<lat>,<lon>] [--id=<id>]');
  const record = await newCity(positionals[0], values);
  fs.writeFileSync(RECORDS, JSON.stringify([...cityRecords(), record], null, 2) + '\n');
  console.log(record);
  if (!record.start)
    console.log('OpenStreetMap knows no TÜV or DEKRA here. Without --start the drives begin in the centre');
  else if (record.startConfirmed === false)
    console.log('Check that driving tests really start there. Then leave out "startConfirmed" in tools/cities.json');
  console.log(`The record is in tools/cities.json. Next: npm run city:add -- ${record.id}`);
}
