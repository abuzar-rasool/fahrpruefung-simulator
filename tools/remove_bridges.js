import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { ON_ROAD, decodeBuildingTile, encodeBuildingTile, hasLooks, tileOf } from '../js/core/tiles.js';
import { cityParts } from './build_city_buildings.js';
import { writeHouseKinds } from './build_house_kinds.js';
import { CACHE, bulkArchives, cityRecord, packDir, sourcesOf, tileFolder } from './city_sources.js';
import { fetchTiles, tileNames } from './lod2_bulk.js';

const USAGE = `node tools/remove_bridges.js <city>
  takes the official bridges out of the house tiles of a published city and leaves every other house and the streets as they are,
  and writes their places into tools/official_bridges.json for the test`;
export const BRIDGES = path.join(import.meta.dirname, 'official_bridges.json');
const NEAR = 0.16;

const isAt = ([x, z, hl, hw], [bx, bz, bl, bw]) =>
  Math.hypot(x - bx, z - bz) < NEAR && Math.abs(hl - bl) < NEAR && Math.abs(hw - bw) < NEAR;
export const bridgesIn = ({ parts }, boxes) => parts.map(([, box]) => boxes.some((bridge) => isAt(box, bridge)));

export function withoutBridges(bytes, boxes) {
  const { i, j, parts, flags, ground } = decodeBuildingTile(bytes, { looks: false });
  const gone = bridgesIn({ parts }, boxes);
  const count = gone.filter(Boolean).length;
  if (!count) return { bytes, parts: parts.length, gone: 0, onRoad: 0 };
  if (hasLooks(bytes) || Buffer.compare(encodeBuildingTile(i, j, parts, flags, ground), bytes))
    throw new Error(`Tile ${i},${j} holds more than houses and ground. Build the city again instead`);
  const stays = (_, k) => !gone[k];
  return {
    bytes: encodeBuildingTile(i, j, parts.filter(stays), flags.filter(stays), ground),
    parts: parts.length - count,
    gone: count,
    onRoad: flags.filter((flag, k) => gone[k] && flag & ON_ROAD).length,
  };
}

async function archivesOf(record, region, back) {
  const { buildings, utmZone } = sourcesOf(record);
  if (buildings.tile) {
    const names = tileNames(region, back, utmZone, { km: buildings.tileKm, from: buildings.tileFrom });
    return fetchTiles(buildings, names, tileFolder(record));
  }
  const folders = [path.join(os.homedir(), '.cache', 'glowlane', 'lod2-bulk'), path.join(CACHE, 'lod2-bulk')];
  return Promise.all(
    bulkArchives(record).map(([area, name]) => {
      const kept = folders.map((folder) => path.join(folder, name + '.zip')).find((file) => fs.existsSync(file));
      return kept || buildings.fetch(area, name, folders[1]);
    }),
  );
}

async function officialBridges(record, index, geo) {
  const [lat0, lon0, dx, dz] = geo;
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  const to = (lat, lon) => ({ x: (lon - lon0) * kx + dx, z: -(lat - lat0) * 110540 + dz });
  const back = (x, z) => ({ lat: lat0 - (z - dz) / 110540, lon: lon0 + (x - dx) / kx });
  const { size, tiles } = index.buildings;
  const known = new Set(tiles.map(([i, j]) => i + ',' + j));
  const inside = (x, z) => known.has(tileOf(x, z).join());
  const span = (k) => [Math.min(...tiles.map((t) => t[k])) * size, (Math.max(...tiles.map((t) => t[k])) + 1) * size];
  const [[x0, x1], [z0, z1]] = [span(0), span(1)];
  const files = await archivesOf(record, { inside, bounds: { x0, x1, z0, z1 } }, back);
  const parts = await cityParts(files, to, ({ x, z }) => inside(x, z), undefined, sourcesOf(record).utmZone);
  const houses = new Set(parts.filter((g) => !g.bridge).map((g) => g.rec[1].slice(0, 4).join()));
  return parts.filter((g) => g.bridge && !houses.has(g.rec[1].slice(0, 4).join())).map((g) => g.rec[1].slice(0, 4));
}

export async function removeBridges(id) {
  const dir = packDir(id);
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  const record = cityRecord(id);
  const index = read('index.json');
  const boxes = await officialBridges(record, index, read('graph.json').geo);
  let gone = 0;
  for (const row of index.buildings.tiles) {
    const file = path.join(dir, `t_${row[0]}_${row[1]}.bin`);
    const fresh = withoutBridges(new Uint8Array(fs.readFileSync(file)), boxes);
    if (!fresh.gone) continue;
    gone += fresh.gone;
    index.buildings.onRoad -= fresh.onRoad;
    row.splice(2, 3, fresh.parts, fresh.bytes.length, zlib.gzipSync(fresh.bytes, { level: 9 }).length);
    fs.writeFileSync(file, fresh.bytes);
  }
  if (gone) {
    index.buildings.parts -= gone;
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index) + '\n');
    await writeHouseKinds(dir, record);
  }
  const all = fs.existsSync(BRIDGES) ? JSON.parse(fs.readFileSync(BRIDGES, 'utf8')) : {};
  all[id] = { source: sourcesOf(record).buildings.credit, boxes };
  fs.writeFileSync(BRIDGES, JSON.stringify(all) + '\n');
  return { bridges: boxes.length, gone };
}

if (import.meta.url === 'file://' + process.argv[1]) {
  if (process.argv.length !== 3) throw new Error(USAGE);
  console.log(process.argv[2], await removeBridges(process.argv[2]));
}
