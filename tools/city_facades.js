import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { osmPart } from './build_districts.js';
import { combineBuildings } from './district_geometry.js';
import { BULK, CITY_DIR, cityParts } from './build_city_buildings.js';
import { defaultCache, loadRegion } from './build_city.js';
import {
  decodeBuildingTile,
  encodeBuildingTile,
  facadeColour,
  facadeLevels,
  groupFlags,
  ON_ROAD,
} from '../js/core/tiles.js';

export function matchFacades(official, extract, geo) {
  const [lat0, lon0, dx, dz] = geo;
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  const to = (lat, lon) => ({ x: (lon - lon0) * kx + dx, z: -(lat - lat0) * 110540 + dz });
  const osm = extract.elements.map((w) => osmPart(w, to)).filter(Boolean);
  if (!osm.length || extract.remark) throw new Error('Expected building ways with geometry');
  const { parts, summary } = combineBuildings(osm, official);
  const counts = new Map();
  for (const p of official) counts.set(p.id, (counts.get(p.id) || 0) + 1);
  const flags = new Map();
  for (const p of parts.slice(0, official.length)) {
    const group =
      p.id && counts.get(p.id) > 1 ? createHash('sha256').update(String(p.id)).digest().readUInt16LE() + 1 : 0;
    const key = JSON.stringify(p.rec.slice(1));
    flags.set(key, flags.has(key) ? 0 : (p.facade || 0) + groupFlags(group));
  }
  return { flags, summary };
}

export function bakeFacades(dir, official, extract) {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name)));
  const index = read('index.json');
  const { flags, summary } = matchFacades(official, extract, read('graph.json').geo);
  const updates = [];
  const coverage = {
    osmDate: extract.osm3s?.timestamp_osm_base,
    ways: summary.osm,
    matchedWays: summary.matched,
    storeyParts: 0,
    colourParts: 0,
    groupedParts: 0,
  };
  for (const row of index.buildings.tiles) {
    const [i, j] = row;
    const file = path.join(dir, 't_' + i + '_' + j + '.bin');
    const original = fs.readFileSync(file);
    const tile = decodeBuildingTile(original);
    const values = tile.parts.map((rec, k) => {
      const value = flags.get(JSON.stringify(rec.slice(1)));
      if (value == null) return tile.flags[k];
      return value + (tile.flags[k] & ON_ROAD);
    });
    for (const v of values) {
      if (facadeLevels(v)) coverage.storeyParts++;
      if (facadeColour(v) != null) coverage.colourParts++;
      if (v >= 2 ** 32) coverage.groupedParts++;
    }
    if (values.every((v, k) => v === tile.flags[k])) continue;
    const bytes = encodeBuildingTile(i, j, tile.parts, values, tile.ground);
    if (!original.equals(encodeBuildingTile(i, j, tile.parts, tile.flags, tile.ground)))
      throw new Error('Tile round trip failed: ' + file);
    row[3] = bytes.length;
    row[4] = zlib.gzipSync(bytes, { level: 9 }).length;
    updates.push({ file, bytes });
  }
  if (!coverage.storeyParts && !coverage.colourParts) throw new Error('No matching facades');
  index.buildings.facades = coverage;
  const credit = 'Building levels and colours: © OpenStreetMap contributors, ODbL 1.0';
  if (!index.attribution.includes(credit)) index.attribution.push(credit);
  for (const { file, bytes } of updates) fs.writeFileSync(file, bytes);
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index) + '\n');
  return { coverage, updated: updates.length };
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const extract = JSON.parse(fs.readFileSync(process.argv[2]));
  const { region } = await loadRegion(defaultCache());
  const [lat0, lon0, dx, dz] = JSON.parse(fs.readFileSync(path.join(CITY_DIR, 'graph.json'))).geo;
  const to = (lat, lon) => ({
    x: (lon - lon0) * Math.cos((lat0 * Math.PI) / 180) * 111320 + dx,
    z: -(lat - lat0) * 110540 + dz,
  });
  const files = BULK.map(([, name]) => path.join(os.homedir(), '.cache/glowlane/lod2-bulk', name + '.zip'));
  const official = await cityParts(files, to, (p) => region.inside(p.x - dx, p.z - dz), console.log);
  console.log(bakeFacades(CITY_DIR, official, extract));
}
