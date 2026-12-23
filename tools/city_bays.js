import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BOX, boxAngle, boxSpots, boxStreet, onePerCell, roomForBoxes, rowHalf, rowMiddle } from '../js/core/bays.js';
import { gridAdd, gridAddBox, gridAddSegment, gridNear, makeGrid } from '../js/core/grid.js';
import { MAP } from '../js/core/map.js';
import { decodeBuildingTile } from '../js/core/tiles.js';
import { CITIES } from '../js/data/cities.js';
import { layOut } from './build_city_fits.js';
import { packDir } from './city_sources.js';

const USAGE = `node tools/city_bays.js [cityId ...]
  Finds the places for the exercise "parking in a bay" in every registered city (or the named city IDs) and writes them
  to public/towns/<id>/v<version>/bays.json. A place is a straight, quiet street with ${BOX.depth} m beside the carriageway that
  no building, tree or fence stands in. Real parking areas beside the street come first.`;
const LINES = ['fence', 'wall', 'hedge'];

const pairs = (flat) => Array.from({ length: flat.length / 2 }, (_, i) => ({ x: flat[i * 2], z: flat[i * 2 + 1] }));

function insideArea(area, x, z) {
  let inside = false;
  for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
    const [p, q] = [area[i], area[j]];
    if (p.z > z !== q.z > z && x < ((q.x - p.x) * (z - p.z)) / (q.z - p.z) + p.x) inside = !inside;
  }
  return inside;
}

function groundOf(dir) {
  const world = { houses: makeGrid(), parking: makeGrid(), things: makeGrid() };
  for (const name of fs.readdirSync(dir).filter((file) => /^t_-?\d+_-?\d+\.bin$/.test(file))) {
    const { parts, ground } = decodeBuildingTile(new Uint8Array(fs.readFileSync(path.join(dir, name))));
    for (const [, box] of parts) {
      const [x, z, length, width] = box;
      const r = Math.hypot(length, width);
      gridAddBox(world.houses, box, x - r, x + r, z - r, z + r);
    }
    for (const area of (ground?.parking || []).map(pairs)) {
      const [xs, zs] = ['x', 'z'].map((axis) => area.map((p) => p[axis]));
      gridAddBox(world.parking, area, Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs));
    }
    for (const kind of LINES)
      for (const line of (ground?.[kind] || []).map(pairs))
        for (let i = 1; i < line.length; i++)
          gridAddSegment(world.things, [line[i - 1], line[i]], line[i - 1], line[i]);
    for (const p of pairs(ground?.trees || [])) gridAdd(world.things, [p, p], p.x, p.z);
  }
  return world;
}

function inHouse([cx, cz, length, width, turned], x, z, margin) {
  const dx = x - cx;
  const dz = z - cz;
  return (
    Math.abs(dx * Math.cos(turned) + dz * Math.sin(turned)) < length + margin &&
    Math.abs(dz * Math.cos(turned) - dx * Math.sin(turned)) < width + margin
  );
}

function toLine([p, q], x, z) {
  const length = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
  const t = length ? Math.max(0, Math.min(1, ((x - p.x) * (q.x - p.x) + (z - p.z) * (q.z - p.z)) / length)) : 0;
  return Math.hypot(x - p.x - (q.x - p.x) * t, z - p.z - (q.z - p.z) * t);
}

function stripOf(world, e, { s, side }) {
  const half = rowHalf(45) + 1;
  let paved = 0;
  let points = 0;
  for (let u = -half; u <= half; u += half / 6)
    for (let deep = 0.6; deep <= BOX.depth + BOX.behind; deep += 1.2) {
      const q = e.poly.at(s + u);
      const o = side * (e.hw + deep);
      const x = q.x - q.dz * o;
      const z = q.z + q.dx * o;
      if (gridNear(world.houses, x, z, 1).some((i) => inHouse(world.houses.items[i], x, z, 0.4))) return null;
      if (gridNear(world.things, x, z, 1).some((i) => toLine(world.things.items[i], x, z) < 0.9)) return null;
      points++;
      if (gridNear(world.parking, x, z, 1).some((i) => insideArea(world.parking.items[i], x, z))) paved++;
    }
  return { mapped: paved / points > 0.5 ? 1 : 0 };
}

export function findBays(M, dir) {
  const world = groundOf(dir);
  const found = [];
  for (const e of M.edgeList) {
    if (!boxStreet(e) || e.id === M.role.start) continue;
    const middle = e.len / 2;
    for (const spot of boxSpots(e)) {
      if (!roomForBoxes(M, e, spot.s, spot.side, 45)) continue;
      const strip = stripOf(world, e, spot);
      if (strip) found.push({ ...rowMiddle(e, spot.s, spot.side), ...strip, off: Math.abs(spot.s - middle), e });
    }
  }
  found.sort((a, b) => b.mapped - a.mapped || a.off - b.off);
  return onePerCell(found)
    .sort((a, b) => a.x - b.x || a.z - b.z)
    .map(({ x, z, e, mapped }, k) => [+x.toFixed(1), +z.toFixed(1), boxAngle(e, k), mapped]);
}

export function writeBays(dir, id) {
  try {
    layOut(dir, id);
    const rows = findBays(MAP, dir);
    fs.writeFileSync(path.join(dir, 'bays.json'), JSON.stringify({ id, version: 1, rows }) + '\n');
    console.log(`${id}: ${rows.length} places, ${rows.filter((row) => row[3]).length} on real parking areas`);
  } finally {
    Object.assign(MAP, { town: undefined, city: false, built: false });
  }
}

function main() {
  const names = process.argv.slice(2);
  if (names.includes('--help')) return console.log(USAGE);
  for (const { id } of CITIES.filter((city) => !names.length || names.includes(city.id))) writeBays(packDir(id), id);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
