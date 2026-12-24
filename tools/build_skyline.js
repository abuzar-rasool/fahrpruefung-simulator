import fs from 'node:fs';
import path from 'node:path';
import { decodeBuildingTile } from '../js/core/tiles.js';
import { projector } from './build_city.js';
import { TOWER_SILHOUETTES } from './known_towers.js';
import { ROOT as root } from './city_sources.js';

const towns = path.join(root, 'public', 'towns');
const TALL = 70;
const SLIM = 4.5;
const LANDMARKS = [
  { lat: 50.13531, lon: 8.65433, height: 295, half: 6 },
  { lat: 50.13531, lon: 8.65433, height: 227, half: 26, from: 218 },
  { lat: 50.10953, lon: 8.70278, height: 185, half: 17 },
];

const round = (v, k) => Math.round(v * k) / k;

export function towersOf(parts, [lat0, lon0, dx, dz]) {
  const back = projector(lat0, lon0).back;
  const out = [];
  for (const [, [x, z, hl, hw, ang], walls] of parts) {
    const height = Math.max(0, ...walls.flatMap((w) => w.filter((_, k) => k % 3 === 1))) / 10;
    if (height < TALL || Math.min(hl, hw) < SLIM) continue;
    const { lat, lon } = back(x - dx, z - dz);
    out.push([
      round(lat, 1e5),
      round(lon, 1e5),
      Math.round(height),
      round(hl, 1),
      round(hw, 1),
      round(ang, 100) || 0,
      0,
    ]);
  }
  return out;
}

function towers(id) {
  const dir = path.join(towns, id, 'v1');
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  const { geo, skyline } = read('graph.json');
  if (skyline || fs.existsSync(path.join(dir, 'houses.json'))) return [];
  return read('index.json').buildings.tiles.flatMap(([i, j]) => {
    const { parts } = decodeBuildingTile(new Uint8Array(fs.readFileSync(path.join(dir, `t_${i}_${j}.bin`))));
    return towersOf(parts, geo);
  });
}

const same = (o, t) => Math.hypot(o[0] - t[0], (o[1] - t[1]) * 0.64) < 0.00007 && o[2] >= t[2];

export function skylineOf(list, first = []) {
  const out = [...first];
  for (const t of list) if (!out.some((o) => same(o, t))) out.push(t);
  return out.sort((a, b) => b[2] - a[2] || a[0] - b[0] || a[1] - b[1]);
}

const rowOf = ({ lat, lon, height, half, from = 0 }) => [lat, lon, height, half, half, 0, from];

export const landmarksIn = (inside) =>
  [...LANDMARKS, ...TOWER_SILHOUETTES].filter(({ lat, lon }) => inside(lat, lon)).map(rowOf);

export function buildSkyline() {
  const list = skylineOf(fs.readdirSync(towns).sort().flatMap(towers), LANDMARKS.map(rowOf));
  const rows = list.map((t) => '  ' + JSON.stringify(t).replaceAll(',', ', ') + ',').join('\n');
  fs.writeFileSync(path.join(root, 'js', 'data', 'skyline.js'), 'export const SKYLINE = [\n' + rows + '\n];\n');
  console.log(list.length, 'towers', list.slice(0, 8));
}

if (import.meta.url === 'file://' + process.argv[1]) buildSkyline();
