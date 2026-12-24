import fs from 'node:fs';
import path from 'node:path';
import { OSM_CREDIT } from './city_sources.js';
import { decodeBuildingTile, hasLooks, tileSources } from '../js/core/tiles.js';

const BUILD = 'Build the city again with npm run city:add';
const AGES = 'Run node tools/build_house_kinds.js <city>';
const TILE = /^t_-?\d+_-?\d+\.bin$/;
const KNOWN =
  /^(graph|index|facts|fits|bays|houses|old-places|shop-names|report|validation|kept)\.json$|^cover\.bin$|^(facts|t)_-?\d+_-?\d+\.(json|bin)$/;
const ONLY = {
  'houses.json': ['id', 'version', 'source', 'skyline', 'outlines'],
  'old-places.json': ['id', 'version', 'source', 'places'],
  'shop-names.json': ['id', 'version', 'source', 'shops'],
};
const MIXED = {
  'graph.json': ['walkBlocks', 'skyline', 'houses', 'outlines'],
  'index.json': ['storefronts', 'frontages', 'fronts'],
};

export function checkApart(dir, buildings, out) {
  const names = fs.readdirSync(dir);
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  const own = Object.keys(ONLY).filter((name) => names.includes(name));
  if (!buildings?.apart) {
    if (own.length) out.bad(`${own.join(' and ')} belong to a state whose houses stay apart`, BUILD);
    return;
  }
  const why = `mixes ${buildings.credit} with OpenStreetMap`;
  const lost = Object.keys(ONLY).filter((name) => !own.includes(name));
  if (lost.length) out.bad(`${lost.join(' and ')} missing: this state keeps its houses apart from the streets`, BUILD);
  const strange = names.filter((name) => !KNOWN.test(name));
  if (strange.length)
    out.bad(`Nobody has said from which source ${strange.join(', ')} comes`, 'Name the file in tools/check_apart.js');
  for (const [name, fields] of Object.entries(MIXED)) {
    const data = read(name);
    const found = fields.filter((field) => field in data);
    if (found.length) out.bad(`${name} ${why}: ${found.join(', ')}`, BUILD);
  }
  for (const name of own) {
    const data = read(name);
    const found = Object.keys(data).filter((field) => !ONLY[name].includes(field));
    if (found.length) out.bad(`${name} ${why}: ${found.join(', ')}`, BUILD);
    const isHouses = name === 'houses.json';
    if ((data.source === buildings.credit) !== isHouses || /OpenStreetMap/.test(data.source) === isHouses)
      out.bad(`${name} names the wrong source: ${data.source}`, BUILD);
  }
  const mixed = names.filter((name) => {
    if (!TILE.test(name)) return false;
    const bytes = fs.readFileSync(path.join(dir, name));
    return !hasLooks(bytes) || decodeBuildingTile(bytes, { looks: false }).flags.some(Boolean);
  });
  const unnamed = names.filter((name) => {
    if (!TILE.test(name) || mixed.includes(name)) return false;
    const credits = tileSources(fs.readFileSync(path.join(dir, name))).map(([, credit]) => credit);
    return !credits.includes(buildings.credit) || !credits.includes(OSM_CREDIT);
  });
  const guessed = names.filter((name) => {
    if (!TILE.test(name)) return false;
    const ages = tileSources(fs.readFileSync(path.join(dir, name))).find(([what]) => what === 'ages');
    return ages && (/OpenStreetMap/.test(ages[1]) || !ages[1].includes(buildings.credit));
  });
  if (guessed.length) out.bad(`${guessed.length} tiles have building ages made with OpenStreetMap`, AGES);
  if (unnamed.length) out.bad(`${unnamed.length} tiles do not name the source and licence of each table`, BUILD);
  if (mixed.length) out.bad(`${mixed.length} tiles have floors or colours in the table of the houses`, BUILD);
}
