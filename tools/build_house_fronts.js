import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { decodeBuildingTile } from '../js/core/tiles.js';
import { PLASTER, TILED, styleRow } from '../js/render/facades.js';
import { lod2Set, meshPart } from '../js/render/lod2mesh.js';
import { ROOT, cityRecord, packDir } from './city_sources.js';

const USAGE = `node tools/build_house_fronts.js <city>
  writes fronts.json of a city from the house facts in tools/house-fronts`;
const SOURCES = path.join(ROOT, 'tools/house-fronts');
const FILE = 'fronts.json';
const SAME_PART = 1;
const STOREY = [2.3, 5];
const COLOURS = ['wall', 'trim', 'base', 'attic', 'roof'];
const PLAIN = ['style', 'ground', 'floors', 'axes', 'gable', 'dormers', 'balconies'];

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const r1 = (v) => Math.round(v * 10) / 10;

export const houseSources = ({ id, cities = [] }, dir = SOURCES) =>
  fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => read(path.join(dir, name)))
    .filter(({ city }) => city === id || cities.some((own) => own.id === city));

function colour(text) {
  if (!/^#[0-9a-f]{6}$/.test(text)) throw new Error('Not a colour: ' + text);
  return parseInt(text.slice(1), 16);
}

export function carried([lat, lon, dx, dz], [lat2, lon2, dx2, dz2]) {
  const width = (at) => Math.cos((at * Math.PI) / 180) * 111320;
  return ([x, z]) => [
    r1(((x - dx) / width(lat) + lon - lon2) * width(lat2) + dx2),
    r1(z - dz + (lat2 - lat) * 110540 + dz2),
  ];
}

export function frontOf(house, move = (p) => p) {
  const shops = (list) => list.map(([x, z, ...rest]) => [...move([x, z]), ...rest]);
  if (house.front) return { ...house.front, ...(house.front.shops && { shops: shops(house.front.shops) }) };
  for (const style of [house.style, house.ground])
    if (style && styleRow(style) === undefined) throw new Error('Unknown front style: ' + style);
  const front = { normal: house.normal };
  for (const key of COLOURS) if (house[key]) front[key] = colour(house[key]);
  for (const key of PLAIN) if (house[key] !== undefined) front[key] = house[key];
  if (house.doors) front.doors = house.doors.map(([at, width, paint]) => [at, width, colour(paint)]);
  if (house.shops) front.shops = shops(house.shops);
  return front;
}

export function houseFronts(sources, parts, geo) {
  const fronts = {};
  for (const { street, geo: from, houses } of sources) {
    const move = carried(from, geo);
    for (const house of houses) {
      const [x, z] = move(house.at);
      const gap = ([, [px, pz]]) => Math.hypot(px - x, pz - z);
      const part = parts.reduce((best, p) => (gap(p) < SAME_PART && !(best && gap(best) <= gap(p)) ? p : best), null);
      const name = `${street} ${house.at}`;
      if (!part) throw new Error(name + ': no building at this place');
      const key = part[1][0] + ',' + part[1][1];
      if (fronts[key]) throw new Error(name + ': two houses on one building');
      const front = frontOf(house, move);
      if (house.front) {
        fronts[key] = front;
        continue;
      }
      const drawn = meshPart(lod2Set(), part, PLASTER, TILED, { detail: true, frontages: { [key]: front } });
      const wall = drawn?.fronts.find(({ known }) => known);
      if (!wall) throw new Error(name + ': no wall looks to the street');
      if (!(wall.fh >= STOREY[0] && wall.fh <= STOREY[1]))
        throw new Error(`${name}: ${house.floors} floors in ${wall.top} m do not fit`);
      fronts[key] = front;
    }
  }
  return fronts;
}

export function writeFronts(dir, record) {
  const sources = houseSources(record);
  if (!sources.length) return null;
  const file = path.join(dir, 'index.json');
  const index = read(file);
  const { geo } = read(path.join(dir, 'graph.json'));
  const parts = index.buildings.tiles.flatMap(
    ([i, j]) => decodeBuildingTile(new Uint8Array(fs.readFileSync(path.join(dir, `t_${i}_${j}.bin`)))).parts,
  );
  const fronts = houseFronts(sources, parts, geo);
  const credits = sources.map(({ credit }) => credit);
  const text = JSON.stringify({ version: 1, attribution: credits, fronts }) + '\n';
  fs.writeFileSync(path.join(dir, FILE), text);
  delete index.frontages;
  index.fronts = { file: FILE, bytes: Buffer.byteLength(text) };
  index.attribution = [...new Set([...index.attribution, ...credits])];
  fs.writeFileSync(file, JSON.stringify(index) + '\n');
  return { houses: Object.keys(fronts).length, bytes: index.fronts.bytes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const id = process.argv[2];
  if (!id) console.log(USAGE);
  else console.log(id, writeFronts(packDir(id), cityRecord(id)) || 'has no house facts');
}
