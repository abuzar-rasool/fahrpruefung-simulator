import fs from 'node:fs';
import path from 'node:path';
import { OSM_CREDIT } from './city_sources.js';
import { matchShops, shopNames } from '../js/core/shop-match.js';
import { decodeBuildingTile } from '../js/core/tiles.js';

export function shopLabel(t) {
  if (['vacant', 'no', 'closed', 'construction'].includes(t.shop) || t.disused === 'yes' || t.abandoned === 'yes')
    return '';
  if (
    ['private', 'no'].includes(t.access) ||
    ['underground', 'indoor'].includes(t.location) ||
    (t.indoor && t.indoor !== 'no')
  )
    return '';
  if (
    t.level != null &&
    !String(t.level)
      .split(';')
      .some((l) => l.trim() === '0')
  )
    return '';
  if (['doctors', 'dentist'].includes(t.amenity)) return '';
  return (t['name:de'] || t.name || t.brand || '').replace(/\s+/gu, ' ').trim();
}

function* partsOf(dir, index) {
  for (const [i, j] of index.buildings.tiles)
    yield* decodeBuildingTile(fs.readFileSync(path.join(dir, `t_${i}_${j}.bin`))).parts;
}

export function storefrontsOf(dir, index) {
  if (!index.shopNames) return index.storefronts || {};
  const names = JSON.parse(fs.readFileSync(path.join(dir, index.shopNames.file), 'utf8'));
  return matchShops(shopNames(names), partsOf(dir, index));
}

export function storeDirectory(dir, index, shops, { apart = false } = {}) {
  if (apart) {
    const rows = shops
      .filter((p) => p.name)
      .map((p) => [Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10, p.k, p.name]);
    index.shopNames = { file: 'shop-names.json' };
    fs.writeFileSync(
      path.join(dir, index.shopNames.file),
      JSON.stringify({ id: index.id, version: 1, source: OSM_CREDIT, shops: rows }) + '\n',
    );
  } else index.storefronts = matchShops(shops, partsOf(dir, index));
  console.log(Object.values(storefrontsOf(dir, index)).flat().length, 'matched shop names');
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index) + '\n');
}
